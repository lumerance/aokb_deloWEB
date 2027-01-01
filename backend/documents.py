"""Access checks precede search, counts, pagination and attachment selection."""
import json
import time

from incoming import can_open, register, distribute, reference_target
from storage import index_document, Problem, allowed, array, check, day, dump, field, now, uid, audit, page, catalogue, permits
from workflow import edit_project, submit, decide, revise


def step_for(doc, who):
    return next((s for s in (doc['workflow'] or {}).get('steps', []) if s['user_id'] == who), None)


def receipt(doc, who):
    if doc['incoming'].get('recall'):
        return None
    return next((r for r in doc['incoming']['deliveries'] if r['userId'] == who), None)


def visible(db, doc, who):
    owner = doc['initiator_id'] == who
    if 'incoming' in doc:
        delivery = receipt(doc, who)
        if not can_open(doc, who):
            return
        if not owner:
            card = doc['incoming']
            refs = [r if reference_target(db, r['id'], who) else {}
                    for r in card.get('references', [])]
            if card.get('personalAccess') or card.get('access') in ('ДСП', 'Ограниченный', 'Закрытый'):
                tasks = [dict(t, executors=[who]) for t in card['instructions'] if who in t['executors']]
                card = dict(card, recipients=[who], instructions=tasks, addressees='')
                doc = dict(doc, resolution='\n'.join(t['text'] for t in tasks))
            doc = dict(doc, incoming=dict(card, deliveries=[delivery], references=refs))
        return dict(doc, unread=bool(delivery and 'readAt' not in delivery))
    if not owner and doc['status'] == 'Черновик':
        previous = db.execute('SELECT data FROM versions WHERE doc=? ORDER BY version DESC LIMIT 1',
                              (doc['id'],)).fetchone()
        if not previous:
            return
        doc = json.loads(previous[0])
    step = step_for(doc, who)
    if owner or step:
        return dict(doc, unread=bool(step and doc['workflow']['status'] == 'active'
                                     and not step.get('source_version_number') and not step.get('first_viewed_at')))


def load(db, key):
    row = db.execute('SELECT data FROM documents WHERE id=?', (key,)).fetchone()
    check(row, 'Документ недоступен', 404)
    return json.loads(row[0])


def search(db, doc, query):
    section = query.get('section')
    if section and section != doc['section'] and section != 'review':
        return False
    if not query.get('date_from', '') <= doc['date'] <= query.get('date_to', '9999-12-31'):
        return False
    if query.get('status') and doc['status'] != query['status']:
        return False
    term = query.get('q', '').lstrip('№ ').strip().casefold()
    scope = query.get('search_in', 'metadata')
    if not term:
        return True
    if scope != 'files':
        fields = ['number', 'subject', 'description', 'sender', 'group', 'note', 'resolution']
        if any(term in doc.get(k, '').casefold() for k in fields):
            return True
        card = doc.get('incoming', {})
        if any(term in card.get(k, '').casefold() for k in ('executor', 'documentType', 'content')) or any(
                term in c['outgoingNumber'].casefold() for c in card.get('correspondents', [])):
            return True
    if scope in ('files', 'all'):
        for f in doc['attachments']:
            if term in f['filename'].casefold() or term in db.execute(
                    'SELECT searchable FROM files WHERE id=?', (f['id'],)).fetchone()[0]:
                return True
    return False


def listing(db, who, query):
    result = []
    candidates = db.execute('''SELECT d.data FROM document_readers r JOIN documents d ON d.id=r.doc
                               WHERE r.reader=? ORDER BY d.rowid DESC''', (who,))
    for row in candidates:
        doc = visible(db, json.loads(row[0]), who)
        if not doc or not search(db, doc, query):
            continue
        if query.get('section') == 'review' and not step_for(doc, who):
            continue
        result.append(doc)
    key = query.get('sort', 'date')
    check(key in ('date', 'due', 'subject', 'number'))
    result.sort(key=lambda d: d[key].casefold(), reverse=query.get('desc', 'true') == 'true')
    return page(result, query)


