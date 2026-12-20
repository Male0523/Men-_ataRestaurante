import io
import json
import tempfile
from unittest.mock import patch
from pathlib import Path

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from PIL import Image
from boto3.exceptions import S3UploadFailedError

from accounts.models import User
from .models import Category, Dish


class CatalogApiTests(TestCase):
    def setUp(self):
        self.lunch = Category.objects.create(name="Almuerzos", description="Platos de la casa")
        self.inactive_category = Category.objects.create(name="Temporal", is_active=False)
        self.active_dish = Dish.objects.create(
            name="Lomito de Cerdo a la Juliana",
            description="Plato de prueba",
            price="24500.00",
            category=self.lunch,
            is_special=False,
        )
        self.inactive_dish = Dish.objects.create(
            name="Plato archivado",
            price="18000.00",
            category=self.lunch,
            is_active=False,
        )
        self.admin = User.objects.create_user(
            username="catalog-admin",
            email="catalog-admin@ata.test",
            password="Valid-pass-123!",
            is_staff=True,
        )
        self.customer = User.objects.create_user(
            username="catalog-customer",
            email="catalog-customer@ata.test",
            password="Valid-pass-123!",
            is_staff=False,
        )

    def login_admin(self, client=None):
        client = client or self.client
        client.force_login(self.admin)
        return client

    def test_public_categories_and_dishes_only_include_active_records(self):
        categories = self.client.get(reverse("category-list"))
        dishes = self.client.get(reverse("dish-list"))
        self.assertEqual(categories.status_code, 200)
        self.assertEqual([item["name"] for item in categories.json()], ["Almuerzos"])
        self.assertEqual(dishes.status_code, 200)
        self.assertEqual([item["name"] for item in dishes.json()], ["Lomito de Cerdo a la Juliana"])
        self.assertEqual(dishes.json()[0]["category_name"], "Almuerzos")

    def test_admin_can_query_inactive_dishes_and_categories_without_duplicates(self):
        self.login_admin()
        dishes = self.client.get(reverse("dish-list"))
        categories = self.client.get(reverse("category-list"))
        self.assertEqual(dishes.status_code, 200)
        self.assertEqual(len(dishes.json()), 2)
        self.assertEqual(categories.status_code, 200)
        self.assertEqual(len(categories.json()), 2)
        self.assertEqual(Dish.objects.count(), 2)

    def test_create_and_edit_dish_with_price_and_special_flag(self):
        self.login_admin()
        created = self.client.post(
            reverse("dish-list"),
            data=json.dumps({
                "name": "Pollo de la casa",
                "description": "Hierbas frescas",
                "price": "22000",
                "category": self.lunch.pk,
                "is_active": True,
                "is_special": True,
            }),
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        dish_id = created.json()["id"]
        self.assertTrue(created.json()["is_special"])

        updated = self.client.patch(
            reverse("dish-detail", args=[dish_id]),
            data=json.dumps({"name": "Pollo de la casa", "price": "25500.00"}),
            content_type="application/json",
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        self.assertEqual(updated.json()["price"], "25500.00")
        self.assertEqual(Dish.objects.get(pk=dish_id).category_id, self.lunch.pk)

    def test_duplicate_names_and_invalid_fields_are_rejected(self):
        self.login_admin()
        duplicate = self.client.post(
            reverse("dish-list"),
            data=json.dumps({"name": "lomito de cerdo a la juliana", "price": "20000", "category": self.lunch.pk}),
            content_type="application/json",
        )
        self.assertEqual(duplicate.status_code, 400)
        invalid = self.client.post(
            reverse("dish-list"),
            data=json.dumps({"name": "", "price": "0", "category": self.lunch.pk}),
            content_type="application/json",
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(Dish.objects.count(), 2)

    def test_admin_can_deactivate_and_reactivate_without_deleting(self):
        self.login_admin()
        public_client = Client()
        url = reverse("dish-detail", args=[self.active_dish.pk])
        deactivated = self.client.patch(url, data=json.dumps({"is_active": False}), content_type="application/json")
        self.assertEqual(deactivated.status_code, 200)
        self.assertFalse(public_client.get(reverse("dish-list")).json())
        self.assertTrue(Dish.objects.filter(pk=self.active_dish.pk).exists())
        reactivated = self.client.patch(url, data=json.dumps({"is_active": True}), content_type="application/json")
        self.assertEqual(reactivated.status_code, 200)
        self.assertEqual(len(public_client.get(reverse("dish-list")).json()), 1)

    def test_admin_can_upload_image_and_api_returns_media_url(self):
        image_bytes = io.BytesIO()
        Image.new("RGB", (2, 2), color="red").save(image_bytes, format="PNG")
        upload = SimpleUploadedFile("plato.png", image_bytes.getvalue(), content_type="image/png")
        self.login_admin()

        with tempfile.TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            response = self.client.post(
                reverse("dish-list"),
                data={
                    "name": "Pescado del día",
                    "description": "Con limón",
                    "price": "27000",
                    "category": self.lunch.pk,
                    "is_active": "true",
                    "is_special": "false",
                    "image_position": "top",
                    "image": upload,
                },
            )
            self.assertEqual(response.status_code, 201, response.content)
            self.assertTrue(response.json()["image"].endswith(".png"))
            self.assertEqual(response.json()["image_position"], "top")
            self.assertTrue(Path(media_root, response.json()["image"].split("/media/")[-1]).is_file())

    def test_invalid_image_upload_is_rejected(self):
        self.login_admin()
        upload = SimpleUploadedFile("plato.txt", b"not an image", content_type="text/plain")
        response = self.client.post(
            reverse("dish-list"),
            data={"name": "Imagen inválida", "price": "15000", "category": self.lunch.pk, "image": upload},
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Dish.objects.filter(name="Imagen inválida").exists())

    def test_storage_failure_returns_safe_error_without_creating_dish(self):
        self.login_admin()
        with patch('catalog.serializers.DishSerializer.create', side_effect=S3UploadFailedError('private endpoint')):
            response = self.client.post(reverse('dish-list'), data=json.dumps({
                'name': 'Plato fallido', 'price': '10000', 'category': self.lunch.pk,
            }), content_type='application/json')
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('private endpoint', response.content.decode())
        self.assertFalse(Dish.objects.filter(name='Plato fallido').exists())

    def test_catalog_writes_require_admin_session(self):
        payload = json.dumps({"name": "No autorizado", "price": "18000", "category": self.lunch.pk})
        anonymous = self.client.post(reverse("dish-list"), data=payload, content_type="application/json")
        self.assertEqual(anonymous.status_code, 403)

        self.client.force_login(self.customer)
        non_admin = self.client.post(reverse("dish-list"), data=payload, content_type="application/json")
        self.assertEqual(non_admin.status_code, 403)
        self.assertEqual(Dish.objects.count(), 2)

    def test_catalog_writes_require_csrf_for_authenticated_admin(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.admin)
        payload = json.dumps({"name": "CSRF faltante", "price": "18000", "category": self.lunch.pk})
        response = client.post(reverse("dish-list"), data=payload, content_type="application/json")
        self.assertEqual(response.status_code, 403)
