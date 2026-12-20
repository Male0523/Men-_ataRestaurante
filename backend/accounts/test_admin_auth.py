import json

from django.test import Client, TestCase
from django.urls import reverse

from .models import User


class AlternateLoginProtectionTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser('guard-admin', 'guard@example.test', 'Valid-pass-123!')

    def test_admin_and_api_share_attempt_limits(self):
        for _ in range(3):
            response = self.client.post(reverse('admin:login'), {'username': 'guard-admin', 'password': 'wrong'})
            self.assertEqual(response.status_code, 200)
        response = self.client.post(reverse('api-login'), json.dumps({'username': 'guard@example.test', 'password': 'Valid-pass-123!'}),
                                    content_type='application/json')
        self.assertEqual(response.status_code, 429)
        response = self.client.post(reverse('admin:login'), {'username': 'guard-admin', 'password': 'Valid-pass-123!'})
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('_auth_user_id', self.client.session)

    def test_admin_login_and_csrf_remain_available(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(reverse('admin:login'), {'username': 'guard-admin', 'password': 'Valid-pass-123!'})
        self.assertEqual(response.status_code, 403)
        client.get(reverse('admin:login'))
        token = client.cookies['csrftoken'].value
        response = client.post(reverse('admin:login'), {'username': 'guard-admin', 'password': 'Valid-pass-123!', 'csrfmiddlewaretoken': token})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(int(client.session['_auth_user_id']), self.admin.pk)

    def test_drf_login_route_is_not_exposed(self):
        self.assertEqual(self.client.get('/api-auth/login/').status_code, 404)