def registration(db, actor, name, incoming):
    group = next((g for g in catalogue(db) if g['name'] == name), None)
    allowed(group and permits(actor, group) and (group['purpose'] == 'documents') == incoming)
    return group


def number_template(group, year):
    return group['number_format'].replace('{prefix}', group['prefix']).replace('{year}', year)


def next_number(db, template):
    # Only advance past committed numbers. Cancelled forms leave reusable slots.
    db.execute('DELETE FROM reservations WHERE expires<=?', (time.time(),))
    row = db.execute('SELECT n FROM counters WHERE name=?', (template,)).fetchone()
    counter = row[0] if row else 0
    contiguous = True
    while True:
        counter += 1
        number = template.replace('{counter}', str(counter))
        if db.execute('SELECT 1 FROM documents WHERE number=?', (number,)).fetchone():
            if contiguous:
                db.execute('INSERT INTO counters VALUES (?,?) ON CONFLICT(name) DO UPDATE SET n=excluded.n',
                           (template, counter))
        elif db.execute('SELECT 1 FROM reservations WHERE number=?', (number,)).fetchone():
            contiguous = False
        else:
            return number


def reserve(db, actor, body):
    group = registration(db, actor, field(body, 'group'), True)
    template = number_template(group, day(body, 'date', True)[:4])
    db.execute('DELETE FROM reservations WHERE id=? AND owner=?', (field(body, 'reservation'), actor['id']))
    number = next_number(db, template)
    count = db.execute('SELECT count(*) FROM reservations WHERE owner=?', (actor['id'],)).fetchone()[0]
    check(count < 30, 'Слишком много открытых регистраций. Закройте лишние формы.', 429)
    key = uid()
    db.execute('INSERT INTO reservations VALUES (?,?,?,?,?)',
               (key, number, actor['id'], template, int(time.time()) + 8*3600))
    return dict(reservation=key, number=number)


def allocate(db, actor, template, body):
    if not body or not (body.get('reservation') or body.get('number')):
        return next_number(db, template)
    number = field(body, 'number', 150, True)
    taken = db.execute("""DELETE FROM reservations WHERE id=? AND owner=?
                        AND template=? AND number=? AND expires>?""",
                       (field(body, 'reservation'), actor['id'], template, number, time.time()))
    check(taken.rowcount == 1, 'Номер больше не зарезервирован. Обновите номер.', 409)
    return number


def attach(db, doc, actor, upload):
    name, content = upload
    check(0 < len(name) <= 255 and not any(ord(c) < 32 or c in '/\\' for c in name), 'Некорректное имя файла')
    check(len(doc['attachments']) < 50, 'Допустимо до 50 вложений')
    check(sum(f['size_bytes'] for f in doc['attachments'])+len(content) <= 64*1024**2,
          'Вложения одной версии превышают 64 МБ', 413)
    info = dict(id=uid(), filename=name, size_bytes=len(content))
    text = ''
    if name.lower().endswith(('.txt', '.md', '.csv')):
        text = content[:1024**2].decode('utf-8', 'replace').replace(chr(0), ' ').casefold()
    db.execute('INSERT INTO files VALUES (?,?,?,?)', (info['id'], doc['id'], content, text))
    doc['attachments'].append(info)
    audit(db, actor, 'upload', doc, len(content))
    return info


def write(db, doc, actor, action):
    doc['revision'] += 1
    db.execute('UPDATE documents SET data=? WHERE id=?', (dump(doc), doc['id']))
    if doc['revision'] == 1 or action in ('submit', 'distribute', 'recall'):
        index_document(db, doc)
    if action:
        audit(db, actor, action, doc)
    return visible(db, doc, actor['id'])


