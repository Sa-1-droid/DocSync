from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import transaction
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Document, ShareLink, ShareLinkAccess
from .sharelink import (
    LINK_ROLES,
    generate_share_token,
    get_access_context,
    hash_share_token,
)


def _notify_ws_access_check(doc_id: int) -> None:
    channel_layer = get_channel_layer()
    if channel_layer is None:
        return
    try:
        async_to_sync(channel_layer.group_send)(
            f'doc_{doc_id}',
            {'type': 'access_check'},
        )
    except Exception:
        pass


class ShareLinkViewSet(viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated]

    def _get_owned_doc(self, doc_id, user):
        doc = Document.objects.filter(id=doc_id).first()
        if not doc:
            return None, Response({'detail': 'Document not found.'}, status=status.HTTP_404_NOT_FOUND)
        if doc.owner_id != user.id:
            return None, Response(
                {'detail': 'Only the document owner can manage share links.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        return doc, None

    @action(detail=False, methods=['post'], url_path='documents/(?P<doc_id>[^/.]+)/generate')
    def generate(self, request, doc_id=None):
        role = request.data.get('role')
        if role not in LINK_ROLES:
            return Response(
                {'detail': 'Role must be collab, viewer, or editor.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        doc, err = self._get_owned_doc(doc_id, request.user)
        if err:
            return err

        with transaction.atomic():
            # Enforce at most one active link per document per role without touching other roles.
            ShareLink.objects.filter(document=doc, role=role, is_active=True).update(is_active=False)
            token = generate_share_token()
            sl = ShareLink.objects.create(
                document=doc,
                role=role,
                token_hash=hash_share_token(token),
                is_active=True,
            )

        _notify_ws_access_check(doc.id)

        path = f'/share/{token}'
        base_url = getattr(settings, 'FRONTEND_URL', 'http://localhost:5173').rstrip('/')
        return Response(
            {
                'role': role,
                'token': token,
                'path': path,
                'url': f'{base_url}{path}',
                'active': True,
                'created_at': sl.created_at,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=['post'], url_path='documents/(?P<doc_id>[^/.]+)/revoke')
    def revoke(self, request, doc_id=None):
        role = request.data.get('role')
        if role not in LINK_ROLES:
            return Response(
                {'detail': 'Role must be collab, viewer, or editor.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        doc, err = self._get_owned_doc(doc_id, request.user)
        if err:
            return err

        revoked_count = ShareLink.objects.filter(document=doc, role=role, is_active=True).update(is_active=False)
        _notify_ws_access_check(doc.id)
        return Response(
            {'role': role, 'active': False, 'revoked_count': revoked_count, 'detail': 'revoked'},
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['get'], url_path='documents/(?P<doc_id>[^/.]+)/status')
    def status(self, request, doc_id=None):
        doc, err = self._get_owned_doc(doc_id, request.user)
        if err:
            return err

        out = {}
        for role in LINK_ROLES:
            link = ShareLink.objects.filter(document=doc, role=role, is_active=True).order_by('-created_at').first()
            out[role] = {
                'active': bool(link),
                'created_at': link.created_at if link else None,
            }
        return Response(out)

    @action(detail=False, methods=['post'], url_path='resolve')
    def resolve(self, request):
        raw_token = (request.data.get('token') or '').strip()
        if not raw_token:
            return Response({'detail': 'Share token is required.'}, status=status.HTTP_400_BAD_REQUEST)

        token_hash = hash_share_token(raw_token)
        link = ShareLink.objects.select_related('document').filter(token_hash=token_hash, is_active=True).first()
        if not link:
            return Response(
                {'detail': 'This share link is invalid or has been revoked.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        doc = link.document
        if request.user.id != doc.owner_id:
            ShareLinkAccess.objects.get_or_create(share_link=link, user=request.user)

        ctx = get_access_context(doc, request.user)
        return Response(
            {
                'document_id': doc.id,
                'title': doc.title,
                'role': ctx['role'],
                'link_role': link.role,
                'collab_mode': ctx['collab_mode'],
            },
            status=status.HTTP_200_OK,
        )
