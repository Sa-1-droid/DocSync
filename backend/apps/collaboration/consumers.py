import json
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import AccessToken

from apps.documents.models import Document
from apps.documents.sharelink import get_access_context, stable_cursor_color

from .awareness import (
    MSG_AWARENESS,
    build_removal_awareness_frame,
    sanitize_awareness_frame,
)

User = get_user_model()

# y-websocket top-level message types (lib0 varUint)
MSG_SYNC = 0
SYNC_STEP1 = 0
SYNC_STEP2 = 1
SYNC_UPDATE = 2
MSG_QUERY_AWARENESS = 3

CLOSE_UNAUTHORIZED = 4401
CLOSE_FORBIDDEN = 4403


@database_sync_to_async
def get_user_from_token(token_str: str):
    try:
        access = AccessToken(token_str)
        user_id = access['user_id']
        return User.objects.get(id=user_id)
    except (InvalidToken, TokenError, User.DoesNotExist, KeyError):
        return AnonymousUser()


@database_sync_to_async
def get_user_doc_access(user, doc_id):
    if not user or not user.is_authenticated:
        return {'role': None, 'collab_mode': False, 'collab_link_active': False}
    try:
        doc = Document.objects.get(id=doc_id)
    except (Document.DoesNotExist, ValueError, TypeError):
        return {'role': None, 'collab_mode': False, 'collab_link_active': False}
    return get_access_context(doc, user)


class DocumentConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.group = None
        self.user = AnonymousUser()
        self.doc_id = self.scope['url_route']['kwargs']['doc_id']
        self.owned_clocks: dict[int, int] = {}
        self.auth_user_payload: dict | None = None
        self.collab_mode = False
        self.role = None

        qs = parse_qs(self.scope.get('query_string', b'').decode('utf-8', errors='ignore'))
        token = (qs.get('token') or [None])[0]
        if not token:
            await self.close(code=CLOSE_UNAUTHORIZED)
            return

        self.user = await get_user_from_token(token)
        if not self.user or not self.user.is_authenticated:
            await self.close(code=CLOSE_UNAUTHORIZED)
            return

        ctx = await get_user_doc_access(self.user, self.doc_id)
        if ctx['role'] is None:
            await self.close(code=CLOSE_FORBIDDEN)
            return

        self.role = ctx['role']
        self.collab_mode = ctx['collab_mode']
        self.auth_user_payload = {
            'id': self.user.id,
            'name': self.user.username or self.user.email.split('@')[0],
            'color': stable_cursor_color(self.user.id),
        }

        self.group = f'doc_{self.doc_id}'
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        if self.group:
            if self.owned_clocks:
                removal = build_removal_awareness_frame(self.owned_clocks)
                self.owned_clocks.clear()
                if removal:
                    await self.channel_layer.group_send(
                        self.group,
                        {
                            'type': 'broadcast_awareness',
                            'data': removal,
                            'sender': self.channel_name,
                        },
                    )
            await self.channel_layer.group_discard(self.group, self.channel_name)
            self.group = None

    async def _refresh_access(self) -> dict | None:
        ctx = await get_user_doc_access(self.user, self.doc_id)
        if ctx['role'] is None:
            await self.close(code=CLOSE_FORBIDDEN)
            return None
        prev_collab = self.collab_mode
        self.role = ctx['role']
        self.collab_mode = ctx['collab_mode']
        # If collab link was revoked and user dropped out of collab mode, remove their cursor immediately.
        if prev_collab and not self.collab_mode and self.owned_clocks and self.group:
            removal = build_removal_awareness_frame(self.owned_clocks)
            self.owned_clocks.clear()
            if removal:
                await self.channel_layer.group_send(
                    self.group,
                    {
                        'type': 'broadcast_awareness',
                        'data': removal,
                        'sender': self.channel_name,
                    },
                )
        return ctx

    async def access_check(self, event):
        await self._refresh_access()

    async def receive(self, text_data=None, bytes_data=None):
        ctx = await self._refresh_access()
        if ctx is None:
            return
        role = ctx['role']
        collab_mode = ctx['collab_mode']

        if bytes_data is not None:
            if len(bytes_data) == 0:
                return
            msg_type = bytes_data[0]

            if msg_type == MSG_SYNC:
                if role == 'viewer':
                    # Viewers may request state (syncStep1), never send syncStep2 or updates.
                    if len(bytes_data) < 2 or bytes_data[1] != SYNC_STEP1:
                        return
                await self.channel_layer.group_send(
                    self.group,
                    {
                        'type': 'broadcast_bytes',
                        'data': bytes_data,
                        'sender': self.channel_name,
                    },
                )
                return

            if msg_type == MSG_AWARENESS:
                # Only authenticated users in collaborative mode (owner/collab) may send presence.
                if not collab_mode or role not in ('owner', 'collab'):
                    return
                sanitized = sanitize_awareness_frame(
                    bytes_data,
                    self.auth_user_payload,
                    self.owned_clocks,
                )
                if sanitized:
                    await self.channel_layer.group_send(
                        self.group,
                        {
                            'type': 'broadcast_awareness',
                            'data': sanitized,
                            'sender': self.channel_name,
                        },
                    )
                return

            if msg_type == MSG_QUERY_AWARENESS:
                if not collab_mode or role not in ('owner', 'collab'):
                    return
                await self.channel_layer.group_send(
                    self.group,
                    {
                        'type': 'broadcast_awareness',
                        'data': bytes_data,
                        'sender': self.channel_name,
                    },
                )
                return

            # Unknown/unsupported message types are dropped.
            return

        if text_data:
            if role == 'viewer':
                return
            try:
                data = json.loads(text_data)
            except (json.JSONDecodeError, TypeError):
                return
            await self.channel_layer.group_send(
                self.group,
                {
                    'type': 'broadcast_text',
                    'data': data,
                    'sender': self.channel_name,
                },
            )

    async def broadcast_text(self, event):
        if event['sender'] != self.channel_name:
            await self.send(text_data=json.dumps(event['data']))

    async def broadcast_bytes(self, event):
        if event['sender'] != self.channel_name:
            await self.send(bytes_data=event['data'])

    async def broadcast_awareness(self, event):
        if event['sender'] != self.channel_name and self.collab_mode and self.role in ('owner', 'collab'):
            await self.send(bytes_data=event['data'])
