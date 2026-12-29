import json

from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from rest_framework_simplejwt.tokens import AccessToken

from apps.collaboration.awareness import (
    MSG_AWARENESS,
    read_var_bytes,
    read_var_string,
    read_var_uint,
    write_var_bytes,
    write_var_string,
    write_var_uint,
)
from apps.documents.models import Document, DocumentPermission, ShareLink, ShareLinkAccess
from apps.documents.sharelink import generate_share_token, hash_share_token
from config.asgi import application

User = get_user_model()


def encode_awareness_msg(client_id: int, clock: int, state: dict | None) -> bytes:
    payload = (
        write_var_uint(1)
        + write_var_uint(client_id)
        + write_var_uint(clock)
        + write_var_string(json.dumps(state))
    )
    return write_var_uint(MSG_AWARENESS) + write_var_bytes(payload)


def decode_awareness_msg(frame: bytes) -> list[tuple[int, int, dict | None]]:
    msg_type, pos = read_var_uint(frame, 0)
    assert msg_type == MSG_AWARENESS
    payload, _ = read_var_bytes(frame, pos)
    count, upos = read_var_uint(payload, 0)
    items = []
    for _ in range(count):
        cid, upos = read_var_uint(payload, upos)
        clock, upos = read_var_uint(payload, upos)
        state_str, upos = read_var_string(payload, upos)
        items.append((cid, clock, json.loads(state_str)))
    return items


class CollaborationWebSocketTests(TransactionTestCase):
    def setUp(self):
        self.owner = User.objects.create_user(username='ws_owner', email='ws_owner@test.com', password='StrongPassword!1')
        self.collab = User.objects.create_user(username='ws_collab', email='ws_collab@test.com', password='StrongPassword!2')
        self.viewer = User.objects.create_user(username='ws_viewer', email='ws_viewer@test.com', password='StrongPassword!3')
        self.stranger = User.objects.create_user(username='ws_stranger', email='ws_stranger@test.com', password='StrongPassword!4')

        self.doc = Document.objects.create(title='WS Doc', content='', owner=self.owner)
        DocumentPermission.objects.create(document=self.doc, user=self.owner, role='owner')

        self.collab_link = ShareLink.objects.create(
            document=self.doc, role='collab', token_hash=hash_share_token(generate_share_token()), is_active=True
        )
        self.viewer_link = ShareLink.objects.create(
            document=self.doc, role='viewer', token_hash=hash_share_token(generate_share_token()), is_active=True
        )
        ShareLinkAccess.objects.create(share_link=self.collab_link, user=self.collab)
        ShareLinkAccess.objects.create(share_link=self.viewer_link, user=self.viewer)

    def _token(self, user):
        return str(AccessToken.for_user(user))

    def test_ws_collab_sync_awareness_spoof_protection_disconnect_and_revocation(self):
        async def run():
            # Unauth & stranger rejected cleanly
            unauth = WebsocketCommunicator(application, f'/ws/documents/{self.doc.id}/')
            connected, code = await unauth.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4401)

            stranger = WebsocketCommunicator(application, f'/ws/documents/{self.doc.id}/?token={self._token(self.stranger)}')
            connected, code = await stranger.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4403)

            c_owner = WebsocketCommunicator(application, f'/ws/documents/{self.doc.id}/?token={self._token(self.owner)}')
            c_collab = WebsocketCommunicator(application, f'/ws/documents/{self.doc.id}/?token={self._token(self.collab)}')
            c_viewer = WebsocketCommunicator(application, f'/ws/documents/{self.doc.id}/?token={self._token(self.viewer)}')
            self.assertTrue((await c_owner.connect())[0])
            self.assertTrue((await c_collab.connect())[0])
            self.assertTrue((await c_viewer.connect())[0])

            # Sync update from collab relays to owner and viewer
            update_frame = bytes([0, 2, 1, 2, 3])
            await c_collab.send_to(bytes_data=update_frame)
            self.assertEqual(await c_owner.receive_from(timeout=2), update_frame)
            self.assertEqual(await c_viewer.receive_from(timeout=2), update_frame)

            # Spoofed awareness from collab is rewritten with authenticated identity & hidden from viewer
            spoofed = encode_awareness_msg(
                client_id=4242,
                clock=1,
                state={
                    'user': {'id': 99999, 'name': 'FAKE_OWNER', 'color': '#000000'},
                    'cursor': {'anchor': 1, 'head': 1},
                    'role': 'owner',
                },
            )
            await c_collab.send_to(bytes_data=spoofed)
            received = await c_owner.receive_from(timeout=2)
            decoded = decode_awareness_msg(received)
            self.assertEqual(len(decoded), 1)
            cid, _clock, state = decoded[0]
            self.assertEqual(cid, 4242)
            self.assertEqual(state['user']['id'], self.collab.id)
            self.assertEqual(state['user']['name'], 'ws_collab')
            self.assertNotIn('role', state)
            self.assertEqual(state['cursor'], {'anchor': 1, 'head': 1})
            # Viewer must NOT receive presence awareness
            self.assertTrue(await c_viewer.receive_nothing(timeout=0.2))

            # Viewer cannot send updates, syncStep2, awareness, or text
            await c_viewer.send_to(bytes_data=bytes([0, 2, 9, 9]))
            await c_viewer.send_to(bytes_data=bytes([0, 1, 8, 8]))
            await c_viewer.send_to(bytes_data=encode_awareness_msg(777, 1, {'user': {'name': 'viewer'}}))
            await c_viewer.send_to(text_data='{"evil": true}')
            self.assertTrue(await c_owner.receive_nothing(timeout=0.2))
            self.assertTrue(await c_collab.receive_nothing(timeout=0.2))

            # Viewer CAN send syncStep1
            step1 = bytes([0, 0, 5])
            await c_viewer.send_to(bytes_data=step1)
            self.assertEqual(await c_owner.receive_from(timeout=2), step1)
            self.assertEqual(await c_collab.receive_from(timeout=2), step1)

            # Disconnecting collab automatically broadcasts null awareness removal to owner
            await c_collab.disconnect()
            removal = await c_owner.receive_from(timeout=2)
            rem_decoded = decode_awareness_msg(removal)
            self.assertEqual(rem_decoded[0][0], 4242)
            self.assertIsNone(rem_decoded[0][2])

            # Revoke viewer link -> viewer socket closes with 4403 on next message
            await sync_to_async(lambda: ShareLink.objects.filter(id=self.viewer_link.id).update(is_active=False))()
            await c_viewer.send_to(bytes_data=bytes([0, 0, 1]))
            output = await c_viewer.receive_output(timeout=2)
            self.assertEqual(output['type'], 'websocket.close')
            self.assertEqual(output['code'], 4403)

            await c_owner.disconnect()

        async_to_sync(run)()
