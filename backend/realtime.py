"""Authenticated, per-user invalidations for the single-process HTTP server."""
from contextlib import closing
from select import select
from socket import socketpair
from threading import Lock
from time import monotonic

from websockets.frames import OP_PING, OP_PONG, OP_TEXT
from websockets.protocol import OPEN
from websockets.server import ServerProtocol

from storage import Problem, authenticated, connect, digest


class Subscribers:
    def __init__(self):
        self.lock = Lock()
        self.listeners = {}
        self.pending = {}

    def _notify(self, wake, event):
        # One wake-up per pending batch. Coalesce distinct changes into a full sync.
        if wake in self.pending:
            if self.pending[wake] != event:
                self.pending[wake] = b'changed'
            return
        try:
            wake.send(b'1')
            self.pending[wake] = event
        except OSError:
            pass  # The connection is closing.

    def recheck(self, user_id=None, token=None):
        with self.lock:
            for wake, (user, session) in self.listeners.items():
                if user == user_id or (token and session[0] == digest(token)):
                    self._notify(wake, b'changed')

    def publish(self, result, token, tab, directory=False, version_change=False):
        docs, users = recipients(result, version_change)
        source = (digest(token), tab)
        with self.lock:
            for wake, (user, session) in self.listeners.items():
                if (directory or user in users) and session != source:
                    targeted = not directory and len(docs) == 1 and session[1].startswith('v2-')
                    self._notify(wake, b'doc:' + docs[0]['id'].encode() if targeted else b'changed')

    def serve(self, handler):
        handler.close_connection = True
        sock = handler.connection
        host = handler.headers.get('Host', '')
        protocol = ServerProtocol(origins=['http://' + host, 'https://' + host], max_size=512)
        # Feed the request already consumed by BaseHTTPRequestHandler to the RFC 6455 parser.
        protocol.receive_data(handler.raw_requestline + b''.join(
            f'{key}: {value}\r\n'.encode('latin1') for key, value in handler.headers.raw_items()) + b'\r\n')
        events = protocol.events_received()
        if not events:
            return handler.send_error(400)
        protocol.send_response(protocol.accept(events[0]))

        def flush():
            for chunk in protocol.data_to_send():
                sock.sendall(chunk)

        sock.settimeout(5)
        flush()
        if protocol.state != OPEN:
            return
        signal, wake = socketpair()
        with signal, wake:
            wake.setblocking(False)
            try:
                token = None
                deadline = monotonic() + 8
                pong = True
                while protocol.state == OPEN:
                    ready, _, _ = select([sock, signal], [], [], max(0, deadline - monotonic()))
                    if sock in ready:
                        data = sock.recv(4096)
                        if not data:
                            return
                        protocol.receive_data(data)
                        for frame in protocol.events_received():
                            if protocol.state != OPEN:
                                break
                            if frame.opcode == OP_PING:
                                continue  # The protocol already supplies the pong.
                            if frame.opcode == OP_PONG:
                                pong = True
                            elif frame.opcode == OP_TEXT and frame.fin and not token:
                                tab, _, token = frame.data.decode('ascii').partition(' ')
                                with closing(connect(handler.server.database)) as db:
                                    user = authenticated(db, token)['id']
                                with self.lock:
                                    self.listeners[wake] = (user, (digest(token), tab))
                                protocol.send_text(b'ready')
                                deadline = monotonic() + 25
                            else:
                                protocol.send_close(1008)
                                break
                    if protocol.state == OPEN and (signal in ready or monotonic() >= deadline):
                        if not token or (not pong and monotonic() >= deadline):
                            return
                        with closing(connect(handler.server.database)) as db:
                            authenticated(db, token)
                        if signal in ready:
                            with self.lock:
                                signal.recv(1)
                                event = self.pending.pop(wake)
                            protocol.send_text(event)
                        if monotonic() >= deadline:
                            protocol.send_ping(b'')
                            pong = False
                            deadline = monotonic() + 25
                    flush()
            except (Problem, UnicodeError):
                protocol.send_close(4401)
                flush()
            finally:
                with self.lock:
                    self.listeners.pop(wake, None)
                    self.pending.pop(wake, None)


def recipients(result, version_change):
    # Only a single, scoped change may carry an opaque ID. Never send a batch of IDs.
    docs = result.get('documents', [result])
    users = set()
    for doc in docs:
        if 'initiator_id' not in doc:
            continue
        users.add(doc['initiator_id'])
        users.update(d['userId'] for d in doc.get('incoming', {}).get('deliveries', []))
        if version_change or doc.get('status') != 'Черновик':
            users.update(s['user_id'] for s in (doc.get('workflow') or {}).get('steps', []))
    return docs, users