def save_incoming(db, doc, actor, body, uploads):
    check(body.get('group') == doc['group'], 'Нельзя сменить группу зарегистрированного документа', 409)
    check(not doc.get('incoming', {}).get('deliveries'), 'Отправленный документ нельзя изменять', 409)
    previous = doc['attachments']
    doc.update(date=day(body, 'date', True), group=field(body, 'group'), attachments=[])
    registration(db, actor, doc['group'], True)
    register(db, doc, body)
    # Keep unchanged originals and avoid counting an existing file as another upload.
    for name, content in uploads:
        same = next((f for f in previous if f['filename'] == name and f['size_bytes'] == len(content)
                     and db.execute('SELECT content FROM files WHERE id=?', (f['id'],)).fetchone()[0] == content), None)
        if same:
            previous.remove(same)
            doc['attachments'].append(same)
        else:
            attach(db, doc, actor, (name, content))
    db.executemany('DELETE FROM files WHERE id=?', [(f['id'],) for f in previous])
    audit(db, actor, 'incoming', doc)
    return write(db, doc, actor, 'distribute' if body['send'] else None)


def create(db, actor, body, incoming, uploads):
    group = registration(db, actor, field(body, 'group'), incoming)
    date = day(body, 'date', True)
    number = allocate(db, actor, number_template(group, date[:4]), body if incoming else None)
    doc = dict(id=uid(), number=number, date=date, group=group['name'], initiator_id=actor['id'],
               assignee_id=actor['id'], author=actor['full_name'], current_version_number=1,
               revision=0, attachments=[], workflow=None)
    db.execute('INSERT INTO documents VALUES (?,?,?,?)', (doc['id'], number, actor['id'], '{}'))
    if incoming:
        doc.update(section='inbox', kind=group['kind'])
        return save_incoming(db, doc, actor, body, uploads)
    check(body.get('section') == 'projects' and not uploads)
    doc.update(section='projects', kind='Проекты', sender=actor['full_name'], status='Черновик')
    edit_project(db, doc, body)
    return write(db, doc, actor, 'create')


def mark_read(db, actor, body):
    check(body.get('unread') is False)
    result = []
    who = actor['id']
    for key in array(body.get('document_ids')):
        doc = load(db, key)
        view = visible(db, doc, who)
        check(view, 'Документ недоступен', 404)
        check(body.get('version_number', view['current_version_number']) == doc['current_version_number'],
              'Версия изменилась. Откройте карточку заново.', 409)
        action = None
        if 'incoming' in doc:
            item = receipt(doc, who)
            allowed(item)
            if 'readAt' not in item:
                item['readAt'] = now()
                if all('readAt' in r for r in doc['incoming']['deliveries']):
                    doc['status'] = 'Ознакомление завершено'
                action = 'acknowledge'
        else:
            step = step_for(doc, who)
            if step and doc['workflow']['status'] == 'active' and 'first_viewed_at' not in step:
                step['first_viewed_at'] = now()
                action = 'view'
        if action:
            # Personal receipts are merged in a write transaction, without invalidating concurrent votes.
            db.execute('UPDATE documents SET data=? WHERE id=?', (dump(doc), doc['id']))
            audit(db, actor, action, doc)
        result.append(visible(db, doc, who))
    return dict(documents=result)


def retrieve(db, view, tail):
    key, number = view['id'], view['current_version_number']
    if not tail:
        return view
    if tail == ['workflow']:
        return dict(workflow=view['workflow'])
    if tail == ['history'] and 'incoming' not in view:
        rows = db.execute('''SELECT created_at,actor_id,action FROM audit WHERE doc=? AND version<=?
                             ORDER BY seq DESC''', (key, number))
        return dict(history=list(map(dict, rows)))
    if tail == ['versions']:
        rows = db.execute('SELECT version,data FROM versions WHERE doc=? AND version<?', (key, number))
        return dict(versions=[dict(version_number=v, document_id=key, snapshot=json.loads(data)) for v, data in rows])
    if len(tail) in (2,3) and tail[0] == 'attachments' and tail[2:] in ([], ['preview']):
        def snapshots():
            yield view
            for row in db.execute('SELECT data FROM versions WHERE doc=? AND version<? ORDER BY version DESC', (key, number)):
                yield json.loads(row[0])

        item = next((f for snap in snapshots() for f in snap['attachments'] if f['id']==tail[1]), None)
        if item:
            file = db.execute('SELECT content FROM files WHERE doc=? AND id=?', (key, tail[1])).fetchone()
            if file:
                return (item['filename'], file[0]) if len(tail)==3 else file[0]
    raise Problem(404, 'Запись недоступна')


