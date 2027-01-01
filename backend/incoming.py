"""Registration, immutable distribution and personal receipts."""
import json

from storage import array, check, day, field, now
from workflow import people


def can_open(card, who):
    return card['initiator_id'] == who or (
        not card['incoming'].get('recall') and any(r['userId'] == who for r in card['incoming']['deliveries']))


def reference_target(db, key, who):
    row = db.execute('SELECT data FROM documents WHERE id=?', (key,)).fetchone()
    target = json.loads(row[0]) if row else {}
    return bool(target.get('incoming', {}).get('deliveries') and can_open(target, who))


def references(db, doc, data):
    result = []
    seen = set()
    for ref in array(data.get('references', []), 50):
        key = field(ref, 'id', 64, True)
        check(key != doc['id'] and key not in seen, 'Нельзя связать документ с собой или повторить связь')
        check(reference_target(db, key, doc['initiator_id']), 'Связанный документ недоступен')
        seen.add(key)
        result.append(dict(id=key))
    return result


def register(db, doc, body):
    data = body.get('incoming')
    card = {k: field(data, k, 20000) for k in (
        'copy', 'access', 'composition', 'delivery', 'postalNumber', 'content', 'rubrics',
        'links', 'note', 'covering', 'addressees')}
    card['access'] = card['access'] or 'Общий'
    check(card['access'] in ('Общий', 'ДСП', 'Ограниченный', 'Закрытый'), 'Неизвестный уровень доступа')
    for flag in ('electronicOriginal', 'urgent', 'personalAccess'):
        card[flag] = data.get(flag, False)
        check(isinstance(card[flag], bool), 'Некорректное значение отметки')
    card.update(documentType=field(data, 'documentType', 150),
                executor=field(data, 'executor', 500), references=references(db, doc, data))
    card.update(fact=day(data, 'fact'), correspondents=[], instructions=[], deliveries=[],
                recipients=list(people(db, data.get('recipients'))))
    for item in array(data.get('correspondents')):
        entry = {k: field(item, k, 2000) for k in ('name', 'outgoingNumber', 'signedBy', 'note')}
        card['correspondents'].append(dict(entry, date=day(item, 'date')))
    for item in array(data.get('instructions')):
        dates = {k: day(item, k) for k in ('date', 'plan', 'fact')}
        card['instructions'].append(dict(dates, author=field(item, 'author', 500),
                                         text=field(item, 'text', 20000),
                                         executors=list(people(db, item.get('executors')))))
    doc.update(incoming=card, subject=field(body, 'subject', 500, True), due=day(body, 'due'),
               sender=', '.join(c['name'] for c in card['correspondents'] if c['name']),
               resolution='\n'.join(t['text'] for t in card['instructions'] if t['text']),
               status='Зарегистрирован')
    check(isinstance(body.get('send'), bool))
    if body['send']:
        distribute(db, doc, card['recipients'])


def distribute(db, doc, recipients):
    card = doc['incoming']
    existing = {r['userId'] for r in card['deliveries']}
    check(not existing or card.get('access') != 'Закрытый', 'Список получателей закрыт', 403)
    added = people(db, recipients)
    check(added and existing.isdisjoint(added), 'Выберите новых получателей')
    check(len(existing)+len(added) <= 500)
    check(all(i in added or i in existing for t in card['instructions'] for i in t['executors']),
          'Добавьте исполнителей в поле «Кому»')
    stamp = now()
    card['deliveries'].extend(dict(userId=i, sentAt=stamp) for i in added)
    card['recipients'] = [r['userId'] for r in card['deliveries']]
    doc['status'] = 'На ознакомлении'
