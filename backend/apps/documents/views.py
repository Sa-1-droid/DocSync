import base64
import binascii
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Document, DocumentPermission, DocumentVersion, Folder, StarredDocument
from .serializers import DocumentSerializer, FolderSerializer, PermissionSerializer, VersionSerializer
from .sharelink import accessible_documents_queryset, get_effective_role

AUTO_SNAPSHOT_INTERVAL = timedelta(seconds=30)
EDIT_ROLES = ('owner', 'collab', 'editor')
MAX_YJS_STATE_BYTES = 5 * 1024 * 1024  # 5 MB safety limit


def _decode_yjs_state(raw_b64):
    if raw_b64 is None or raw_b64 == '':
        return None
    if not isinstance(raw_b64, str):
        raise ValueError('Invalid yjs_state format.')
    try:
        decoded = base64.b64decode(raw_b64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError('Invalid base64 yjs_state.') from exc
    if len(decoded) > MAX_YJS_STATE_BYTES:
        raise ValueError('yjs_state exceeds maximum allowed size.')
    return decoded


class FolderViewSet(viewsets.ModelViewSet):
    serializer_class = FolderSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Folder.objects.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class DocumentViewSet(viewsets.ModelViewSet):
    serializer_class = DocumentSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = accessible_documents_queryset(user)
        search = self.request.query_params.get('search')
        if search:
            qs = qs.filter(title__icontains=search)
        folder = self.request.query_params.get('folder')
        if folder:
            qs = qs.filter(folder_id=folder)
        starred = self.request.query_params.get('starred')
        if starred == 'true':
            qs = qs.filter(stars__user=user)
        shared_only = self.request.query_params.get('shared')
        if shared_only == 'true':
            qs = qs.exclude(owner=user)
        return qs

    def perform_create(self, serializer):
        doc = serializer.save(owner=self.request.user)
        DocumentPermission.objects.create(document=doc, user=self.request.user, role='owner')

    def _has_role(self, doc, user, allowed):
        return get_effective_role(doc, user) in allowed

    def update(self, request, *args, **kwargs):
        doc = self.get_object()
        role = get_effective_role(doc, request.user)
        if role not in EDIT_ROLES:
            return Response({'detail': 'Forbidden: read-only access.'}, status=status.HTTP_403_FORBIDDEN)

        # Rename is strictly owner-only.
        if 'title' in request.data and request.data.get('title') != doc.title and doc.owner_id != request.user.id:
            return Response(
                {'detail': 'Only the document owner can rename this document.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        yjs_supplied = 'yjs_state' in request.data
        yjs_bytes = None
        if yjs_supplied:
            try:
                yjs_bytes = _decode_yjs_state(request.data.get('yjs_state'))
            except ValueError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        # Prevent stale plain-HTML saves from overwriting newer saves.
        base_revision = request.data.get('base_revision')
        if base_revision is not None and not yjs_supplied:
            try:
                if int(base_revision) < doc.revision:
                    return Response(
                        {'detail': 'Document has been updated elsewhere. Refresh to sync.', 'revision': doc.revision},
                        status=status.HTTP_409_CONFLICT,
                    )
            except (TypeError, ValueError):
                return Response({'detail': 'Invalid base_revision.'}, status=status.HTTP_400_BAD_REQUEST)

        # Non-owners cannot move documents between folders.
        if 'folder' in request.data and doc.owner_id != request.user.id:
            return Response(
                {'detail': 'Only the document owner can move this document.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            response = super().update(request, *args, **kwargs)
            doc.refresh_from_db()
            update_fields = ['revision']
            doc.revision = doc.revision + 1
            if yjs_supplied:
                doc.yjs_state = yjs_bytes
                update_fields.append('yjs_state')
            doc.save(update_fields=update_fields)
            response.data = DocumentSerializer(doc, context={'request': request}).data
        return response

    def destroy(self, request, *args, **kwargs):
        doc = self.get_object()
        if doc.owner_id != request.user.id:
            return Response(
                {'detail': 'Only the document owner can delete this document.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        doc = self.get_object()
        if not self._has_role(doc, request.user, EDIT_ROLES):
            return Response({'detail': 'Forbidden: read-only access.'}, status=status.HTTP_403_FORBIDDEN)
        new_doc = Document.objects.create(
            title=f'{doc.title} (copy)',
            content=doc.content,
            yjs_state=doc.yjs_state,
            owner=request.user,
            folder=doc.folder if doc.folder and doc.folder.owner_id == request.user.id else None,
        )
        DocumentPermission.objects.create(document=new_doc, user=request.user, role='owner')
        return Response(DocumentSerializer(new_doc, context={'request': request}).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def star(self, request, pk=None):
        doc = self.get_object()
        StarredDocument.objects.get_or_create(user=request.user, document=doc)
        return Response({'starred': True})

    @action(detail=True, methods=['post'])
    def unstar(self, request, pk=None):
        doc = self.get_object()
        StarredDocument.objects.filter(user=request.user, document=doc).delete()
        return Response({'starred': False})

    @action(detail=True, methods=['get', 'post'])
    def permissions(self, request, pk=None):
        doc = self.get_object()
        if doc.owner_id != request.user.id:
            return Response(
                {'detail': 'Only the document owner can manage permissions.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        if request.method == 'GET':
            perms = DocumentPermission.objects.filter(document=doc).select_related('user')
            return Response(PermissionSerializer(perms, many=True).data)
        ser = PermissionSerializer(data=request.data, context={'document': doc})
        ser.is_valid(raise_exception=True)
        perm = ser.save()
        return Response(PermissionSerializer(perm).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path='permissions/(?P<perm_id>[^/.]+)')
    def permission_detail(self, request, pk=None, perm_id=None):
        doc = self.get_object()
        if doc.owner_id != request.user.id:
            return Response(
                {'detail': 'Only the document owner can manage permissions.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        perm = DocumentPermission.objects.filter(id=perm_id, document=doc).first()
        if not perm:
            return Response({'detail': 'Permission not found.'}, status=status.HTTP_404_NOT_FOUND)
        if perm.user_id == doc.owner_id:
            return Response(
                {'detail': 'Cannot modify or remove the document owner.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if request.method == 'DELETE':
            perm.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        new_role = request.data.get('role')
        if new_role not in ('viewer', 'editor'):
            return Response({'detail': 'Role must be viewer or editor.'}, status=status.HTTP_400_BAD_REQUEST)
        perm.role = new_role
        perm.save()
        return Response(PermissionSerializer(perm).data)

    @action(detail=True, methods=['get', 'post'])
    def versions(self, request, pk=None):
        doc = self.get_object()
        if request.method == 'GET':
            vs = DocumentVersion.objects.filter(document=doc).select_related('created_by')
            return Response(VersionSerializer(vs, many=True).data)
        role = get_effective_role(doc, request.user)
        if role not in EDIT_ROLES:
            return Response({'detail': 'Forbidden: read-only access.'}, status=status.HTTP_403_FORBIDDEN)

        is_auto = bool(request.data.get('is_auto', False))
        label = str(request.data.get('label', '') or '')[:120]
        content = request.data.get('content', doc.content)
        title = request.data.get('title', doc.title)
        if content is None:
            content = doc.content
        # Only owner can persist a title change through a snapshot.
        if not title or doc.owner_id != request.user.id:
            title = doc.title

        fields_to_update = []
        if content != doc.content:
            doc.content = content
            fields_to_update.append('content')
        if title != doc.title:
            doc.title = title
            fields_to_update.append('title')
        if 'yjs_state' in request.data:
            try:
                doc.yjs_state = _decode_yjs_state(request.data.get('yjs_state'))
                fields_to_update.append('yjs_state')
            except ValueError:
                pass
        if fields_to_update:
            doc.revision = doc.revision + 1
            fields_to_update.extend(['revision', 'updated_at'])
            doc.save(update_fields=fields_to_update)

        if is_auto:
            latest = DocumentVersion.objects.filter(document=doc).first()
            if latest:
                same_content = latest.content == doc.content and latest.title == doc.title
                too_recent = latest.is_auto and (timezone.now() - latest.created_at) < AUTO_SNAPSHOT_INTERVAL
                if same_content or too_recent:
                    return Response(VersionSerializer(latest).data, status=status.HTTP_200_OK)

        version = DocumentVersion.objects.create(
            document=doc,
            content=doc.content,
            title=doc.title,
            is_auto=is_auto,
            label=label or ('Auto snapshot' if is_auto else 'Manual snapshot'),
            created_by=request.user,
        )
        return Response(VersionSerializer(version).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='versions/(?P<ver_id>[^/.]+)/restore')
    def restore_version(self, request, pk=None, ver_id=None):
        doc = self.get_object()
        if doc.owner_id != request.user.id:
            return Response(
                {'detail': 'Only the document owner can restore versions.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        target = DocumentVersion.objects.filter(id=ver_id, document=doc).first()
        if not target:
            return Response({'detail': 'Version not found.'}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            if doc.content != target.content or doc.title != target.title:
                DocumentVersion.objects.create(
                    document=doc,
                    content=doc.content,
                    title=doc.title,
                    is_auto=False,
                    label='Before restore',
                    created_by=request.user,
                )
            doc.content = target.content
            doc.title = target.title
            # Clear yjs_state so clients cleanly hydrate from restored HTML and propagate it.
            doc.yjs_state = None
            doc.revision = doc.revision + 1
            doc.save(update_fields=['content', 'title', 'yjs_state', 'revision', 'updated_at'])

        return Response(DocumentSerializer(doc, context={'request': request}).data)
