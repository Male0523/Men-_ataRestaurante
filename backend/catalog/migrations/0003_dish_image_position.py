from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0002_dish_is_special"),
    ]

    operations = [
        migrations.AddField(
            model_name="dish",
            name="image_position",
            field=models.CharField(
                choices=[("top", "Arriba"), ("center", "Centro"), ("bottom", "Abajo")],
                default="center",
                max_length=10,
                verbose_name="encuadre de fotografía",
            ),
        ),
    ]
