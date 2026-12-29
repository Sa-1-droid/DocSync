from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from django.db.models import Q
from .models import Folder, Document, StarredDocument, DocumentPermission, DocumentVersion
from .serializers import FolderSerializer, DocumentSerializer, PermissionSerializer, VersionSerializer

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
        owned = Q(owner=user)
        shared = Q(permissions__user=user)
        qs = Document.objects.filter(owned | shared).distinct()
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

    def _check_role(self, doc, user, allowed):
        if doc.owner_id == user.id:
            return True
        perm = DocumentPermission.objects.filter(document=doc, user=user).first()
        return perm is not None and perm.role in allowed

    def update(self, request, *args, **kwargs):
        doc = self.get_object()
        if not self._check_role(doc, request.user, ['owner','editor']):
            return Response({'detail':'forbidden'}, status=403)
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        doc = self.get_object()
        if doc.owner_id != request.user.id:
            return Response({'detail':'forbidden'}, status=403)
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        doc = self.get_object()
        new_doc = Document.objects.create(
            title=f"{doc.title} (copy)", content=doc.content, owner=request.user, folder=doc.folder)
        DocumentPermission.objects.create(document=new_doc, user=request.user, role='owner')
        return Response(DocumentSerializer(new_doc, context={'request':request}).data)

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

    @action(detail=True, methods=['get','post'])
    def permissions(self, request, pk=None):
        doc = self.get_object()
        if request.method == 'GET':
            perms = DocumentPermission.objects.filter(document=doc)
            return Response(PermissionSerializer(perms, many=True).data)
        if doc.owner_id != request.user.id:
            return Response({'detail':'forbidden'}, status=403)
        ser = PermissionSerializer(data=request.data, context={'document':doc})
        ser.is_valid(raise_exception=True)
        perm = ser.save()
        return Response(PermissionSerializer(perm).data, status=201)

    @action(detail=True, methods=['patch','delete'], url_path='permissions/(?P<perm_id>[^/.]+)')
    def permission_detail(self, request, pk=None, perm_id=None):
        doc = self.get_object()
        if doc.owner_id != request.user.id:
            return Response({'detail':'forbidden'}, status=403)
        perm = DocumentPermission.objects.get(id=perm_id, document=doc)
        if request.method == 'DELETE':
            perm.delete()
            return Response(status=204)
        perm.role = request.data.get('role', perm.role)
        perm.save()
        return Response(PermissionSerializer(perm).data)

    @action(detail=True, methods=['get','post'])
    def versions(self, request, pk=None):
        doc = self.get_object()
        if request.method == 'GET':
            vs = DocumentVersion.objects.filter(document=doc)
            return Response(VersionSerializer(vs, many=True).data)
        if not self._check_role(doc, request.user, ['owner','editor']):
            return Response({'detail':'forbidden'}, status=403)
        v = DocumentVersion.objects.create(
            document=doc, content=doc.content, title=doc.title, created_by=request.user)
        return Response(VersionSerializer(v).data, status=201)

    @action(detail=True, methods=['post'], url_path='versions/(?P<ver_id>[^/.]+)/restore')
    def restore_version(self, request, pk=None, ver_id=None):
        doc = self.get_object()
        if not self._check_role(doc, request.user, ['owner','editor']):
            return Response({'detail':'forbidden'}, status=403)
        v = DocumentVersion.objects.get(id=ver_id, document=doc)
        doc.content = v.content
        doc.title = v.title
        doc.save()
        return Response(DocumentSerializer(doc, context={'request':request}).data)

