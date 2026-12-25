"""Registration, immutable distribution and personal receipts."""
from storage import array, check, day, field, now
from workflow import people


def register(db, doc, body):
    data = body.get('incoming')
    card = {k: field(data, k, 20000) for k in (
        'copy', 'access', 'composition', 'delivery', 'postalNumber', 'content', 'rubrics',
        'links', 'note', 'covering', 'addressees')}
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
    added = people(db, recipients)
    check(added and existing.isdisjoint(added), 'Выберите новых получателей')
    check(len(existing)+len(added) <= 500)
    check(all(i in added or i in existing for t in card['instructions'] for i in t['executors']),
          'Добавьте исполнителей в поле «Кому»')
    stamp = now()
    card['deliveries'].extend(dict(userId=i, sentAt=stamp) for i in added)
    card['recipients'] = [r['userId'] for r in card['deliveries']]
    doc['status'] = 'На ознакомлении'
