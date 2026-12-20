import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("inventory", "0002_manualreservation_updated_at_and_more"),
        ("orders", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="customer_reference",
            field=models.CharField(blank=True, max_length=120),
        ),
        migrations.AddField(
            model_name="order",
            name="manual_reservation",
            field=models.OneToOneField(
                blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
                related_name="order", to="inventory.manualreservation",
            ),
        ),
        migrations.AddField(
            model_name="order",
            name="origin",
            field=models.CharField(
                choices=[("public", "Público"), ("manual", "Manual")],
                db_index=True, default="public", max_length=10,
            ),
        ),
    ]
