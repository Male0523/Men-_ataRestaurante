from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.http import HttpResponse
from django.test import TestCase, override_settings
from django.urls import include, path
from django.utils import timezone

from catalog.models import Category, Dish, DishImageAsset
from menus.models import Menu, MenuItem
from .staging_media_policy import PRIVATE_PREFIX, PUBLIC_PREFIX
from .infrastructure_views import staging_media, public_staging_media, legacy_media

urlpatterns = [
    path('api/__staging_media/<path:path>', staging_media),
    path('api/__public_staging_media/<path:path>', public_staging_media),
    path('media/<path:path>', legacy_media),
    path('api/', include('catalog.urls')),
    path('api/', include('menus.urls')),
]

GATE = 'test-staging-gate-' + 'abcdef0123456789' * 3


@override_settings(
    ROOT_URLCONF=__name__, DJANGO_ENV='staging', STAGING_GATE_TOKEN=GATE,
    STORAGES={
        'default': {'BACKEND': 'config.cloudinary_storage.StagingCloudinaryStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    },
)
class StagingMediaAccessTests(TestCase):
    def setUp(self):
        self.gate = {'HTTP_X_ATA_STAGING_GATE': GATE}
        self.staff = get_user_model().objects.create_user(username='test-staff', email='staff@example.test', is_staff=True)
        self.customer = get_user_model().objects.create_user(username='test-customer', email='customer@example.test')
        category = Category.objects.create(name='Pruebas')
        self.dishes = [
            Dish.objects.create(name=name, price=10, category=category, image=f'dishes/{name}.png',
                                is_active=name != 'inactive')
            for name in ('published', 'inactive', 'draft', 'future', 'unlisted')
        ]
        self.assets = {dish.pk: DishImageAsset.objects.create(dish=dish, storage_name=dish.image.name)
                       for dish in self.dishes}
        today = timezone.localdate()
        published = Menu.objects.create(date=today, title='Actual', status=Menu.Status.PUBLISHED, authorized=True)
        draft = Menu.objects.create(date=today, version=2, title='Borrador', status=Menu.Status.DRAFT)
        future = Menu.objects.create(date=today + timedelta(days=1), title='Futuro',
                                     status=Menu.Status.SCHEDULED, authorized=True,
                                     scheduled_at=timezone.now() + timedelta(days=1))
        for dish, menu in zip(self.dishes[:4], (published, published, draft, future)):
            MenuItem.objects.create(menu=menu, dish=dish, name=dish.name, price=10,
                                    image=PRIVATE_PREFIX + dish.image.name, image_asset=self.assets[dish.pk])
        self.read = patch('config.infrastructure_views._read_staging_image', return_value=HttpResponse(b'image'))
        self.reader = self.read.start()
        self.addCleanup(self.read.stop)

    def test_private_requires_staff_session_and_gate(self):
        url = PRIVATE_PREFIX + 'dishes/published.png'
        self.assertEqual(self.client.get(url, **self.gate).status_code, 404)
        self.client.force_login(self.customer)
        self.assertEqual(self.client.get(url, **self.gate).status_code, 404)
        self.reader.assert_not_called()
        self.client.force_login(self.staff)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get(url, **self.gate).status_code, 200)
        self.reader.assert_called_once_with('dishes/published.png')

    def test_public_only_current_authorized_active_menu_and_gate(self):
        self.assertEqual(self.client.get(PUBLIC_PREFIX + 'dishes/published.png').status_code, 404)
        self.assertEqual(self.client.get(PUBLIC_PREFIX + 'dishes/published.png', **self.gate).status_code, 200)
        for name in ('inactive', 'draft', 'future', 'unlisted'):
            with self.subTest(name=name):
                self.assertEqual(self.client.get(PUBLIC_PREFIX + f'dishes/{name}.png', **self.gate).status_code, 404)
        self.assertEqual(self.reader.call_count, 1)

    def test_public_catalog_and_menu_do_not_expose_private_paths(self):
        response = self.client.get('/api/menus/active/', **self.gate)
        items = response.json()['menu']['items']
        self.assertEqual([item['image'] for item in items], [PUBLIC_PREFIX + 'dishes/published.png'])
        response = self.client.get('/api/dishes/', **self.gate)
        images = {dish['name']: dish['image'] for dish in response.json()}
        self.assertEqual(images['published'], PUBLIC_PREFIX + 'dishes/published.png')
        for name in ('draft', 'future', 'unlisted'):
            self.assertIsNone(images[name])
        self.assertNotIn('inactive', images)

    def test_public_access_ends_when_publication_is_withdrawn(self):
        url = PUBLIC_PREFIX + 'dishes/published.png'
        self.assertEqual(self.client.get(url, **self.gate).status_code, 200)
        Menu.objects.filter(status=Menu.Status.PUBLISHED).update(status=Menu.Status.RETIRED, authorized=False)
        self.reader.reset_mock()
        self.assertEqual(self.client.get(url, **self.gate).status_code, 404)
        self.reader.assert_not_called()

    def test_disabled_or_temporary_staff_cannot_read_private_media(self):
        url = PRIVATE_PREFIX + 'dishes/draft.png'
        for field in ('is_archived', 'must_change_password', 'is_active'):
            with self.subTest(field=field):
                setattr(self.staff, field, field != 'is_active')
                self.staff.save(update_fields=[field])
                self.client.force_login(self.staff)
                self.assertIn(self.client.get(url, **self.gate).status_code, (403, 404))
                self.client.logout()
                setattr(self.staff, field, field == 'is_active')
                self.staff.save(update_fields=[field])
        self.reader.assert_not_called()

    def test_cross_dish_and_unverified_references_never_become_public(self):
        published = self.dishes[0]
        other = self.dishes[2]
        row = MenuItem.objects.get(dish=published)
        row.image = PRIVATE_PREFIX + other.image.name
        row.image_asset = self.assets[other.pk]
        row.save(update_fields=['image', 'image_asset'])
        self.assertEqual(self.client.get(PUBLIC_PREFIX + other.image.name, **self.gate).status_code, 404)
        self.assertEqual(self.client.get('/api/menus/active/', **self.gate).json()['menu']['items'][0]['image'], '')
        row.image_asset = None
        row.save(update_fields=['image_asset'])
        self.assertEqual(self.client.get(PUBLIC_PREFIX + other.image.name, **self.gate).status_code, 404)
        self.reader.assert_not_called()

    def test_retired_and_unauthorized_menus_do_not_serve_images(self):
        published = Menu.objects.get(status=Menu.Status.PUBLISHED)
        url = PUBLIC_PREFIX + 'dishes/published.png'
        for changes in ({'status': Menu.Status.RETIRED}, {'status': Menu.Status.DRAFT},
                        {'status': Menu.Status.PUBLISHED, 'authorized': False}):
            Menu.objects.filter(pk=published.pk).update(**changes)
            self.assertEqual(self.client.get(url, **self.gate).status_code, 404)
        self.reader.assert_not_called()

    def test_menu_serializer_rejects_other_dish_and_accepts_verified_historical_asset(self):
        from menus.serializers import MenuItemSerializer
        dish, other = self.dishes[0], self.dishes[2]
        invalid = MenuItemSerializer(data={'dish_id': dish.pk, 'name': dish.name, 'price': 10, 'image': PRIVATE_PREFIX + other.image.name})
        self.assertFalse(invalid.is_valid())
        inactive = MenuItemSerializer(data={'dish_id': self.dishes[1].pk, 'name': 'Inactivo', 'price': 10})
        self.assertFalse(inactive.is_valid())
        old_name = dish.image.name
        Dish.objects.filter(pk=dish.pk).update(image='dishes/new.png')
        dish.refresh_from_db()
        valid = MenuItemSerializer(data={'dish_id': dish.pk, 'name': dish.name, 'price': 10, 'image': PRIVATE_PREFIX + old_name})
        self.assertTrue(valid.is_valid(), valid.errors)
        self.assertEqual(valid.validated_data['image_asset'], self.assets[dish.pk])

    def test_request_and_approval_recheck_image_integrity(self):
        self.client.force_login(self.staff)
        draft = Menu.objects.get(status=Menu.Status.DRAFT)
        item = draft.items.get()
        item.image_asset = self.assets[self.dishes[0].pk]
        item.save(update_fields=['image_asset'])
        url = f'/api/menus/{draft.pk}/request-authorization/'
        self.assertEqual(self.client.post(url, **self.gate).status_code, 400)
        draft.status = Menu.Status.PENDING
        draft.save(update_fields=['status'])
        from menus.models import MenuAuthorizationRequest
        MenuAuthorizationRequest.objects.create(menu=draft)
        self.assertEqual(self.client.post(f'/api/menus/{draft.pk}/approve/', **self.gate).status_code, 400)
        draft.refresh_from_db()
        self.assertFalse(draft.authorized)

    def test_upload_records_ownership_without_trusting_assigned_paths(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        with override_settings(STORAGES={'default': {'BACKEND': 'django.core.files.storage.InMemoryStorage'},
                                         'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'}}):
            dish = Dish.objects.create(name='Nuevo', price=10, category=self.dishes[0].category,
                                      image=SimpleUploadedFile('new.png', b'synthetic-image'))
            self.assertEqual(DishImageAsset.objects.get(dish=dish).storage_name, dish.image.name)
        assigned = Dish.objects.create(name='Asignado', price=10, category=self.dishes[0].category,
                                       image='dishes/unverified.png')
        self.assertFalse(assigned.image_assets.exists())

    def test_scheduled_activation_rechecks_ownership_once(self):
        from menus.services import activate_due_menus
        today = timezone.localdate()
        now = timezone.now()
        scheduled = Menu.objects.create(date=today, version=3, title='Programado',
                                        status=Menu.Status.SCHEDULED, authorized=True,
                                        scheduled_at=now - timedelta(seconds=1))
        MenuItem.objects.create(menu=scheduled, dish=self.dishes[0], name='Plato', price=10,
                                image=PRIVATE_PREFIX + self.dishes[2].image.name,
                                image_asset=self.assets[self.dishes[2].pk])
        self.assertEqual(activate_due_menus(now), 0)
        scheduled.refresh_from_db()
        self.assertEqual(scheduled.status, Menu.Status.REJECTED)
        self.assertFalse(scheduled.authorized)
        self.assertEqual(activate_due_menus(now), 0)
        self.assertEqual(scheduled.history.count(), 1)

    def test_cached_image_is_reauthorized_after_withdrawal(self):
        self.read.stop()
        from io import BytesIO
        from config.media_delivery import ImageCache
        with patch('config.infrastructure_views.image_cache', ImageCache()), \
             patch('config.infrastructure_views.storages') as storage:
            storage.__getitem__.return_value.open.side_effect = lambda *args: BytesIO(b'image')
            url = PUBLIC_PREFIX + 'dishes/published.png'
            for _ in range(2):
                response = self.client.get(url, **self.gate)
                self.assertEqual(b''.join(response.streaming_content), b'image')
            self.assertEqual(storage.__getitem__.return_value.open.call_count, 1)
            Menu.objects.filter(status=Menu.Status.PUBLISHED).update(status=Menu.Status.RETIRED, authorized=False)
            self.assertEqual(self.client.get(url, **self.gate).status_code, 404)
            self.assertEqual(storage.__getitem__.return_value.open.call_count, 1)

    def test_rate_limit_precedes_authorization_query(self):
        with patch('config.infrastructure_views.image_limits.allow', return_value=False), \
             patch('config.infrastructure_views.public_asset_id') as lookup:
            response = self.client.get(PUBLIC_PREFIX + 'dishes/published.png', **self.gate)
            self.assertEqual(response.status_code, 429)
            self.assertEqual(response['Retry-After'], '1')
            lookup.assert_not_called()

    def test_legacy_paths_cannot_bypass_publication_permissions(self):
        response = self.client.get('/media/dishes/published.png', **self.gate)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response['Location'], PUBLIC_PREFIX + 'dishes/published.png')
        self.assertEqual(self.client.get('/media/dishes/draft.png', **self.gate).status_code, 404)
        self.client.force_login(self.staff)
        self.assertEqual(self.client.get('/media/dishes/draft.png', **self.gate).status_code, 302)
