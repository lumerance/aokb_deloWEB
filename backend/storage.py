"""Common checks and persistent state. One SQLite transaction per API request."""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime, timezone, date

ROLES = ('admin', 'clerk', 'user', 'viewer')
PROFILE = ('id', 'username', 'full_name', 'role', 'position', 'department')


class Problem(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def check(ok, message='Проверьте заполненные поля', status=422):
    if not ok:
        raise Problem(status, message)


def allowed(ok):
    check(ok, 'Недостаточно прав', 403)


def now():
    return datetime.now(timezone.utc).isoformat()


def uid():
    return secrets.token_hex(16)


def dump(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def field(obj, key, size=200, required=False):
    check(isinstance(obj, dict))
    value = obj.get(key, '')
    check(isinstance(value, str) and len(value) <= size and '\x00' not in value, 'Некорректное поле '+key)
    check(not required or value.strip(), 'Заполните поле '+key)
    return value.strip()


def day(obj, name, required=False):
    value = field(obj, name, 10, required)
    if value:
        check(date.fromisoformat(value).isoformat() == value)
    return value


def array(value, limit=500):
    check(isinstance(value, list) and len(value) <= limit)
    return value


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def password(value, salt=None):
    check(isinstance(value, str) and len(value) <= 256)
    if salt is None:
        check(len(value.strip()) >= 12, 'Пароль должен содержать не менее 12 символов')
        salt = uid()
    key = hashlib.pbkdf2_hmac('sha256', value.encode(), bytes.fromhex(salt), 600_000)
    return salt + ':' + key.hex()


def matches(value, encoded):
    return hmac.compare_digest(password(value, encoded.split(':')[0]), encoded)


def connect(path):
    if path is None:
        from postgres import Database
        return Database()
    db = sqlite3.connect(path, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    return db


def index_document(db, doc):
    # Candidate rows only. The API still checks access to the specific version.
    readers = {doc['initiator_id']}
    card = doc.get('incoming', {})
    if not card.get('recall'):
        readers.update(d['userId'] for d in card.get('deliveries', []))
    readers.update(s['user_id'] for s in (doc.get('workflow') or {}).get('steps', []))
    db.execute('DELETE FROM document_readers WHERE doc=?', (doc['id'],))
    db.executemany('INSERT INTO document_readers VALUES (?,?)', [(u, doc['id']) for u in readers])


def initialize(db, first_password):
    if isinstance(db, sqlite3.Connection):
        initialize_sqlite(db)
    with db:
        db.execute('BEGIN IMMEDIATE')
        if not isinstance(db, sqlite3.Connection):
            db.schema()
        if not db.execute('SELECT 1 FROM users LIMIT 1').fetchone():
            secret = password(first_password())
            db.execute("INSERT INTO users(id,username,full_name,role,secret) VALUES (?,'admin','Администратор','admin',?)", (uid(), secret))
            for name, kind, prefix in [('Заявки','Внутренние','П'), ('Входящие документы','Входящие','В')]:
                group = dict(name=name, kind=kind, prefix=prefix, number_format='{prefix}-{counter}/{year}',
                             active=True, requires_signature=False)
                db.execute('INSERT INTO groups VALUES (?,?)', (name, dump(group)))


def initialize_sqlite(db):
    db.executescript("""
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, full_name TEXT,
      position TEXT DEFAULT '', department TEXT DEFAULT '', role TEXT,
      active INTEGER DEFAULT 1, secret TEXT, permissions TEXT);
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY, user_id TEXT REFERENCES users ON DELETE CASCADE, expires INTEGER);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE INDEX IF NOT EXISTS session_owner ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS attempts(address TEXT, at INTEGER);
    CREATE INDEX IF NOT EXISTS attempt_address ON attempts(address, at);
    CREATE INDEX IF NOT EXISTS attempt_expiry ON attempts(at);
    CREATE INDEX IF NOT EXISTS users_by_name ON users(full_name, id);
    CREATE TABLE IF NOT EXISTS groups(name TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS documents(
      id TEXT PRIMARY KEY, number TEXT UNIQUE, owner TEXT REFERENCES users, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions(
      doc TEXT REFERENCES documents, version INTEGER, data TEXT NOT NULL, PRIMARY KEY(doc, version));
    CREATE TABLE IF NOT EXISTS files(
      id TEXT PRIMARY KEY, doc TEXT REFERENCES documents, content BLOB NOT NULL, searchable TEXT);
    CREATE INDEX IF NOT EXISTS files_doc ON files(doc);
    CREATE TABLE IF NOT EXISTS audit(
      seq INTEGER PRIMARY KEY, created_at TEXT, actor_id TEXT, actor_name TEXT, action TEXT,
      doc TEXT, version INTEGER, size_bytes INTEGER);
    CREATE INDEX IF NOT EXISTS audit_doc ON audit(doc);
    CREATE TABLE IF NOT EXISTS reservations(
      id TEXT PRIMARY KEY, number TEXT UNIQUE, owner TEXT REFERENCES users ON DELETE CASCADE,
      template TEXT, expires INTEGER);
    CREATE INDEX IF NOT EXISTS reservation_expiry ON reservations(expires);
    CREATE INDEX IF NOT EXISTS reservation_owner ON reservations(owner);
    CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY, n INTEGER);
    """)
    with db:
        db.execute('BEGIN IMMEDIATE')
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='document_readers'").fetchone():
            db.execute('''CREATE TABLE document_readers(
                         reader TEXT NOT NULL, doc TEXT REFERENCES documents ON DELETE CASCADE,
                         PRIMARY KEY(reader,doc)) WITHOUT ROWID''')
            db.execute('CREATE INDEX readers_doc ON document_readers(doc)')
            for row in db.execute('SELECT data FROM documents'):
                index_document(db, json.loads(row[0]))


def page(items, query):
    offset = int(query.get('offset', 0))
    limit = int(query.get('limit', 200))
    check(0 <= offset and 1 <= limit <= 500)
    return dict(items=items[offset:offset+limit], total=len(items), offset=offset, limit=limit)


def profile(row):
    return {**{k: row[k] for k in PROFILE}, 'active':bool(row['active'])}


def audit(db, actor, action, doc=None, size=None):
    db.execute('INSERT INTO audit(created_at,actor_id,actor_name,action,doc,version,size_bytes) VALUES(?,?,?,?,?,?,?)',
               (now(), actor['id'], actor['full_name'], action, (doc or {}).get('id'),
                (doc or {}).get('current_version_number'), size))


def authenticated(db, token):
    row = db.execute('''SELECT users.* FROM users JOIN sessions ON users.id=sessions.user_id
      WHERE token=? AND expires>? AND active=1''', (digest(token), time.time())).fetchone()
    check(row is not None, 'Войдите в систему заново', 401)
    return row


def check_attempts(db, address):
    t = int(time.time())
    db.execute('DELETE FROM attempts WHERE at<?', (t-60,))
    count = db.execute('SELECT count(*) FROM attempts WHERE address=?', (address,)).fetchone()[0]
    check(count < 15, 'Слишком много попыток. Повторите через минуту', 429)
    return t


def failed_attempt(db, address, t):
    db.execute('INSERT INTO attempts VALUES (?,?)', (address,t))
    db.commit()  # Count failed attempts even though the request fails.


def login(db, body, address):
    name = field(body, 'username', 80, True)
    t = check_attempts(db, address)
    db.execute('DELETE FROM sessions WHERE expires<=?', (t,))
    row = db.execute('SELECT * FROM users WHERE lower(username)=lower(?)', (name,)).fetchone()
    valid = matches(body.get('password',''), row['secret'] if row else '00'*16+':'+'00'*32)
    if not valid or not row or not row['active']:
        failed_attempt(db, address, t)
        raise Problem(401,'Неверный логин или пароль')
    token = secrets.token_urlsafe(32)
    db.execute('INSERT INTO sessions VALUES (?,?,?)', (digest(token), row['id'], t+8*3600))
    audit(db,row,'login')
    return dict(access_token=token, token_type='bearer')


def permits(actor, group):
    return actor['role'] in ('admin','clerk') and group['active'] and (
        actor['permissions'] is None or group['name'] in json.loads(actor['permissions']))


def catalogue(db):
    groups = [json.loads(row[0]) for row in db.execute('SELECT data FROM groups ORDER BY rowid')]
    for group in groups:
        group.setdefault('purpose', 'documents' if group['kind'] == 'Входящие' else 'projects')
    return groups


def directory(db, actor, token, method, path, body, query):
    if path == ['auth','me'] and method == 'GET':
        return dict(**profile(actor), delo_backend=True, office_preview=bool(os.getenv("DELO_PREVIEW_SOCKET")))
    if path == ['auth','logout'] and method == 'POST':
        db.execute('DELETE FROM sessions WHERE token=?', (digest(token),))
        audit(db, actor, 'logout')
        return {}
    if path == ['auth','password'] and method == 'POST':
        key = 'password:' + actor['id']
        t = check_attempts(db, key)
        if not matches(body.get('current_password',''),actor['secret']):
            failed_attempt(db, key, t)
            raise Problem(422, 'Неверный текущий пароль')
        db.execute('UPDATE users SET secret=? WHERE id=?', (password(body.get('new_password')),actor['id']))
        db.execute('DELETE FROM sessions WHERE user_id=? AND token<>?',(actor['id'],digest(token)))
        audit(db,actor,'password')
        return {}
    if path == ['users'] and method == 'GET':
        offset, limit = int(query.get('offset',0)), int(query.get('limit',200))
        check(offset>=0 and 1<=limit<=500)
        rows = db.execute('''SELECT id,username,full_name,position,department,active,role FROM users
                             ORDER BY full_name,id LIMIT ? OFFSET ?''', (limit,offset))
        return dict(items=[profile(r) for r in rows], offset=offset, limit=limit,
                    total=db.execute('SELECT COUNT(*) FROM users').fetchone()[0])
    if path == ['catalog'] and method == 'GET':
        incoming = query.get('purpose') == 'documents'
        return {'groups':[g for g in catalogue(db) if permits(actor,g) and (g['purpose']=='documents') == incoming]}
    allowed(actor['role']=='admin' and path[0]=='admin')
    if path == ['admin','audit'] and method == 'GET':
        offset, limit = int(query.get('offset',0)), int(query.get('limit',100))
        check(offset>=0 and 1<=limit<=500)
        rows = db.execute('''SELECT created_at,actor_id,actor_name,action,size_bytes FROM audit
                             ORDER BY seq DESC LIMIT ? OFFSET ?''', (limit,offset))
        return dict(items=list(map(dict,rows)), total=db.execute('SELECT COUNT(*) FROM audit').fetchone()[0])
    if path[1:2] == ['groups']:
        if len(path)==2 and method=='GET':
            return dict(groups=catalogue(db))
        check((method,len(path)) in [('POST',2),('PATCH',3)])
        group = {k:field(body,k,n,True) for k,n in [('name',150),('prefix',10),('kind',30),('number_format',100)]}
        check(group['kind'] in ('Входящие','Исходящие','Внутренние','Письма граждан'))
        check(re.fullmatch(r'[\w-]+',group['prefix']) and '{counter}' in group['number_format'])
        group['purpose'] = body.get('purpose', 'documents' if group['kind']=='Входящие' else 'projects')
        check(group['purpose'] in ('documents', 'projects'))
        group.update(active=body.get('active',True), requires_signature=False)
        check(isinstance(group['active'],bool))
        name = group['name']
        if method=='POST':
            db.execute('INSERT INTO groups VALUES(?,?)',(name,dump(group)))
        else:
            old=path[2]
            current = next((g for g in catalogue(db) if g['name'] == old), None)
            check(current, 'Тип не найден', 404)
            check(group['purpose'] == current['purpose'], 'Нельзя изменить назначение группы')
            if name != old or group['kind'] != current['kind']:
                used = any(json.loads(row[0])['group'] == old for row in db.execute('SELECT data FROM documents'))
                check(not used, 'Этот тип уже используется. Создайте новый тип с нужными реквизитами.', 409)
            check(db.execute('UPDATE groups SET name=?,data=? WHERE name=?',(name,dump(group),old)).rowcount)
            if old!=name:
                for r in db.execute('SELECT id,permissions FROM users WHERE permissions IS NOT NULL').fetchall():
                    names=[name if x==old else x for x in json.loads(r['permissions'])]
                    db.execute('UPDATE users SET permissions=? WHERE id=?',(dump(names),r['id']))
        audit(db,actor,'type')
        return group
    check(path[1:2]==['users'],'Метод не найден',404)
    if len(path)==2:
        if method=='GET':
            return dict(users=[profile(r) for r in db.execute('SELECT * FROM users ORDER BY rowid')])
        check(method=='POST')
        name=field(body,'username',80,True)
        role=body.get('role','user')
        check(re.fullmatch(r'[a-zA-Z0-9_.-]{3,80}',name) and role in ROLES)
        key=uid()
        db.execute('''INSERT INTO users(id,username,full_name,position,department,role,secret)
                      VALUES(?,?,?,?,?,?,?)''',(key,name,field(body,'full_name',200,True),
                      field(body,'position',160),field(body,'department',160),role,password(body.get('password'))))
    else:
        key=path[2]
        target=db.execute('SELECT * FROM users WHERE id=?',(key,)).fetchone()
        check(target,'Сотрудник не найден',404)
        if path[3:]==['registration-permissions']:
            names=[g['name'] for g in catalogue(db)]
            if method=='GET':
                return dict(groups=json.loads(target['permissions']) if target['permissions'] else names)
            allowed(key!=actor['id'] and method=='PATCH')
            selected=array(body.get('groups'))
            check(all(x in names for x in selected))
            db.execute('UPDATE users SET permissions=? WHERE id=?',(dump(selected),key))
            audit(db,actor,'permissions')
            return {}
        if path[3:]==['password'] and method=='POST':
            allowed(key!=actor['id'])
            db.execute('UPDATE users SET secret=? WHERE id=?',(password(body.get('new_password')),key))
            db.execute('DELETE FROM sessions WHERE user_id=?',(key,))
            audit(db,actor,'password')
            return {}
        check(len(path)==3)
        if method=='DELETE':
            allowed(key!=actor['id'])
            # Keep all historical references, including registrations and drafts.
            used=db.execute('''SELECT 1 FROM documents WHERE owner=? OR instr(data,?)>0
                               UNION ALL SELECT 1 FROM versions WHERE instr(data,?)>0 LIMIT 1''',(key,key,key)).fetchone()
            check(not used,'Сотрудник связан с документами. Заблокируйте учётную запись.',409)
            db.execute('DELETE FROM users WHERE id=?',(key,))
            audit(db,actor,'user')
            return {}
        check(method=='PATCH')
        allowed(key!=actor['id'] or not {'role','active'}.intersection(body))
        merged={**dict(target),**body}
        check(merged['role'] in ROLES and ('active' not in body or isinstance(body['active'],bool)))
        db.execute('UPDATE users SET full_name=?,position=?,department=?,active=?,role=? WHERE id=?',
                   (field(merged,'full_name',200,True),field(merged,'position',160),field(merged,'department',160),
                    int(merged['active']),merged['role'],key))
        if not merged['active'] or target['role']!=merged['role']:
            db.execute('DELETE FROM sessions WHERE user_id=?',(key,))
    audit(db,actor,'user')
    return profile(db.execute('SELECT * FROM users WHERE id=?',(key,)).fetchone())
