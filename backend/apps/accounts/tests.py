from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()


class AuthTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_register_login_refresh_profile_logout(self):
        # Register with weak password fails
        weak = self.client.post('/api/auth/register/', {
            'username': 'alice',
            'email': 'Alice@Example.com',
            'password': '123',
        }, format='json')
        self.assertEqual(weak.status_code, 400)

        # Register with valid password succeeds and normalizes email
        reg = self.client.post('/api/auth/register/', {
            'username': 'alice',
            'email': 'Alice@Example.com',
            'password': 'StrongPassword!9',
        }, format='json')
        self.assertEqual(reg.status_code, 201)
        self.assertEqual(reg.data['user']['email'], 'alice@example.com')
        self.assertIn('access', reg.data)
        self.assertIn('refresh', reg.data)

        # Duplicate email (case-insensitive) fails cleanly
        dup = self.client.post('/api/auth/register/', {
            'username': 'alice2',
            'email': 'ALICE@example.com',
            'password': 'StrongPassword!9',
        }, format='json')
        self.assertEqual(dup.status_code, 400)

        # Protected profile requires auth
        unauth = self.client.get('/api/auth/profile/')
        self.assertEqual(unauth.status_code, 401)

        # Login returns tokens
        login = self.client.post('/api/auth/login/', {
            'email': 'alice@example.com',
            'password': 'StrongPassword!9',
        }, format='json')
        self.assertEqual(login.status_code, 200)
        access = login.data['access']
        refresh = login.data['refresh']

        # Profile works with access token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        prof = self.client.get('/api/auth/profile/')
        self.assertEqual(prof.status_code, 200)
        self.assertEqual(prof.data['email'], 'alice@example.com')

        # Refresh rotates token and blacklists old one
        ref = self.client.post('/api/auth/refresh/', {'refresh': refresh}, format='json')
        self.assertEqual(ref.status_code, 200)
        new_refresh = ref.data['refresh']
        self.assertNotEqual(refresh, new_refresh)

        old_ref_reuse = self.client.post('/api/auth/refresh/', {'refresh': refresh}, format='json')
        self.assertEqual(old_ref_reuse.status_code, 401)

        # Logout blacklists new refresh token
        logout = self.client.post('/api/auth/logout/', {'refresh': new_refresh}, format='json')
        self.assertEqual(logout.status_code, 200)

        revoked_ref = self.client.post('/api/auth/refresh/', {'refresh': new_refresh}, format='json')
        self.assertEqual(revoked_ref.status_code, 401)
