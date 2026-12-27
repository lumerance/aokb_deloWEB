"""PostgreSQL adapter for the application's parameterized SQL statements."""
import os
import sqlite3
from pathlib import Path

import psycopg


def rows(cursor):
    # The existing repository uses both named and positional sqlite3.Row access.
    names = tuple(col.name for col in cursor.description) if cursor.description else ()

    class Row(tuple):
        def keys(self):
            return names

        def __getitem__(self, key):
            return super().__getitem__(names.index(key) if isinstance(key, str) else key)

    return Row


class Database:
    def __init__(self):
        options = {}
        if os.getenv('DELO_PG_PASSWORD_FILE'):
            options['password'] = Path(os.environ['DELO_PG_PASSWORD_FILE']).read_text().rstrip('\r\n')
        self.conn = psycopg.connect(connect_timeout=8, autocommit=True, row_factory=rows, **options)

    def __enter__(self):
        return self

    def __exit__(self, typ, value, tb):
        if self.conn.info.transaction_status != psycopg.pq.TransactionStatus.IDLE:
            self.conn.execute('ROLLBACK' if typ else 'COMMIT')

    def commit(self):
        self.conn.execute('COMMIT')

    def close(self):
        self.conn.close()

    def execute(self, sql, params=()):
        if sql == 'BEGIN IMMEDIATE':
            # Serialize read-modify-write operations, including numbering and migration.
            self.conn.execute('BEGIN')
            return self.conn.execute('SELECT pg_advisory_xact_lock(2805173)')
        if sql == 'BEGIN':
            sql = 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
        try:
            return self.conn.execute(sql.replace('instr(', 'strpos(').replace('?', '%s'), params)
        except psycopg.IntegrityError as exc:
            raise sqlite3.IntegrityError() from exc

    def executemany(self, sql, values):
        with self.conn.cursor() as cur:
            cur.executemany(sql.replace('?', '%s'), values)

    def schema(self):
        self.conn.execute('CREATE TABLE IF NOT EXISTS delo_migrations(version INTEGER PRIMARY KEY)')
        if not self.execute('SELECT 1 FROM delo_migrations WHERE version=1').fetchone():
            self.conn.execute(Path(__file__).with_name('001_postgres.sql').read_text())
            self.execute('INSERT INTO delo_migrations VALUES(1)')
