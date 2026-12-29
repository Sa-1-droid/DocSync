import base64

from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import Document, DocumentPermission, DocumentVersion, Folder, StarredDocument
from .sharelink import get_access_context

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'avatar_color', 'bio']


class FolderSerializer(serializers.ModelSerializer):
    class Meta:
        model = Folder
        fields = ['id', 'name', 'parent', 'created_at', 'updated_at']
        read_only_fields = ['owner', 'created_at', 'updated_at']


class DocumentSerializer(serializers.ModelSerializer):
    owner = UserSerializer(read_only=True)
    starred = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()
    collab_mode = serializers.SerializerMethodField()
    collab_link_active = serializers.SerializerMethodField()
    yjs_state = serializers.SerializerMethodField()

    class Meta:
        model = Document
        fields = [
            'id',
            'title',
            'content',
            'yjs_state',
            'revision',
            'owner',
            'folder',
            'is_starred',
            'starred',
            'role',
            'collab_mode',
            'collab_link_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'owner',
            'revision',
            'is_starred',
            'starred',
            'role',
            'collab_mode',
            'collab_link_active',
            'created_at',
            'updated_at',
        ]

    def _ctx(self, obj):
        cache = getattr(self, '_access_cache', None)
        if cache is None:
            cache = {}
            self._access_cache = cache
        if obj.id not in cache:
            request = self.context.get('request')
            user = request.user if request and request.user.is_authenticated else None
            cache[obj.id] = get_access_context(obj, user)
        return cache[obj.id]

    def get_starred(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return StarredDocument.objects.filter(user=request.user, document=obj).exists()
        return False

    def get_role(self, obj):
        return self._ctx(obj)['role']

    def get_collab_mode(self, obj):
        return self._ctx(obj)['collab_mode']

    def get_collab_link_active(self, obj):
        return self._ctx(obj)['collab_link_active']

    def get_yjs_state(self, obj):
        if obj.yjs_state:
            return base64.b64encode(bytes(obj.yjs_state)).decode('ascii')
        return None


class PermissionSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    user_id = serializers.IntegerField(write_only=True, required=False)
    email = serializers.EmailField(write_only=True, required=False)
    role = serializers.ChoiceField(choices=[('viewer', 'Viewer'), ('editor', 'Editor')], default='viewer')

    class Meta:
        model = DocumentPermission
        fields = ['id', 'user', 'user_id', 'email', 'role', 'created_at']
        read_only_fields = ['id', 'user', 'created_at']

    def validate(self, attrs):
        doc = self.context['document']
        email = attrs.get('email')
        user_id = attrs.get('user_id')
        if not email and not user_id:
            raise serializers.ValidationError({'email': 'Provide an email or user_id.'})

        if email:
            user = User.objects.filter(email__iexact=email.strip()).first()
        else:
            user = User.objects.filter(id=user_id).first()

        if not user:
            raise serializers.ValidationError({'email': 'No account found with that email.'})
        if user.id == doc.owner_id:
            raise serializers.ValidationError({'email': 'This user is already the document owner.'})
        if DocumentPermission.objects.filter(document=doc, user=user).exists():
            raise serializers.ValidationError({'email': 'This user already has access to this document.'})

        attrs['target_user'] = user
        return attrs

    def create(self, validated_data):
        doc = self.context['document']
        user = validated_data.pop('target_user')
        validated_data.pop('email', None)
        validated_data.pop('user_id', None)
        return DocumentPermission.objects.create(document=doc, user=user, role=validated_data['role'])


class VersionSerializer(serializers.ModelSerializer):
    created_by = UserSerializer(read_only=True)

    class Meta:
        model = DocumentVersion
        fields = ['id', 'title', 'content', 'is_auto', 'label', 'created_by', 'created_at']
        read_only_fields = ['id', 'created_by', 'created_at']
