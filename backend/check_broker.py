"""Integration check with an isolated, temporary Redis Unix socket (Linux)."""
import asyncio
from contextlib import suppress
import os
from pathlib import Path
import tempfile

from api_service import Publisher
from socket_service import listeners, online, subscribe
from storage import digest


async def run(folder):
    socket = str(Path(folder)/'redis.sock')
    os.environ['DELO_REDIS_URL'] = 'unix://'+socket

    async def start():
        return await asyncio.create_subprocess_exec(
            'redis-server','--port','0','--unixsocket',socket,'--save','','--appendonly','no',
            cwd=folder, stdout=asyncio.subprocess.DEVNULL)

    process = await start()
    broker = Publisher()
    task = asyncio.create_task(subscribe())
    try:
        await asyncio.wait_for(online.wait(), 8)
        sender, recipient, outsider = [asyncio.Queue(1) for _ in range(3)]
        listeners[sender] = ('a',digest('token'),'v2-first')
        listeners[recipient] = ('b',digest('other'),'v2-other')
        listeners[outsider] = ('c',digest('third'),'v2-third')
        doc = dict(id='1'*32,initiator_id='a',incoming={'deliveries':[{'userId':'b'}]})
        await asyncio.to_thread(broker.publish, doc, 'token','v2-first')
        assert await asyncio.wait_for(recipient.get(),3)=='doc:'+doc['id']
        assert sender.empty() and outsider.empty()
        process.terminate()
        await process.wait()
        await asyncio.wait_for(recipient.get(),5)
        assert not online.is_set()
        await asyncio.to_thread(broker.publish, doc, 'token','v2-first')
        process = await start()
        await asyncio.wait_for(online.wait(),8)
        assert await asyncio.wait_for(recipient.get(),3)=='changed'
        await asyncio.to_thread(broker.publish, doc, 'token','v2-first')
        assert await asyncio.wait_for(recipient.get(),3)=='doc:'+doc['id']
        print('Delivery, isolation and Redis restart OK')
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        broker.client.close()
        if process.returncode is None:
            process.terminate()
            await process.wait()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        asyncio.run(run(folder))
