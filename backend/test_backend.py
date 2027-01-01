"""Transactional access, approval and authentication checks on a disposable DB."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import unittest

from backup import backup
from documents import documents
from storage import Problem, authenticated, connect, directory, initialize, login, uid


class BackendTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name)/'test.sqlite3'
        self.db = connect(self.source)
        self.addCleanup(self.db.close)
        self.password = uid()
        initialize(self.db, lambda: self.password)
        self.admin = self.db.execute('SELECT * FROM users').fetchone()
        self.clerk = self.user('clerk', 'clerk')
        self.first = self.user('first')
        self.second = self.user('second')
        self.pending = self.user('pending')
        self.date = datetime.now(timezone.utc).date().isoformat()

    def user(self, name, role='user'):
        with self.db:
            profile = directory(self.db, self.admin, '', 'POST', ['admin', 'users'],
                                dict(full_name=name, username=name, password=self.password, role=role), {})
        return self.db.execute('SELECT * FROM users WHERE id=?', (profile['id'],)).fetchone()

    def call(self, actor, method, path, body=None, query=None, files=None):
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            return documents(self.db, actor, method, path.split('/'), body or {}, query or {}, files or [])

    def denied(self, status, *args, **kwargs):
        with self.assertRaises(Problem) as failure:
            self.call(*args, **kwargs)
        self.assertEqual(failure.exception.status, status)

    def test_group_purpose(self):
        group = dict(name='Приказы', kind='Внутренние', purpose='documents',
                     number_format='{prefix}-{counter}/{year}', prefix='ПК')
        with self.db:
            directory(self.db, self.admin, '', 'POST', ['admin','groups'], group, {})
        for purpose in ('projects', 'documents'):
            result = directory(self.db, self.clerk, '', 'GET', ['catalog'], {}, dict(purpose=purpose))
            self.assertEqual('Приказы' in [g['name'] for g in result['groups']], purpose=='documents')
        body = dict(group='Приказы', date=self.date, subject='Приказ', send=False,
                    incoming=dict(recipients=[], correspondents=[], instructions=[]))
        self.denied(403, self.clerk, 'POST', 'documents', body)
        doc = self.call(self.clerk, 'POST', 'incoming', body)
        self.assertEqual(doc['kind'], 'Внутренние')
        self.assertEqual(doc['number'], 'ПК-1/'+self.date[:4])

    def test_rounds(self):
        people = [self.first, self.second, self.pending]
        reviewers = [dict(user_id=p['id']) for p in people]
        create = dict(group='Заявки', subject='Заявка', date=self.date, review_days=3,
                      section='projects', initiator_id=self.admin['id'], draft_reviewers=[p['id'] for p in people])
        self.denied(403, self.first, 'POST', 'documents', create)
        doc = self.call(self.clerk, 'POST', 'documents', create)
        self.assertEqual(doc['initiator_id'], self.clerk['id'])
        self.assertFalse(doc['due'])
        self.assertFalse(doc['deadline'])
        for days in (0, -1, 1.5, True):
            self.denied(422, self.clerk, 'POST', 'documents', dict(create, review_days=days))
        path = 'documents/'+doc['id']
        first = self.call(self.clerk, 'POST', path+'/attachments', query={'revision': 1}, files=[('a.txt', b'old')])
        old = path+'/attachments/'+first['attachment']['id']
        self.denied(404, self.first, 'GET', old)
        start = dict(revision=2, mode='parallel', reviewers=reviewers)
        doc = self.call(self.clerk, 'POST', path+'/workflow', start)
        published = datetime.fromisoformat(doc['published_at'])
        self.assertEqual(datetime.fromisoformat(doc['deadline'])-published, timedelta(days=3))
        self.assertEqual({s['due_at'] for s in doc['workflow']['steps']}, {doc['deadline']})
        for url in (path, old, path+'/workflow', path+'/versions', path+'/history'):
            self.denied(404, self.admin, 'GET', url)
        self.assertEqual(self.call(self.admin, 'GET', 'documents')['total'], 0)
        self.call(self.second, 'POST', 'documents/read', dict(document_ids=[doc['id']], unread=False))
        self.assertTrue(self.call(self.clerk, 'GET', path)['workflow']['steps'][1]['first_viewed_at'])
        vote = [path+'/workflow/'+step['id']+'/decision' for step in doc['workflow']['steps']]
        self.denied(403, self.second, 'POST', vote[0], dict(revision=3, decision='approve'))
        self.denied(422, self.first, 'POST', vote[0], dict(revision=3, decision='reject', comment=' '))
        self.call(self.first, 'POST', vote[0], dict(revision=3, decision='approve_with_comment', comment='Точка'))
        self.denied(409, self.second, 'POST', vote[1], dict(revision=3, decision='approve'))
        self.denied(422, self.clerk, 'POST', path+'/actions', dict(revision=4, action='new_version'))
        self.call(self.second, 'POST', vote[1], dict(revision=4, decision='reject', comment='Сумма'))
        self.call(self.clerk, 'POST', path+'/actions', dict(revision=5, action='new_version'))
        self.call(self.clerk, 'DELETE', old, query={'revision': 6})
        new = self.call(self.clerk, 'POST', path+'/attachments', query={'revision': 7}, files=[('b.txt', b'new')])
        self.assertEqual(self.call(self.first, 'GET', old), b'old')
        self.denied(404, self.first, 'GET', path+'/attachments/'+new['attachment']['id'])
        self.assertEqual(self.call(self.first, 'GET', 'documents', query=dict(q='new', search_in='files'))['total'], 0)
        self.denied(409, self.pending, 'POST', vote[2], dict(revision=5, decision='approve'))
        self.denied(422, self.clerk, 'POST', path+'/workflow', dict(start, revision=8))
        doc = self.call(self.clerk, 'POST', path+'/workflow', dict(start, revision=8, reviewers=reviewers[1:]))
        self.assertEqual(doc['workflow']['steps'][0]['source_version_number'], 1)
        self.assertGreater(datetime.fromisoformat(doc['published_at']), published)
        self.assertEqual(datetime.fromisoformat(doc['deadline'])-datetime.fromisoformat(doc['published_at']), timedelta(days=3))
        self.assertEqual(self.call(self.first, 'GET', old), b'old')
        for person, step in zip(people[1:], doc['workflow']['steps'][1:]):
            doc = self.call(person, 'POST', path+'/workflow/'+step['id']+'/decision',
                            dict(revision=doc['revision'], decision='approve'))
        self.assertEqual(doc['status'], 'Согласован')

    def test_receipts(self):
        card = dict(correspondents=[], instructions=[], recipients=[self.first['id'], self.second['id']],
                    deliveries=[dict(userId=self.pending['id'])])
        data = dict(group='Входящие документы', date=self.date, subject='Письмо', incoming=card, send=True)
        self.denied(422, self.clerk, 'POST', 'incoming', data, files=[('a.txt', b'file'), ('../x', b'')])
        self.assertEqual(self.call(self.clerk, 'GET', 'documents')['total'], 0)
        doc = self.call(self.clerk, 'POST', 'incoming', data, files=[('a.txt', b'file')])
        path = 'documents/'+doc['id']
        self.denied(404, self.pending, 'GET', path)
        self.denied(409, self.clerk, 'POST', path+'/incoming', dict(data, revision=1))
        for _ in range(2):
            self.call(self.first, 'POST', 'documents/read', dict(document_ids=[doc['id']], unread=False))
        second = self.call(self.second, 'GET', path)
        self.assertTrue(second['unread'])
        self.assertEqual(len(second['incoming']['deliveries']), 1)
        extended = self.call(self.clerk, 'POST', path+'/distribute', dict(revision=1, recipients=[self.pending['id']]))
        self.assertTrue(extended['incoming']['deliveries'][0]['readAt'])
        self.assertEqual(len(extended['incoming']['deliveries']), 3)

    def test_recall(self):
        from realtime import recipients
        card = dict(correspondents=[], instructions=[], recipients=[self.first['id'],self.second['id']])
        body = dict(group='Входящие документы', date=self.date, subject='Письмо', incoming=card, send=True)
        doc = self.call(self.clerk,'POST','incoming',body,files=[('sample.txt',b'file')])
        path = 'documents/'+doc['id']
        read = dict(document_ids=[doc['id']],unread=False)
        self.call(self.first,'POST','documents/read',read)
        request = dict(revision=1,reason='Неверный адресат')
        self.denied(403,self.first,'POST',path+'/recall',request)
        self.denied(422,self.clerk,'POST',path+'/recall',dict(request,reason=' '))
        self.denied(409,self.clerk,'POST',path+'/recall',dict(request,revision=0))
        result = self.call(self.clerk,'POST',path+'/recall',request)
        self.assertEqual(result['status'],'Отозван')
        self.assertEqual(result['incoming']['recall']['reason'],request['reason'])
        self.assertTrue(result['incoming']['deliveries'][0]['readAt'])
        self.assertEqual(self.call(self.clerk,'GET',path),result)
        file = path+'/attachments/'+doc['attachments'][0]['id']
        for user in [self.first,self.second]:
            self.assertIn(user['id'],recipients(result,False)[1])
            self.assertEqual(self.call(user,'GET','documents')['total'],0)
            for url in [path,file,file+'/preview']:
                self.denied(404,user,'GET',url)
            self.denied(404,user,'POST','documents/read',read)
        self.denied(409,self.clerk,'POST',path+'/distribute',dict(revision=2,recipients=[self.pending['id']]))
        self.denied(409,self.clerk,'POST',path+'/recall',dict(request,revision=2))

    def test_reserved_numbers(self):
        body = dict(group='Входящие документы', date=self.date, subject='Письмо', send=False,
                    incoming=dict(correspondents=[], instructions=[], recipients=[]))
        def reserve():
            return self.call(self.clerk, 'POST', 'incoming/number', body)
        self.denied(403, self.first, 'POST', 'incoming/number', body)
        a, b = reserve(), reserve()
        self.assertNotEqual(a['number'], b['number'])
        self.denied(409, self.admin, 'POST', 'incoming', dict(body, **b))
        saved = self.call(self.clerk, 'POST', 'incoming', dict(body, **b))
        self.assertEqual(saved['number'], b['number'])
        self.denied(409, self.clerk, 'POST', 'incoming', dict(body, **b))
        self.call(self.clerk, 'DELETE', 'incoming/number/'+a['reservation'])
        self.assertEqual(reserve()['number'], a['number'])
        direct = self.call(self.clerk, 'POST', 'incoming', body)
        self.assertNotIn(direct['number'], (a['number'], b['number']))

    def test_document_links(self):
        card = dict(correspondents=[dict(signedBy='Подписавший')], instructions=[],
                    executor='Контакт', documentType='Приказ', recipients=[self.first['id']])
        body = dict(group='Входящие документы', date=self.date, subject='Приказ', incoming=card, send=True)
        old = self.call(self.clerk, 'POST', 'incoming', body)
        card['recipients'].append(self.second['id'])
        card['references'] = [dict(id=old['id'])]
        self.denied(422, self.admin, 'POST', 'incoming', body)
        new = self.call(self.clerk, 'POST', 'incoming', dict(body, subject='Об отмене'))
        path = 'documents/'+new['id']
        a = self.call(self.first, 'GET', path)
        self.assertEqual(a['incoming']['references'], card['references'])
        self.assertEqual(a['incoming']['executor'], 'Контакт')
        self.assertTrue(a['unread'])
        b = self.call(self.second, 'GET', path)
        self.assertNotIn(old['id'], str(b))
        self.denied(404, self.second, 'GET', 'documents/'+old['id'])
        read = dict(document_ids=[new['id']], unread=False)
        self.denied(403, self.clerk, 'POST', 'documents/read', read)
        self.call(self.first, 'POST', 'documents/read', read)
        self.assertFalse(self.call(self.first, 'GET', path)['unread'])
        self.assertTrue(self.call(self.second, 'GET', path)['unread'])
        self.assertTrue(self.call(self.first, 'GET', 'documents/'+old['id'])['unread'])
        card['references'] *= 2
        self.denied(422, self.clerk, 'POST', 'incoming', body)

    def test_reader_migration(self):
        message = dict(group='Входящие документы', date=self.date, subject='Письмо', send=True,
                       incoming=dict(correspondents=[], instructions=[], recipients=[self.first['id']]))
        letter = self.call(self.clerk, 'POST', 'incoming', message)
        project = dict(group='Заявки', subject='Заявка', date=self.date, section='projects',
                       draft_reviewers=[self.first['id']])
        draft = self.call(self.clerk, 'POST', 'documents', project)
        self.db.execute('DROP TABLE document_readers')
        initialize(self.db, self.fail)
        initialize(self.db, self.fail)
        self.assertEqual(self.call(self.clerk, 'GET', 'documents')['total'], 2)
        visible = self.call(self.first, 'GET', 'documents')['items']
        self.assertEqual([row['id'] for row in visible], [letter['id']])
        self.assertEqual(self.call(self.admin, 'GET', 'documents')['total'], 0)
        self.denied(404, self.first, 'GET', 'documents/'+draft['id'])
        self.denied(409, self.clerk, 'PATCH', 'documents/'+draft['id'], dict(revision=True, subject='Ошибка'))
        self.assertEqual(self.call(self.clerk, 'GET', 'documents/'+draft['id'])['subject'], 'Заявка')

    def test_password_limits_and_revocation(self):
        data = dict(username='clerk', password=self.password)
        with self.db:
            key, other = [login(self.db, data, 'local')['access_token'] for _ in range(2)]
        def change():
            with self.db:
                directory(self.db, self.clerk, key, 'POST', ['auth','password'],
                          dict(current_password=self.password, new_password=uid()), {})
        with self.db:
            self.db.executemany("INSERT INTO attempts VALUES (?,unixepoch())",
                                [('password:'+self.clerk['id'],)]*15)
        with self.assertRaises(Problem) as failure:
            change()
        self.assertEqual(failure.exception.status, 429)
        with self.db:
            self.db.execute('UPDATE attempts SET at=at-61')
        change()
        self.assertEqual(authenticated(self.db, key)['id'], self.clerk['id'])
        with self.assertRaises(Problem):
            authenticated(self.db, other)

    def test_unsent_registration(self):
        card = dict(group='Входящие документы', date=self.date, subject='Письмо', send=False,
                    incoming=dict(correspondents=[], instructions=[], recipients=[self.first['id']]))
        doc = self.call(self.clerk, 'POST', 'incoming', card)
        endpoint = 'documents/'+doc['id']+'/incoming'
        self.denied(409, self.clerk, 'POST', endpoint, dict(card, group='Заявки', revision=1))
        self.assertEqual(self.call(self.first, 'GET', 'documents')['total'], 0)
        self.call(self.clerk, 'POST', endpoint, dict(card, send=True, revision=1))
        self.assertEqual(self.call(self.first, 'GET', 'documents')['total'], 1)
        self.assertEqual(self.call(self.second, 'GET', 'documents')['total'], 0)

    def test_incoming_privacy_and_preview(self):
        card = dict(access='Закрытый', recipients=[self.first['id'],self.second['id']], correspondents=[],
                    instructions=[dict(executors=[self.first['id']],text='Личное поручение')])
        body = dict(group='Входящие документы', date=self.date, subject='Письмо', send=True, incoming=card)
        doc = self.call(self.clerk,'POST','incoming',body,files=[('sample.docx',b'original')])
        path = 'documents/'+doc['id']
        preview = path+'/attachments/'+doc['attachments'][0]['id']+'/preview'
        self.denied(404,self.pending,'GET',preview)
        self.assertEqual(self.call(self.first,'GET',preview),('sample.docx',b'original'))
        self.denied(403,self.clerk,'POST',path+'/distribute',dict(revision=1,recipients=[self.pending['id']]))
        for access in ('Закрытый','Ограниченный','ДСП','Общий'):
            card.update(personalAccess=access=='Общий', urgent=True, electronicOriginal=True)
            card['access'] = access
            message = self.call(self.clerk,'POST','incoming',body)
            view = self.call(self.second,'GET','documents/'+message['id'])
            self.assertTrue(view['incoming']['urgent'])
            self.assertTrue(view['incoming']['electronicOriginal'])
            self.assertNotIn('Личное поручение',str(view))
            self.assertNotIn(self.first['id'],str(view))
            self.assertIn('Личное поручение',str(self.call(self.first,'GET','documents/'+message['id'])))
            self.assertEqual(self.call(self.second,'GET','documents',query={'q':'Личное поручение'})['total'],0)
        card['access']='unknown'
        self.denied(422,self.clerk,'POST','incoming',body)

    def test_backup(self):
        with self.db:
            login(self.db, dict(username='clerk', password=self.password), 'local')
        data = dict(group='Входящие документы', date=self.date, subject='Письмо', send=False,
                    incoming=dict(correspondents=[], instructions=[], recipients=[]))
        self.call(self.clerk, 'POST', 'incoming', data, files=[('a.txt', b'content')])
        target = self.source.with_name('backup.sqlite3')
        backup(self.source, target)
        restored = connect(target)
        self.addCleanup(restored.close)
        self.assertEqual(restored.execute('SELECT content FROM files').fetchone()[0], b'content')
        self.assertEqual(restored.execute('SELECT COUNT(*) FROM sessions').fetchone()[0], 0)
        with self.assertRaises(FileExistsError):
            backup(self.source, target)

    def test_sessions(self):
        data = dict(username='clerk', password=self.password)
        path = ['admin', 'users', self.clerk['id']]
        with self.db:
            key = login(self.db, data, 'local')['access_token']
            self.assertEqual(authenticated(self.db, key)['id'], self.clerk['id'])
            directory(self.db, self.admin, '', 'PATCH', path+['registration-permissions'], dict(groups=[]), {})
            self.assertEqual(directory(self.db, authenticated(self.db, key), key, 'GET', ['catalog'], {}, {})['groups'], [])
            directory(self.db, self.admin, '', 'POST', path+['password'], dict(new_password=uid()), {})
            with self.assertRaises(Problem):
                authenticated(self.db, key)
            with self.assertRaises(Problem):
                login(self.db, data, 'local')


if __name__ == '__main__':
    unittest.main()
