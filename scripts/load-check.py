"""Exercise a throwaway local server with synthetic documents only."""
import json
import secrets
import sys
import tempfile
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import median

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'backend'))
from server import Handler, ThreadingHTTPServer, Subscribers
from storage import connect, initialize, directory, login
from documents import documents


def benchmark(folder, workers=12, count=500):
    password = secrets.token_urlsafe(24)
    db = connect(folder/'test.db')
    initialize(db, lambda: password)
    admin = db.execute('SELECT * FROM users').fetchone()
    sessions = []
    with db:
        for i in range(workers):
            profile = dict(username=f'user{i}', full_name=f'User {i}', password=password)
            user = directory(db, admin, '', 'POST', ['admin','users'], profile, {})
            sessions.append((user['id'], login(db, profile, 'local')['access_token'], []))
        for i in range(count):
            who, _, ids = sessions[i % workers]
            data = dict(group='Входящие документы', date='2026-01-01', subject=f'Test {i}', send=True,
                        incoming=dict(correspondents=[], instructions=[], recipients=[who]))
            ids.append(documents(db,admin,'POST',['incoming'],data,{},[])['id'])
    db.close()
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        server.database = folder/'test.db'
        server.subscribers = Subscribers()
        threading.Thread(target=server.serve_forever,daemon=True).start()
        barrier = threading.Barrier(workers)

        def run(session):
            who, token, ids = session
            barrier.wait(timeout=10)
            timings = []
            for key in ids[:10]:
                for url, body in [('documents?limit=100',None), ('documents/'+key,None),
                                  ('documents/read',dict(document_ids=[key],unread=False))]:
                    request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/api/v1/'+url,
                        data=json.dumps(body).encode() if body else None,
                        headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'})
                    start = time.perf_counter()
                    with urllib.request.urlopen(request,timeout=15) as response:
                        row = json.load(response)
                    timings.append((time.perf_counter()-start)*1000)
                    if body:
                        assert not row['documents'][0]['unread']
                    elif 'items' in row:
                        assert {item['id'] for item in row['items']} == set(ids)
                    else:
                        assert row['id']==key and row['incoming']['recipients']==[who]
            return timings
        try:
            with ThreadPoolExecutor(workers) as pool:
                start = time.perf_counter()
                times = sorted(t for batch in pool.map(run,sessions) for t in batch)
                print(f'{workers} clients, {count} documents, {len(times)} requests, '
                      f'{len(times)/(time.perf_counter()-start):.1f} req/s, '
                      f'median {median(times):.1f} ms, p95 {times[int(len(times)*.95)]:.1f} ms')
        finally:
            server.shutdown()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        benchmark(Path(folder))
