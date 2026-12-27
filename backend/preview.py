"""Private Office conversion service over a local Unix socket."""
import os
import socket
import socketserver
import subprocess
import tempfile
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from threading import BoundedSemaphore

from storage import Problem

FORMATS = {'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp', 'rtf'}
SOCKET = os.getenv('DELO_PREVIEW_SOCKET')
SLOTS = BoundedSemaphore(2)
MAX = 64 * 1024**2


class Client(HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(70)
        self.sock.connect(SOCKET)


def preview(filename, content):
    ext = filename.rpartition('.')[2].lower()
    if not SOCKET or ext not in FORMATS:
        raise Problem(404, 'Предпросмотр недоступен')
    if not SLOTS.acquire(False):
        raise Problem(503, 'Сервис просмотра занят')
    conn = Client('localhost')
    try:
        conn.request('POST', '/'+ext, content)
        response = conn.getresponse()
        pdf = response.read(MAX+1)
        if response.status != 200 or len(pdf)>MAX or not pdf.startswith(b'%PDF-'):
            raise Problem(422, 'Не удалось подготовить PDF')
        return pdf
    except OSError:
        raise Problem(503, 'Сервис просмотра недоступен') from None
    finally:
        conn.close()
        SLOTS.release()


def convert(ext, data):
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder).resolve()
        source = root/('input.'+ext)
        source.write_bytes(data)
        subprocess.run(['soffice', '-env:UserInstallation='+(root/'profile').as_uri(),
                        '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', str(root), str(source)],
                       cwd=root, timeout=30, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        output = root/'input.pdf'
        if output.stat().st_size > MAX:
            raise ValueError()
        return output.read_bytes()


class Worker(BaseHTTPRequestHandler):
    timeout = 40

    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            ext = self.path[1:]
            length = int(self.headers['Content-Length'])
            if ext not in FORMATS or not 0 < length <= MAX:
                raise ValueError()
            pdf = convert(ext, self.rfile.read(length))
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            return self.send_error(422)
        self.send_response(200)
        self.send_header('Content-Length', str(len(pdf)))
        self.end_headers()
        self.wfile.write(pdf)


if __name__ == '__main__':
    os.umask(0o077)
    Path(SOCKET).unlink(missing_ok=True)
    with socketserver.UnixStreamServer(SOCKET, Worker) as worker:
        worker.serve_forever()
