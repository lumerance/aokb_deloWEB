"""FastAPI transport for the shared transactional API."""
import asyncio
from contextlib import asynccontextmanager, closing
from email.message import Message
from io import BytesIO
import logging
import os
import sqlite3

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response, JSONResponse
from redis import Redis, RedisError
from redis.backoff import NoBackoff
from redis.retry import Retry

from realtime import recipients
from server import ApiCall, MB, bootstrap
from storage import Problem, connect, digest, dump, initialize


class Publisher:
    def __init__(self):
        self.client = Redis.from_url(os.environ['DELO_REDIS_URL'], socket_connect_timeout=1,
                                     socket_timeout=1, retry=Retry(NoBackoff(), 0))

    def send(self, event):
        try:
            self.client.publish('delo.events', dump(event))
        except RedisError:
            # A committed write must not appear to fail if the broker is offline.
            logging.warning('Redis unavailable, clients will reconcile on reconnect')

    def recheck(self, user_id=None, token=None):
        self.send({'recheck': user_id, 'session': digest(token) if token else None})

    def publish(self, result, token, tab, directory=False, version_change=False):
        docs, users = recipients(result, version_change)
        self.send({'users': list(users), 'directory': directory, 'source': [digest(token), tab],
                   'id': docs[0]['id'] if not directory and len(docs)==1 else None})


@asynccontextmanager
async def lifespan(app):
    with closing(connect(None)) as db:
        initialize(db, bootstrap)
    app.state.uploads = asyncio.Semaphore(3)
    app.state.events = Publisher()
    try:
        yield
    finally:
        app.state.events.client.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get('/health/ready')
def health():
    with closing(connect(None)) as db:
        db.execute('SELECT 1 FROM users LIMIT 1')
    return {'ready': True}


@app.api_route('/api/v1/{path:path}', methods=['GET','POST','PATCH','DELETE'])
async def api(path: str, request: Request):
    if request.headers.get('content-type','').split(';')[0] == 'multipart/form-data':
        if app.state.uploads.locked():
            return JSONResponse({'detail':'Сервер занят загрузкой файлов. Повторите позже.'}, status_code=503)
        async with app.state.uploads:
            return await handle(path, request)
    return await handle(path, request)


async def handle(path, request):
    headers = Message()
    for key, value in request.headers.raw:
        headers[key.decode('ascii')] = value.decode('latin1')
    try:
        limit = 32*MB if headers.get_content_type()=='multipart/form-data' else MB
        if path=='auth/login':
            limit = 4096
        raw = BytesIO()
        async for part in request.stream():
            if raw.tell()+len(part)>limit:
                raise Problem(413,'Превышен размер запроса')
            raw.write(part)
        if 'Content-Length' not in headers:
            headers['Content-Length'] = str(raw.tell())
            del headers['Transfer-Encoding']
        raw.seek(0)
        call = ApiCall(None, app.state.events, request.method, headers, raw, request.client.host)
        data = await run_in_threadpool(call.run, path.split('/'), dict(request.query_params))
        if isinstance(data, bytes):
            return Response(data, media_type='application/octet-stream',
                            headers={'Content-Disposition':'attachment','Cache-Control':'no-store'})
        return await run_in_threadpool(JSONResponse, data, headers={'Cache-Control':'no-store'})
    except Problem as e:
        status, message = e.status, str(e)
    except sqlite3.IntegrityError:
        status, message = 409, 'Такой номер, логин или тип уже существует'
    except (ValueError,TypeError,OverflowError,RecursionError):
        status, message = 422, 'Некорректный формат данных'
    return JSONResponse({'detail':message}, status_code=status, headers={'Cache-Control':'no-store'})
