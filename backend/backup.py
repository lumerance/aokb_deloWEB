"""Write a consistent snapshot of the database including all attachments."""
from argparse import ArgumentParser
from contextlib import closing
from pathlib import Path
import os
import sqlite3

from storage import connect


def backup(source, destination):
    if not source.is_file():
        raise SystemExit('Файл базы не найден.')
    os.umask(0o077)
    with destination.open('xb'):
        pass
    with closing(connect(source)) as db, closing(sqlite3.connect(destination)) as copy:
        db.backup(copy)
        copy.execute('PRAGMA secure_delete=ON')
        with copy:
            copy.execute('DELETE FROM sessions')
            copy.execute('DELETE FROM attempts')
            if copy.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reservations'").fetchone():
                copy.execute('DELETE FROM reservations')
        if copy.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or copy.execute('PRAGMA foreign_key_check').fetchone():
            raise SystemExit('Проверка резервной копии не пройдена.')


if __name__ == '__main__':
    if os.getenv("DELO_DB") == "postgres":
        raise SystemExit("Для PostgreSQL используйте pg_dump, см. docs/postgres.md")
    parser = ArgumentParser()
    parser.add_argument('destination', type=Path)
    parser.add_argument('--data-dir', default=Path(__file__).resolve().parents[1]/'data', type=Path)
    args = parser.parse_args()
    backup(args.data_dir/'delo.sqlite3', args.destination)
    print('Проверенная копия сохранена:', args.destination)
