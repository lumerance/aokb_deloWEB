"""Integration check. Requires a NEW disposable PostgreSQL database."""
from contextlib import closing
from test_backend import BackendTest
from migrate_postgres import migrate
from storage import connect, login
from documents import documents


def check():
    fixture = BackendTest()
    fixture.setUp()
    try:
        fixture.test_rounds()
        card = dict(correspondents=[], instructions=[], recipients=[fixture.first['id']])
        body = dict(group='Входящие документы', date=fixture.date, subject='Письмо', incoming=card, send=True)
        fixture.call(fixture.clerk,'POST','incoming',body,files=[('a.txt',b'file')])
        fixture.test_sessions()
        migrate(fixture.source, True)
        migrate(fixture.source)
        try:
            migrate(fixture.source)
        except SystemExit as exc:
            assert 'содержит данные' in str(exc)
        else:
            raise AssertionError('Repeated import allowed')
        with closing(connect(None)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            assert db.execute('SELECT count(*) FROM sessions').fetchone()[0] == 0
            login(db,dict(username='ADMIN',password=fixture.password),'local')
            assert documents(db,fixture.admin,'GET',['documents'],{},{},[])['total']==0
            assert documents(db,fixture.first,'GET',['documents'],{},{},[])['total']==2
            assert db.execute("SELECT permissions FROM users WHERE username='clerk'").fetchone()[0]=='[]'
            assert db.execute('SELECT count(*) FROM versions').fetchone()[0]==1
            assert {r[0] for r in db.execute('SELECT content FROM files')}=={b'old',b'new',b'file'}
    finally:
        fixture.doCleanups()


if __name__ == '__main__':
    check()
