CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY, username TEXT UNIQUE, full_name TEXT,
      position TEXT DEFAULT '', department TEXT DEFAULT '', role TEXT,
      active INTEGER DEFAULT 1, secret TEXT, permissions TEXT, rowid BIGSERIAL);
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY, user_id TEXT REFERENCES users ON DELETE CASCADE, expires BIGINT);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE INDEX IF NOT EXISTS session_owner ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS attempts(address TEXT, at BIGINT);
    CREATE INDEX IF NOT EXISTS attempt_address ON attempts(address, at);
    CREATE INDEX IF NOT EXISTS attempt_expiry ON attempts(at);
    CREATE INDEX IF NOT EXISTS users_by_name ON users(full_name, id);
    CREATE TABLE IF NOT EXISTS groups(name TEXT PRIMARY KEY, data TEXT NOT NULL, rowid BIGSERIAL);
    CREATE TABLE IF NOT EXISTS documents(
      id TEXT PRIMARY KEY, number TEXT UNIQUE, owner TEXT REFERENCES users, data TEXT NOT NULL, rowid BIGSERIAL);
    CREATE TABLE IF NOT EXISTS versions(
      doc TEXT REFERENCES documents, version INTEGER, data TEXT NOT NULL, PRIMARY KEY(doc, version));
    CREATE TABLE IF NOT EXISTS files(
      id TEXT PRIMARY KEY, doc TEXT REFERENCES documents, content BYTEA NOT NULL, searchable TEXT);
    CREATE INDEX IF NOT EXISTS files_doc ON files(doc);
    CREATE TABLE IF NOT EXISTS audit(
      seq BIGSERIAL PRIMARY KEY, created_at TEXT, actor_id TEXT, actor_name TEXT, action TEXT,
      doc TEXT, version INTEGER, size_bytes INTEGER);
    CREATE INDEX IF NOT EXISTS audit_doc ON audit(doc);
    CREATE TABLE IF NOT EXISTS reservations(
      id TEXT PRIMARY KEY, number TEXT UNIQUE, owner TEXT REFERENCES users ON DELETE CASCADE,
      template TEXT, expires BIGINT);
    CREATE INDEX IF NOT EXISTS reservation_expiry ON reservations(expires);
    CREATE INDEX IF NOT EXISTS reservation_owner ON reservations(owner);
    CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY, n INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS login_lower ON users(lower(username));
CREATE TABLE IF NOT EXISTS document_readers(
    reader TEXT NOT NULL REFERENCES users, doc TEXT REFERENCES documents ON DELETE CASCADE,
    PRIMARY KEY(reader,doc));
CREATE INDEX IF NOT EXISTS readers_doc ON document_readers(doc);
