"""Initialize the application in an existing PostgreSQL database."""
from contextlib import closing

from server import bootstrap
from storage import connect, initialize


if __name__ == '__main__':
    with closing(connect(None)) as db:
        initialize(db, bootstrap)
    print('Инициализация завершена. Пароли существующих пользователей сохранены.')
