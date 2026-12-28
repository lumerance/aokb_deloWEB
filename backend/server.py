"""Single-origin HTTP server for the local prototype."""
import argparse
from contextlib import closing
from email.parser import BytesParser
from email.policy import default
from getpass import getpass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import sqlite3
import sys
from threading import BoundedSemaphore
from urllib.parse import urlsplit, parse_qsl, unquote

from documents import documents
from realtime import Subscribers
from preview import preview
from storage import Problem, authenticated, check, connect, directory, dump, initialize, login

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'dist-server'
MB = 1024**2
UPLOAD_SLOTS = BoundedSemaphore(3)
CSP = ("default-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'; "
       "frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self'")


def invalid_number(value):
    raise ValueError('Недопустимое число')


def bootstrap():
    secret = os.environ.pop('DELO_ADMIN_PASSWORD', None)
    if secret:
        return secret
    if os.getenv('DELO_INITIAL_PASSWORD_FILE'):
        import secrets
        path = Path(os.environ['DELO_INITIAL_PASSWORD_FILE'])
        if not path.exists():
            with path.open('x') as out:
                out.write(secrets.token_urlsafe(24)+'\n')
        return path.read_text().strip()
    if not sys.stdin.isatty():
        raise SystemExit('При первом запуске задайте DELO_ADMIN_PASSWORD (от 12 символов).')
    while True:
        password = getpass('Задайте пароль admin (12–256 символов): ')
        if 12 <= len(password.strip()) <= len(password) <= 256 and password == getpass('Повторите пароль: '):
            return password
        print('Пароль не подходит или не совпадает. Повторите ввод.')


def parse_form(media, raw):
    msg = BytesParser(policy=default).parsebytes(b'Content-Type: '+media.encode('latin1')+b'\r\n\r\n'+raw)
    check(msg.is_multipart() and not msg.defects, 'Не удалось прочитать вложения')
    data = None
    files = []
    for part in msg.iter_parts():
        name = part.get_param('name', header='content-disposition')
        check(not part.is_multipart() and not part.get('Content-Transfer-Encoding'))
        content = part.get_payload(decode=True)
        if name == 'metadata' and data is None:
            check(len(content) <= MB, 'Слишком много реквизитов', 413)
            data = json.loads(content, parse_constant=invalid_number)
            check(isinstance(data, dict))
        else:
            filename = part.get_filename()
            check(name == 'file' and filename and len(files) < 50)
            files.append((filename, content))
    return data or {}, files


class ApiCall:
    def __init__(self, database, subscribers, method, headers, stream, address):
        self.database = database
        self.subscribers = subscribers
        self.command = method
        self.headers = headers
        self.rfile = stream
        self.address = address

    def body(self):
        media = self.headers.get('Content-Type', '')
        lengths = self.headers.get_all('Content-Length', ['0'])
        check(len(lengths) == 1 and re.fullmatch('[0-9]+', lengths[0]))
        length = int(lengths[0])
        form = media.split(';')[0] == 'multipart/form-data'
        check(not self.headers.get('Transfer-Encoding') and length >= 0)
        check(length <= (32 if form else 1)*MB, 'Превышен размер запроса', 413)
        if not length:
            return {}, []
        raw = self.rfile.read(length)
        check(len(raw) == length)
        if form:
            return parse_form(media, raw)
        check(media.split(';')[0] == 'application/json', 'Ожидается JSON', 415)
        body = json.loads(raw, parse_constant=invalid_number)
        check(isinstance(body, dict))
        return body, []

    def api(self, path, query):
        header = self.headers.get('Authorization', '')
        token = header[7:] if header.startswith('Bearer ') else ''
        method = self.command
        signing_in = path == ['auth', 'login'] and method == 'POST'
        with closing(connect(self.database)) as db, db:
            if not signing_in:
                authenticated(db, token)
            else:
                check(int(self.headers.get('Content-Length', 0)) <= 4096)
            body, files = self.body()
            db.execute('BEGIN' if method == 'GET' else 'BEGIN IMMEDIATE')
            if signing_in:
                return login(db, body, self.address)
            actor = authenticated(db, token)
            self.actor_id = actor['id']
            if path[0] in ('documents', 'incoming'):
                if method == 'GET' and len(path)==5 and path[2]=='attachments' and path[4]=='preview':
                    filename, content = documents(db, actor, method, path, body, query, files)
                    db.commit()
                    return preview(filename, content)
                return documents(db, actor, method, path, body, query, files)
            return directory(db, actor, token, method, path, body, query)

    def run(self, path, query):
        form = self.headers.get('Content-Type', '').split(';')[0] == 'multipart/form-data'
        if form:
            upload = (len(path) == 3 and path[0] == 'documents' and path[-1] in ('incoming', 'attachments'))
            check(self.command == 'POST' and (path == ['incoming'] or upload), 'Вложения не ожидаются', 415)
            check(UPLOAD_SLOTS.acquire(blocking=False), 'Сервер занят загрузкой файлов. Повторите позже.', 503)
        try:
            data = self.api(path, query)
        finally:
            if form:
                UPLOAD_SLOTS.release()
        if self.command == 'POST':
            if path == ['auth', 'logout']:
                self.subscribers.recheck(token=self.headers['Authorization'][7:])
            elif path == ['auth', 'password']:
                self.subscribers.recheck(user_id=self.actor_id)
            elif path[:2] == ['admin', 'users'] and path[3:] == ['password']:
                self.subscribers.recheck(user_id=path[2])
        directory_changed = path[:2] == ['admin', 'users'] and len(path) <= 3
        documents_changed = path[0] in ('documents', 'incoming') and path[:2] != ['incoming', 'number']
        if self.command != 'GET' and (documents_changed or directory_changed):
            self.subscribers.publish(data, self.headers['Authorization'][7:],
                                     self.headers.get('X-Delo-Tab'), directory_changed,
                                     version_change=path[2:] == ['actions'])
        return data


