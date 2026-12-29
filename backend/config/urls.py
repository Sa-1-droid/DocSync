from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.documents.sharelink_views import ShareLinkViewSet
from apps.documents.views import DocumentViewSet, FolderViewSet

router = DefaultRouter()
router.register(r'documents', DocumentViewSet, basename='document')
router.register(r'folders', FolderViewSet, basename='folder')
router.register(r'share-links', ShareLinkViewSet, basename='sharelink')

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/auth/', include('apps.accounts.urls')),
    path('api/', include(router.urls)),
]
