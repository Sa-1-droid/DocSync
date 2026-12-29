import json
from urllib.parse import parse_qs
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from rest_framework_simplejwt.tokens import AccessToken
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from apps.documents.models import Document, DocumentPermission

User = get_user_model()

@database_sync_to_async
def get_user_from_token(token_str):
    try:
        access = AccessToken(token_str)
        user_id = access['user_id']
        return User.objects.get(id=user_id)
    except (InvalidToken, TokenError, User.DoesNotExist, KeyError):
        return AnonymousUser()

@database_sync_to_async
def can_access(user, doc_id):
    if not user or not user.is_authenticated:
        return False
    try:
        doc = Document.objects.get(id=doc_id)
    except Document.DoesNotExist:
        return False
    if doc.owner_id == user.id:
        return True
    return DocumentPermission.objects.filter(document=doc, user=user).exists()

class DocumentConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.doc_id = self.scope['url_route']['kwargs']['doc_id']
        qs = parse_qs(self.scope.get('query_string', b'').decode())
        token = (qs.get('token') or [None])[0]
        self.user = await get_user_from_token(token) if token else AnonymousUser()
        if not await can_access(self.user, self.doc_id):
            await self.close(code=4003)
            return
        self.group = f'doc_{self.doc_id}'
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        await self.channel_layer.group_discard(self.group, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if bytes_data is not None:
            await self.channel_layer.group_send(self.group, {
                'type': 'broadcast_bytes',
                'data': bytes_data,
                'sender': self.channel_name,
            })
            return
        if text_data:
            data = json.loads(text_data)
            await self.channel_layer.group_send(self.group, {
                'type': 'broadcast_text',
                'data': data,
                'sender': self.channel_name,
            })

    async def broadcast_text(self, event):
        if event['sender'] != self.channel_name:
            await self.send(text_data=json.dumps(event['data']))

    async def broadcast_bytes(self, event):
        if event['sender'] != self.channel_name:
            await self.send(bytes_data=event['data'])
"""