import base64
import hashlib

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.documents.models import Document, DocumentPermission, DocumentVersion, ShareLink, ShareLinkAccess

User = get_user_model()


class ShareLinkAndDocumentTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(username='owner', email='owner@test.com', password='StrongPassword!1')
        self.collab_user = User.objects.create_user(username='collab', email='collab@test.com', password='StrongPassword!6')
        self.viewer_user = User.objects.create_user(username='viewer', email='viewer@test.com', password='StrongPassword!2')
        self.editor_user = User.objects.create_user(username='editor', email='editor@test.com', password='StrongPassword!3')
        self.direct_user = User.objects.create_user(username='direct', email='direct@test.com', password='StrongPassword!4')
        self.stranger = User.objects.create_user(username='stranger', email='stranger@test.com', password='StrongPassword!5')

        self.doc = Document.objects.create(title='Spec', content='<p>Initial</p>', owner=self.owner)
        DocumentPermission.objects.create(document=self.doc, user=self.owner, role='owner')
        DocumentPermission.objects.create(document=self.doc, user=self.direct_user, role='editor')

        self.client = APIClient()

    def _auth(self, user):
        self.client.force_authenticate(user=user)

    def test_three_independent_share_links_lifecycle_and_revocation(self):
        # Non-owners cannot manage any links
        for u in (self.stranger, self.direct_user):
            self._auth(u)
            for r in ('collab', 'viewer', 'editor'):
                res = self.client.post(f'/api/share-links/documents/{self.doc.id}/generate/', {'role': r}, format='json')
                self.assertEqual(res.status_code, 403)

        # Owner generates all 3 independent links
        self._auth(self.owner)
        c_res = self.client.post(f'/api/share-links/documents/{self.doc.id}/generate/', {'role': 'collab'}, format='json')
        v_res = self.client.post(f'/api/share-links/documents/{self.doc.id}/generate/', {'role': 'viewer'}, format='json')
        e_res = self.client.post(f'/api/share-links/documents/{self.doc.id}/generate/', {'role': 'editor'}, format='json')
        self.assertEqual((c_res.status_code, v_res.status_code, e_res.status_code), (201, 201, 201))
        c_token, v_token, e_token = c_res.data['token'], v_res.data['token'], e_res.data['token']

        # Tokens stored as SHA-256 hashes only
        for tok in (c_token, v_token, e_token):
            self.assertTrue(ShareLink.objects.filter(token_hash=hashlib.sha256(tok.encode()).hexdigest(), is_active=True).exists())
            self.assertFalse(ShareLink.objects.filter(token_hash=tok).exists())

        # Unauthenticated resolve rejected
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.post('/api/share-links/resolve/', {'token': c_token}, format='json').status_code, 401)

        # Collaborative user: edit content OK, rename/delete/share/restore forbidden, collab_mode=True
        self._auth(self.collab_user)
        rc = self.client.post('/api/share-links/resolve/', {'token': c_token}, format='json')
        self.assertEqual(rc.status_code, 200)
        self.assertEqual(rc.data['role'], 'collab')
        self.assertTrue(rc.data['collab_mode'])
        self.assertEqual(self.client.patch(f'/api/documents/{self.doc.id}/', {'content': '<p>Collab edit</p>'}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/documents/{self.doc.id}/', {'title': 'Hacked'}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(f'/api/documents/{self.doc.id}/').status_code, 403)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/permissions/').status_code, 403)

        # Viewer: strictly read-only
        self._auth(self.viewer_user)
        rv = self.client.post('/api/share-links/resolve/', {'token': v_token}, format='json')
        self.assertEqual(rv.status_code, 200)
        self.assertEqual(rv.data['role'], 'viewer')
        self.assertFalse(rv.data['collab_mode'])
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/documents/{self.doc.id}/', {'content': '<p>No</p>'}, format='json').status_code, 403)
        self.assertEqual(self.client.patch(f'/api/documents/{self.doc.id}/', {'title': 'No'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/documents/{self.doc.id}/versions/', {}, format='json').status_code, 403)

        # Editor: edit content OK, rename/delete/share/restore forbidden
        self._auth(self.editor_user)
        re = self.client.post('/api/share-links/resolve/', {'token': e_token}, format='json')
        self.assertEqual(re.status_code, 200)
        self.assertEqual(re.data['role'], 'editor')
        self.assertFalse(re.data['collab_mode'])
        self.assertEqual(self.client.patch(f'/api/documents/{self.doc.id}/', {'content': '<p>Editor edit</p>'}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/documents/{self.doc.id}/', {'title': 'No rename'}, format='json').status_code, 403)
        snap = self.client.post(f'/api/documents/{self.doc.id}/versions/', {'content': '<p>Editor edit</p>'}, format='json')
        self.assertEqual(snap.status_code, 201)
        self.assertEqual(self.client.post(f'/api/documents/{self.doc.id}/versions/{snap.data["id"]}/restore/').status_code, 403)

        # Collaborative user also cannot restore versions
        self._auth(self.collab_user)
        self.assertEqual(self.client.post(f'/api/documents/{self.doc.id}/versions/{snap.data["id"]}/restore/').status_code, 403)

        # Revoke collaborative link -> collab user loses access immediately; viewer & editor keep working
        self._auth(self.owner)
        rev_c = self.client.post(f'/api/share-links/documents/{self.doc.id}/revoke/', {'role': 'collab'}, format='json')
        self.assertEqual(rev_c.status_code, 200)
        self._auth(self.collab_user)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 404)
        self.assertEqual(self.client.post('/api/share-links/resolve/', {'token': c_token}, format='json').status_code, 404)
        self._auth(self.viewer_user)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 200)
        self._auth(self.editor_user)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 200)

        # Regenerate viewer link -> old viewer revoked, editor still active
        self._auth(self.owner)
        v2_res = self.client.post(f'/api/share-links/documents/{self.doc.id}/generate/', {'role': 'viewer'}, format='json')
        self.assertEqual(v2_res.status_code, 201)
        self.assertEqual(ShareLink.objects.filter(document=self.doc, role='viewer', is_active=True).count(), 1)
        self._auth(self.viewer_user)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 404)
        self._auth(self.editor_user)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 200)

        # Revoke editor link -> editor loses access, direct user unaffected
        self._auth(self.owner)
        self.client.post(f'/api/share-links/documents/{self.doc.id}/revoke/', {'role': 'editor'}, format='json')
        self._auth(self.editor_user)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 404)
        self._auth(self.direct_user)
        self.assertEqual(self.client.get(f'/api/documents/{self.doc.id}/').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/documents/{self.doc.id}/', {'content': '<p>Direct edit</p>'}, format='json').status_code, 200)

        # New viewer token works
        self._auth(self.viewer_user)
        self.assertEqual(self.client.post('/api/share-links/resolve/', {'token': v2_res.data['token']}, format='json').status_code, 200)
        self.assertTrue(ShareLinkAccess.objects.filter(user=self.viewer_user, share_link__is_active=True).exists())

    def test_permissions_block_owner_escalation(self):
        self._auth(self.owner)
        self.assertEqual(
            self.client.post(f'/api/documents/{self.doc.id}/permissions/', {'email': self.stranger.email, 'role': 'owner'}, format='json').status_code,
            400,
        )
        self.assertEqual(
            self.client.post(f'/api/documents/{self.doc.id}/permissions/', {'email': 'nobody@test.com', 'role': 'viewer'}, format='json').status_code,
            400,
        )
        direct_perm = DocumentPermission.objects.get(document=self.doc, user=self.direct_user)
        self.assertEqual(
            self.client.patch(f'/api/documents/{self.doc.id}/permissions/{direct_perm.id}/', {'role': 'owner'}, format='json').status_code,
            400,
        )
        owner_perm = DocumentPermission.objects.get(document=self.doc, user=self.owner)
        self.assertEqual(self.client.delete(f'/api/documents/{self.doc.id}/permissions/{owner_perm.id}/').status_code, 400)

    def test_yjs_state_revision_versions_and_restore(self):
        self._auth(self.owner)
        fake_yjs = base64.b64encode(b'\x00\x01\x02\x03').decode('ascii')
        saved = self.client.patch(
            f'/api/documents/{self.doc.id}/',
            {'content': '<p>CRDT v1</p>', 'yjs_state': fake_yjs},
            format='json',
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.data['yjs_state'], fake_yjs)
        self.assertEqual(saved.data['revision'], 1)

        # Stale plain HTML save is rejected with 409
        stale = self.client.patch(
            f'/api/documents/{self.doc.id}/',
            {'content': '<p>Stale</p>', 'base_revision': 0},
            format='json',
        )
        self.assertEqual(stale.status_code, 409)

        # Auto snapshot throttling
        s1 = self.client.post(
            f'/api/documents/{self.doc.id}/versions/',
            {'content': '<p>V1</p>', 'title': 'Spec V1', 'is_auto': True},
            format='json',
        )
        self.assertEqual(s1.status_code, 201)
        s2 = self.client.post(
            f'/api/documents/{self.doc.id}/versions/',
            {'content': '<p>V2</p>', 'title': 'Spec V2', 'is_auto': True},
            format='json',
        )
        self.assertEqual(s2.status_code, 200)
        self.assertEqual(s2.data['id'], s1.data['id'])

        # Manual snapshot + owner restore clears yjs_state & saves pre-restore backup
        self.client.post(
            f'/api/documents/{self.doc.id}/versions/',
            {'content': '<p>Manual Latest</p>', 'title': 'Spec Final', 'is_auto': False},
            format='json',
        )
        restore = self.client.post(f'/api/documents/{self.doc.id}/versions/{s1.data["id"]}/restore/')
        self.assertEqual(restore.status_code, 200)
        self.assertEqual(restore.data['content'], '<p>V1</p>')
        self.assertEqual(restore.data['title'], 'Spec V1')
        self.assertIsNone(restore.data['yjs_state'])
        self.assertTrue(DocumentVersion.objects.filter(document=self.doc, label='Before restore').exists())

        # Star/unstar persists per user
        self.assertTrue(self.client.post(f'/api/documents/{self.doc.id}/star/').data['starred'])
        self.assertEqual(len(self.client.get('/api/documents/?starred=true').data), 1)
        self.assertFalse(self.client.post(f'/api/documents/{self.doc.id}/unstar/').data['starred'])
        self.assertEqual(len(self.client.get('/api/documents/?starred=true').data), 0)
