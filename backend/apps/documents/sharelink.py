import hashlib
import secrets

from django.db.models import Q

from .models import Document, DocumentPermission, ShareLink, ShareLinkAccess

LINK_ROLES = ('collab', 'viewer', 'editor')
ROLE_RANK = {'viewer': 1, 'editor': 2, 'collab': 3, 'owner': 4}

CURSOR_PALETTE = [
    '#2563eb',  # blue
    '#dc2626',  # red
    '#16a34a',  # green
    '#9333ea',  # purple
    '#ea580c',  # orange
    '#0891b2',  # cyan
    '#be123c',  # rose
    '#4f46e5',  # indigo
]


def generate_share_token() -> str:
    return secrets.token_urlsafe(32)


def hash_share_token(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def stable_cursor_color(user_id: int) -> str:
    return CURSOR_PALETTE[user_id % len(CURSOR_PALETTE)]


def is_collab_link_active(document: Document) -> bool:
    return ShareLink.objects.filter(document=document, role='collab', is_active=True).exists()


def get_effective_role(document: Document, user) -> str | None:
    if not user or not user.is_authenticated:
        return None
    if document.owner_id == user.id:
        return 'owner'

    best_role = None
    best_rank = 0

    direct = DocumentPermission.objects.filter(document=document, user=user).first()
    if direct:
        # Never treat a non-owner DocumentPermission row with role='owner' as owner.
        role = 'editor' if direct.role == 'owner' else direct.role
        rank = ROLE_RANK.get(role, 0)
        if rank > best_rank:
            best_role = role
            best_rank = rank

    link_roles = ShareLinkAccess.objects.filter(
        share_link__document=document,
        share_link__is_active=True,
        user=user,
    ).values_list('share_link__role', flat=True)
    for role in link_roles:
        rank = ROLE_RANK.get(role, 0)
        if rank > best_rank:
            best_role = role
            best_rank = rank

    return best_role


def get_access_context(document: Document, user) -> dict:
    role = get_effective_role(document, user)
    collab_link_active = is_collab_link_active(document)
    if role is None:
        return {
            'role': None,
            'collab_mode': False,
            'collab_link_active': collab_link_active,
        }

    if role == 'collab':
        collab_mode = True
    elif role == 'owner':
        # Owner participates in live cursor presence whenever a collaborative link is active.
        collab_mode = collab_link_active
    else:
        collab_mode = False

    return {
        'role': role,
        'collab_mode': collab_mode,
        'collab_link_active': collab_link_active,
    }


def accessible_documents_queryset(user):
    return Document.objects.filter(
        Q(owner=user)
        | Q(permissions__user=user)
        | Q(share_links__is_active=True, share_links__accesses__user=user)
    ).distinct()
