from django.db import transaction
from django.core.exceptions import ValidationError
from django.db.models import Q
from django.utils import timezone

from .models import Menu, MenuHistory
from .image_integrity import validate_menu_images


def record_menu_event(menu, event_type, **details):
    return MenuHistory.objects.create(menu=menu, event_type=event_type, details=details)


def replace_previous_publications(menu):
    previous = Menu.objects.select_for_update().filter(date=menu.date, status=Menu.Status.PUBLISHED).exclude(pk=menu.pk).order_by('pk')
    for old in previous:
        old.status = Menu.Status.REPLACED
        old.replaced_by = menu
        old.save(update_fields=['status', 'replaced_by', 'updated_at'])
        record_menu_event(old, 'Publicación reemplazada', replaced_by=menu.pk)


def activate_due_menus(now=None):
    """Activate only authorized menus due on the current Bogotá business date."""
    now = now or timezone.now()
    today = timezone.localdate(now)
    activated = 0
    with transaction.atomic():
        expired = Menu.objects.select_for_update().filter(status=Menu.Status.PUBLISHED, date__lt=today).order_by('pk')
        for menu in expired:
            menu.status = Menu.Status.FINISHED
            menu.save(update_fields=['status', 'updated_at'])
            record_menu_event(menu, 'Jornada finalizada')
        scheduled = Menu.objects.select_for_update().filter(status=Menu.Status.SCHEDULED, authorized=True).filter(
            Q(date__lt=today) | Q(date=today, scheduled_at__lte=now)
        ).order_by('date', 'version', 'pk')
        for menu in scheduled:
            if menu.date < today:
                menu.status = Menu.Status.FINISHED
                menu.authorized = False
                menu.save(update_fields=['status', 'authorized', 'updated_at'])
                record_menu_event(menu, 'Activación omitida; la fecha ya pasó')
            elif menu.scheduled_at and menu.scheduled_at <= now and timezone.localdate(menu.scheduled_at) == today:
                try:
                    validate_menu_images(menu)
                except ValidationError:
                    # Keep the approved version private until corrected, without
                    # writing the same event on every public request.
                    menu.status = Menu.Status.REJECTED
                    menu.authorized = False
                    menu.save(update_fields=['status', 'authorized', 'updated_at'])
                    record_menu_event(menu, 'Activación bloqueada por integridad de fotografías')
                    continue
                menu.status = Menu.Status.PUBLISHED
                menu.published_at = now
                menu.save(update_fields=['status', 'published_at', 'updated_at'])
                replace_previous_publications(menu)
                record_menu_event(menu, 'Menú programado activado')
                activated += 1
    return activated
