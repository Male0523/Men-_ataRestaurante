from django.db.models import Q
from django.utils import timezone

from .models import Menu


def public_menus():
    now = timezone.now()
    return Menu.objects.filter(date=timezone.localdate(), status=Menu.Status.PUBLISHED, authorized=True).filter(
        Q(scheduled_at__isnull=True) | Q(scheduled_at__lte=now)
    )
