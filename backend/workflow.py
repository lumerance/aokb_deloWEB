"""Approval rounds. The server owns every identity, timestamp and carried decision."""
from datetime import datetime, timezone

from storage import allowed, array, check, day, dump, field, now, uid


def people(db, ids, limit=500):
    ids = array(ids, limit)
    check(all(isinstance(i, str) for i in ids) and len(ids) == len(set(ids)),
          'Сотрудники не должны повторяться')
    result = {}
    for key in ids:
        person = db.execute('SELECT full_name,position FROM users WHERE id=? AND active=1', (key,)).fetchone()
        check(person, 'Сотрудник недоступен. Проверьте список.')
        result[key] = dict(person)
    return result


def edit_project(db, doc, body):
    doc['subject'] = field(body, 'subject', 2000, True)
    doc['due'] = day_value = day(body, "due", True)
    doc['description'] = field(body, 'description', 20000)
    doc['note'] = field(body, 'note', 20000)
    doc['deadline'] = field(body, 'deadline', 30)
    if doc['deadline']:
        check(datetime.fromisoformat(doc['deadline']).date().isoformat() == day_value)
    if not doc['workflow']:
        doc['draft_reviewers'] = list(people(db, body.get('draft_reviewers', []), 30))


def submit(db, doc, body):
    check(body.get('mode') == 'parallel')
    reviewers = array(body.get('reviewers'), 30)
    check(reviewers, 'Добавьте визирующих')
    persons = people(db, [field(r, 'user_id') for r in reviewers], 30)
    deadline = field(reviewers[0], 'due_at', 50, True)
    instant = datetime.fromisoformat(deadline)
    check(instant.tzinfo and instant > datetime.now(timezone.utc) and
          all(r.get('due_at') == deadline for r in reviewers), 'Укажите общий будущий срок')
    check(doc['due'] >= doc['date'], 'Срок раньше даты проекта')
    draft = doc['workflow']
    if draft:
        required = {step['user_id'] for step in draft['steps'] if not step.get('source_version_number')}
        check(required == set(persons), 'Состав повторного согласования изменился')
    steps = draft['steps'] if draft else [dict(user_id=i) for i in persons]
    for step in steps:
        key = step['user_id']
        if key in persons:
            step.update(persons[key], id=uid())
        step['due_at'] = deadline
    doc.pop('draft_reviewers', None)
    doc['workflow'] = dict(status='active', steps=steps)
    doc['status'] = 'На повторном согласовании' if draft else 'На согласовании'


def decide(doc, actor, key, body):
    flow = doc['workflow']
    allowed(flow and flow['status'] == 'active')
    step = next((s for s in flow['steps'] if s['id'] == key), None)
    allowed(step and step['user_id'] == actor['id'] and not step.get('source_version_number'))
    decision = field(body, 'decision')
    check(decision in ('approve', 'reject', 'approve_with_comment'))
    comment = field(body, 'comment', 10000, decision != 'approve')
    if 'decision' in step:
        step.setdefault('history', []).append({k: step[k] for k in ('decision', 'comment', 'decided_at')})
    step.setdefault('first_viewed_at', now())
    step.update(decision=decision, comment=comment, decided_at=now())
    votes = [s.get('decision') for s in flow['steps']]
    if 'reject' in votes:
        doc['status'] = 'Требует доработки'
    elif all(votes):
        doc['status'] = 'Согласован'
    else:
        doc['status'] = 'На повторном согласовании' if doc['current_version_number'] > 1 else 'На согласовании'


def revise(db, doc):
    flow = doc['workflow']
    check(flow and flow['status'] == 'active' and any(s.get('decision') == 'reject' for s in flow['steps']),
          'Новая версия доступна только при отказе')
    number = doc['current_version_number']
    flow.update(status='closed', closed_at=now())
    db.execute('INSERT INTO versions VALUES(?,?,?)', (doc['id'], number, dump(doc)))
    steps = []
    for old in flow['steps']:
        step = {key: old[key] for key in ('user_id', 'full_name', 'position')}
        step.update(id=uid(), due_at='')
        if old.get('decision') in ('approve', 'approve_with_comment'):
            step.update({key: old[key] for key in ('decision', 'comment', 'decided_at')})
            step['source_version_number'] = old.get('source_version_number', number)
        steps.append(step)
    doc.update(status='Черновик', current_version_number=number+1, workflow=dict(status='draft', steps=steps))
