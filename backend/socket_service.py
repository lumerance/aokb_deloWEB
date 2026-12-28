"""One Redis subscription per process. Connections have bounded, private queues."""
import asyncio
from contextlib import asynccontextmanager, suppress
import json
import os

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Response
import httpx
from redis.asyncio import Redis
from redis.exceptions import RedisError

from storage import digest

listeners = {}
online = asyncio.Event()


def fanout(event):
    recipients = set(event.get('users', []))
    for queue, (user, session, tab) in listeners.items():
        if 'recheck' in event:
            if event['recheck'] != user and event['session'] != session:
                continue
        elif not event.get('directory') and user not in recipients:
            continue
        if [session, tab] == event.get('source'):
            continue
        message = 'doc:'+event['id'] if event.get('id') and tab.startswith('v2-') else 'changed'
        if queue.full():
            queue.get_nowait()
            message = 'changed'
        queue.put_nowait(message)


async def subscribe():
    async with Redis.from_url(os.environ['DELO_REDIS_URL'], socket_connect_timeout=3,
                              health_check_interval=10, socket_timeout=25) as redis:
        while True:
            try:
                async with redis.pubsub() as channel:
                    await channel.subscribe('delo.events')
                    while True:
                        msg = await channel.get_message(timeout=10)
                        if not msg:
                            await channel.ping()
                        elif msg['type']=='subscribe':
                            online.set()
                            fanout({'directory':True})
                        elif msg['type']=='message':
                            fanout(json.loads(msg['data']))
            except (RedisError, OSError, ValueError):
                online.clear()
                fanout({'directory': True})
                await asyncio.sleep(1)


@asynccontextmanager
async def lifespan(app):
    async with httpx.AsyncClient(base_url=os.environ['DELO_API_URL'],trust_env=False) as client:
        app.state.client = client
        task = asyncio.create_task(subscribe())
        try:
            yield
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get('/health/ready')
async def health():
    return Response(status_code=200 if online.is_set() else 503)


async def identity(token):
    response = await app.state.client.get('/api/v1/auth/me', headers={'Authorization':'Bearer '+token})
    if response.status_code == 401:
        return None
    response.raise_for_status()
    return response.json()['id']


@app.websocket('/api/v1/events')
async def events(ws: WebSocket):
    host = ws.headers.get('host','')
    scheme = 'https' if ws.url.scheme=='wss' else 'http'
    if ws.headers.get('origin') != scheme+'://'+host or not online.is_set():
        return await ws.close()
    await ws.accept()
    queue = asyncio.Queue(maxsize=1)
    reader = None
    try:
        frame = await asyncio.wait_for(ws.receive(),timeout=8)
        tab, _, token = (frame.get('text') or '').partition(' ')
        if not tab or not token or len(tab)>128 or not token.isascii() or not token.isprintable():
            return await ws.close(1008)
        user = await identity(token)
        if not user:
            return await ws.close(4401)
        listeners[queue] = (user,digest(token),tab)
        await ws.send_text('ready')
        reader = asyncio.create_task(ws.receive())
        reconcile = asyncio.get_running_loop().time()+120
        while online.is_set():
            pending = asyncio.create_task(queue.get())
            try:
                done, _ = await asyncio.wait([reader,pending],timeout=25,return_when=asyncio.FIRST_COMPLETED)
                if reader in done:
                    if reader.result()['type'] != 'websocket.disconnect':
                        await ws.close(1008)
                    return
                message = pending.result() if pending in done else None
            finally:
                pending.cancel()
            if await identity(token) != user:
                return await ws.close(4401)
            now = asyncio.get_running_loop().time()
            if now >= reconcile:
                message = 'changed'
                reconcile = now+120
            if message:
                await ws.send_text(message)
        await ws.close(1013)
    except (WebSocketDisconnect, OSError):
        pass
    except (httpx.HTTPError, asyncio.TimeoutError):
        await ws.close(1013)
    finally:
        listeners.pop(queue,None)
        if reader:
            reader.cancel()