class Handler(BaseHTTPRequestHandler):
    timeout = 45

    def log_message(self, *args):
        pass  # Do not log search queries or document paths.

    def reply(self, status, content, media='application/json; charset=utf-8', immutable=False):
        if not isinstance(content, bytes):
            content = dump(content).encode()
        self.send_response(status)
        self.send_header('Content-Type', media)
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Cache-Control', 'public, max-age=31536000, immutable' if immutable else 'no-store')
        self.send_header('Content-Security-Policy', CSP)
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Frame-Options', 'DENY')
        if media == 'application/octet-stream':
            self.send_header('Content-Disposition', 'attachment')
        self.end_headers()
        self.wfile.write(content)

    def dispatch(self):
        try:
            url = urlsplit(self.path)
            if url.path == '/api/v1/events' and self.command == 'GET':
                return self.server.subscribers.serve(self)
            if url.path.startswith('/api/v1/'):
                path = [unquote(k) for k in url.path[8:].split('/')]
                call = ApiCall(self.server.database, self.server.subscribers, self.command,
                               self.headers, self.rfile, self.client_address[0])
                data = call.run(path, dict(parse_qsl(url.query, max_num_fields=40)))
                if isinstance(data, bytes):
                    return self.reply(200, data, 'application/octet-stream')
                return self.reply(200, data)
            check(self.command == 'GET', 'Метод недоступен', 405)
            if url.path == '/health/ready':
                with closing(connect(self.server.database)) as db:
                    db.execute('SELECT 1 FROM users LIMIT 1')
                return self.reply(200, {'ready': True})
            path = 'index.html' if url.path == '/' else url.path[1:]
            check(re.fullmatch(r'index\.html|delo(-aokb)?\.svg|assets/[\w-][\w.-]*', path)
                  and (WEB/path).is_file(), 'Страница не найдена', 404)
            hashed = bool(re.fullmatch(r'assets/[\w.-]+-[\w-]{8,}\.(js|css|woff2|webp)', path))
            media = 'text/javascript' if path.endswith('.js') else mimetypes.guess_type(path)[0]
            return self.reply(200, (WEB/path).read_bytes(), media or 'application/octet-stream', hashed)
        except Problem as e:
            self.reply(e.status, dict(detail=str(e)))
        except sqlite3.IntegrityError:
            self.reply(409, dict(detail='Такой номер, логин или тип уже существует'))
        except (ValueError, TypeError, OverflowError, RecursionError):
            self.reply(422, dict(detail='Некорректный формат данных'))
        except (ConnectionError, TimeoutError):
            return
        except Exception as e:
            print('Ошибка обработки запроса:', type(e).__name__, file=sys.stderr)
            self.reply(500, dict(detail='Ошибка сервера. Проверьте доступ к базе и свободное место.'))

    do_GET = do_POST = do_DELETE = do_PATCH = dispatch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--data-dir', default=ROOT/'data', type=Path)
    args = parser.parse_args()
    if not (WEB/'index.html').exists():
        raise SystemExit('Не найдена сборка dist-server. Выполните npm run build:server или распакуйте готовый архив.')
    os.umask(0o077)
    engine = os.environ.get('DELO_DB', 'postgres')
    if engine not in ('sqlite','postgres'):
        parser.error('DELO_DB: sqlite или postgres')
    database = None
    if engine == 'sqlite':
        args.data_dir.mkdir(parents=True, exist_ok=True)
        database = args.data_dir/'delo.sqlite3'
    with closing(connect(database)) as db:
        try:
            initialize(db, bootstrap)
        except Problem as e:
            raise SystemExit(str(e)) from None
    with ThreadingHTTPServer((args.host, args.port), Handler) as server:
        server.database = database
        server.subscribers = Subscribers()
        print(f'ДелоАОКБ — http://{args.host}:{server.server_port}/  База: {database or engine}', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
