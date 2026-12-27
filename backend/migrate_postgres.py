"""One-way, verified import into an empty PostgreSQL database."""
import argparse
from contextlib import closing
import json
from pathlib import Path
import sqlite3

from postgres import Database
from storage import index_document

COLUMNS = {
    'users': 'id,username,full_name,position,department,role,active,secret,permissions',
    'groups': 'name,data',
    'documents': 'id,number,owner,data',
    'versions': 'doc,version,data',
    'files': 'id,doc,content,searchable',
    'audit': 'seq,created_at,actor_id,actor_name,action,doc,version,size_bytes',
    'counters': 'name,n',
}


def migrate(path, dry_run=False):
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro', uri=True)) as src, closing(Database()) as dst, dst:
        src.execute('BEGIN')
        if src.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or src.execute('PRAGMA foreign_key_check').fetchone():
            raise SystemExit('Нарушена целостность исходной базы')
        if not src.execute("SELECT 1 FROM users WHERE active=1 AND role='admin'").fetchone():
            raise SystemExit('Нет активного администратора')
        dst.execute('BEGIN IMMEDIATE')
        dst.schema()
        for table in (*COLUMNS, 'document_readers','sessions','reservations','attempts'):
            if dst.execute(f'SELECT 1 FROM {table} LIMIT 1').fetchone():
                raise SystemExit('Целевая база содержит данные. Перенос отменён.')
        for table, columns in COLUMNS.items():
            placeholders = ','.join('?' for _ in columns.split(','))
            insert = f'INSERT INTO {table}({columns}) VALUES({placeholders}) RETURNING {columns}'
            count = 0
            for row in src.execute(f'SELECT {columns} FROM {table} ORDER BY rowid'):
                if table == 'files' and row[3]:
                    row = (*row[:3], row[3].replace(chr(0), ' '))
                if dst.execute(insert,row).fetchone() != row:
                    raise SystemExit(f'Расхождение при переносе {table}')
                if table == 'documents':
                    index_document(dst, json.loads(row[3]))
                count += 1
            if dst.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0] != count:
                raise SystemExit(f'Ошибка количества строк {table}')
            print(table, count)
        for key, raw in src.execute('SELECT id,data FROM documents UNION ALL SELECT doc,data FROM versions'):
            doc = json.loads(raw)
            if doc['id'] != key:
                raise SystemExit('Расхождение идентификатора карточки')
            for item in doc['attachments']:
                file = dst.execute('SELECT octet_length(content) FROM files WHERE id=? AND doc=?',
                                   (item['id'],key)).fetchone()
                if not file or file[0] != item['size_bytes']:
                    raise SystemExit('Нарушена связь с вложением')
        if dry_run:
            dst.execute('ROLLBACK')
        else:
            dst.execute("SELECT setval(pg_get_serial_sequence('audit','seq'),COALESCE(MAX(seq),0)+1,false) FROM audit")
    print('Проверка пройдена. Транзакция отменена.' if dry_run else 'Данные перенесены.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('--dry-run',action='store_true')
    args = parser.parse_args()
    migrate(args.source,args.dry_run)