def documents(db, actor, method, path, body, query, uploads):
    who = actor['id']
    if path == ['incoming', 'number'] and method == 'POST':
        return reserve(db, actor, body)
    if path[:2] == ['incoming', 'number'] and len(path) == 3 and method == 'DELETE':
        db.execute('DELETE FROM reservations WHERE id=? AND owner=?', (path[2], who))
        return {}
    if path == ['documents'] and method == 'GET':
        return listing(db, who, query)
    if path in (['documents'], ['incoming']) and method == 'POST':
        return create(db, actor, body, path == ['incoming'], uploads)
    if path == ['documents', 'read'] and method == 'POST':
        return mark_read(db, actor, body)
    check(path[0] == 'documents' and len(path) >= 2, 'Метод недоступен', 404)
    doc = load(db, path[1])
    tail = path[2:]
    view = visible(db, doc, who)
    check(view, 'Документ недоступен', 404)
    if method == 'GET':
        return retrieve(db, view, tail)
    revision = int(query['revision']) if 'revision' in query else body.get('revision')
    check(type(revision) is int, 'Не указана ревизия документа', 409)
    check(revision == doc['revision'] and revision == view['revision'],
          'Карточка изменилась. Откройте её заново.', 409)
    if method == 'POST' and len(tail) == 3 and tail[0] == 'workflow' and tail[2] == 'decision':
        decide(doc, actor, tail[1], body)
        return write(db, doc, actor, 'decision')
    allowed(who == doc['initiator_id'] and actor['role'] in ('admin', 'clerk'))
    if 'incoming' in doc:
        card = doc['incoming']
        check(not card.get('recall'), 'Документ уже отозван', 409)
        if tail == ['recall'] and method == 'POST':
            check(card['deliveries'], 'Документ ещё не отправлен', 409)
            card['recall'] = dict(at=now(), actor=who, reason=field(body, 'reason', 500, True))
            doc['status'] = 'Отозван'
            # Retain receipts for the audit trail and WebSocket invalidation.
            return write(db, doc, actor, 'recall')
        if tail == ['incoming'] and method == 'POST':
            return save_incoming(db, doc, actor, body, uploads)
        check(tail == ['distribute'] and method == 'POST' and doc['incoming']['deliveries'])
        registration(db, actor, doc['group'], True)
        distribute(db, doc, body.get('recipients'))
        return write(db, doc, actor, 'distribute')
    registration(db, actor, doc['group'], False)
    if tail == ['actions'] and method == 'POST':
        check(body.get('action') == 'new_version')
        revise(db, doc)
        return write(db, doc, actor, 'version')
    check(doc['status'] == 'Черновик', 'Отправленная версия закрыта для изменения', 409)
    if not tail and method == 'PATCH':
        merged = {**doc, **body}
        doc['date'] = day(merged, 'date', True)
        edit_project(db, doc, merged)
        return write(db, doc, actor, 'update')
    if tail == ['workflow'] and method == 'POST':
        submit(db, doc, body)
        return write(db, doc, actor, 'submit')
    if tail == ['attachments'] and method == 'POST':
        check(len(uploads) == 1)
        added = attach(db, doc, actor, uploads[0])
        write(db, doc, actor, None)
        return dict(attachment=added, revision=doc['revision'], id=doc['id'], initiator_id=actor['id'])
    if len(tail) == 2 and tail[0] == 'attachments' and method == 'DELETE':
        check(any(f['id'] == tail[1] for f in doc['attachments']), 'Файл не найден', 404)
        doc['attachments'] = [f for f in doc['attachments'] if f['id'] != tail[1]]
        db.execute('''DELETE FROM files WHERE id=? AND doc=? AND NOT EXISTS
                      (SELECT 1 FROM versions WHERE doc=? AND instr(data,?)>0)''', (tail[1], doc['id'], doc['id'], tail[1]))
        return write(db, doc, actor, 'update')
    raise Problem(404, 'Метод недоступен')
