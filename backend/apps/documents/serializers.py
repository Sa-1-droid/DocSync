from rest_framework import serializers
from django.contrib.auth import get_user_model
from .models import Folder, Document, StarredDocument, DocumentPermission, DocumentVersion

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

    class Meta:
        model = Document
        fields = ['id', 'title', 'content', 'owner', 'folder', 'is_starred', 'starred', 'role', 'created_at', 'updated_at']

    def get_starred(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return StarredDocument.objects.filter(user=request.user, document=obj).exists()
        return False

    def get_role(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            if obj.owner_id == request.user.id:
                return 'owner'
            perm = DocumentPermission.objects.filter(document=obj, user=request.user).first()
            return perm.role if perm else None
        return None

class PermissionSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    user_id = serializers.IntegerField(write_only=True, required=False)
    email = serializers.EmailField(write_only=True, required=False)

    class Meta:
        model = DocumentPermission
        fields = ['id', 'user', 'user_id', 'email', 'role', 'created_at']

    def create(self, validated_data):
        doc = self.context['document']
        email = validated_data.pop('email', None)
        user_id = validated_data.pop('user_id', None)
        if email:
            user = User.objects.get(email=email)
        else:
            user = User.objects.get(id=user_id)
        validated_data['user'] = user
        validated_data['document'] = doc
        return super().create(validated_data)

class VersionSerializer(serializers.ModelSerializer):
    created_by = UserSerializer(read_only=True)
    class Meta:
        model = DocumentVersion
        fields = ['id', 'title', 'content', 'created_by', 'created_at']
