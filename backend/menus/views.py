from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response

from .models import Menu, MenuAuthorizationRequest, MenuHistory, MenuItem
from .serializers import MenuSerializer


def record_menu_event(menu, event_type, **details):
    return MenuHistory.objects.create(menu=menu, event_type=event_type, details=details)


def replace_menu_items(menu, items):
    MenuItem.objects.filter(menu=menu).delete()
    rows = []
    for index, item in enumerate(items):
        values = dict(item)
        values.setdefault("position", index)
        rows.append(MenuItem(menu=menu, **values))
    MenuItem.objects.bulk_create(rows)


def menu_snapshot(menu):
    items = list(menu.items.values(
        "dish_id", "position", "name", "description", "price", "image", "image_position",
        "is_special", "is_active", "menu_available",
    ))
    for item in items:
        item["price"] = str(item["price"])
    return {
        "title": menu.title,
        "notes": menu.notes,
        "date": menu.date.isoformat(),
        "items": items,
    }


class MenuViewSet(viewsets.ModelViewSet):
    serializer_class = MenuSerializer
    queryset = Menu.objects.prefetch_related("items", "authorization_requests", "history")

    def get_permissions(self):
        if self.action == "active":
            return [AllowAny()]
        return [IsAdminUser()]

    def get_queryset(self):
        return Menu.objects.prefetch_related("items", "authorization_requests", "history").order_by("-date", "-version")

    def list(self, request, *args, **kwargs):
        self.activate_due_menus()
        return super().list(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            if Menu.objects.select_for_update().filter(date=data["date"]).exists():
                raise ValidationError({"date": "Ya existe un menú para esta fecha. Crea una versión editando el registro existente."})
            items = data.pop("items")
            menu = Menu.objects.create(**data, version=1, status=Menu.Status.DRAFT, authorized=False)
            replace_menu_items(menu, items)
            record_menu_event(menu, "Borrador creado", version=menu.version)
        return Response(self.get_serializer(menu).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        source = self.get_object()
        serializer = self.get_serializer(source, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            source = Menu.objects.select_for_update().get(pk=source.pk)
            if data.get("date", source.date) != source.date:
                raise ValidationError({"date": "La fecha identifica el menú y no puede cambiarse entre versiones."})
            items = data.pop("items", None)
            if source.status == Menu.Status.DRAFT:
                before_snapshot = menu_snapshot(source)
                for key, value in data.items():
                    setattr(source, key, value)
                source.save()
                if items is not None:
                    replace_menu_items(source, items)
                record_menu_event(
                    source, "Borrador actualizado", version=source.version,
                    before=before_snapshot, after=menu_snapshot(source),
                )
                menu = source
            else:
                previous_status = source.status
                if source.status not in {
                    Menu.Status.PENDING, Menu.Status.REJECTED, Menu.Status.SCHEDULED,
                    Menu.Status.PUBLISHED,
                }:
                    raise ValidationError({"status": "Este estado no permite crear una nueva versión."})
                latest_version = Menu.objects.filter(date=source.date).aggregate(value=Max("version"))["value"] or source.version
                menu_data = {
                    "date": source.date,
                    "version": latest_version + 1,
                    "title": data.get("title", source.title),
                    "notes": data.get("notes", source.notes),
                    "scheduled_at": data.get("scheduled_at", source.scheduled_at),
                    "status": Menu.Status.DRAFT,
                    "authorized": False,
                }
                menu = Menu.objects.create(**menu_data)
                replace_menu_items(menu, items if items is not None else list(source.items.values(
                    "dish_id", "position", "name", "description", "price", "image", "image_position",
                    "is_special", "is_active", "menu_available",
                )))
                if previous_status in {Menu.Status.PENDING, Menu.Status.REJECTED, Menu.Status.SCHEDULED}:
                    source.status = Menu.Status.REPLACED
                    source.authorized = False
                    source.replaced_by = menu
                    source.save(update_fields=["status", "authorized", "replaced_by", "updated_at"])
                    if previous_status == Menu.Status.PENDING:
                        MenuAuthorizationRequest.objects.filter(menu=source, status=MenuAuthorizationRequest.Status.PENDING).update(
                            status=MenuAuthorizationRequest.Status.REPLACED,
                            decided_at=timezone.now(),
                            reason="Una versión más reciente reemplazó esta solicitud.",
                        )
                    record_menu_event(source, "Versión reemplazada", replaced_by=menu.pk)
                record_menu_event(menu, "Versión creada", from_version=source.version, source_menu_id=source.pk)
        return Response(self.get_serializer(menu).data, status=status.HTTP_200_OK)

    @action(detail=False, methods=["get"], url_path="active", permission_classes=[AllowAny])
    def active(self, request):
        self.activate_due_menus()
        today = timezone.localdate()
        menu = self.get_queryset().filter(
            date=today,
            status=Menu.Status.PUBLISHED,
            authorized=True,
        ).order_by("-version").first()
        return Response({"menu": self.get_serializer(menu).data if menu else None})

    @action(detail=False, methods=["get"], url_path=r"versions/(?P<menu_date>\d{4}-\d{2}-\d{2})")
    def versions(self, request, menu_date=None):
        date = parse_date(menu_date or "")
        if date is None:
            raise ValidationError({"date": "La fecha no es válida."})
        menus = self.get_queryset().filter(date=date)
        return Response(self.get_serializer(menus, many=True).data)

    @action(detail=True, methods=["post"], url_path="request-authorization")
    def request_authorization(self, request, pk=None):
        with transaction.atomic():
            menu = Menu.objects.select_for_update().get(pk=self.get_object().pk)
            if menu.status != Menu.Status.DRAFT or not menu.items.filter(menu_available=True, is_active=True).exists():
                raise ValidationError({"status": "Solo un borrador con platos activos y disponibles puede solicitar autorización."})
            if menu.date < timezone.localdate():
                raise ValidationError({"date": "No se pueden solicitar menús con fecha pasada."})
            if Menu.objects.select_for_update().filter(date=menu.date, status=Menu.Status.PENDING).exclude(pk=menu.pk).exists():
                raise ValidationError({"date": "Ya existe una solicitud pendiente para esta fecha."})
            request_row = MenuAuthorizationRequest.objects.create(menu=menu)
            menu.status = Menu.Status.PENDING
            menu.requested_at = request_row.requested_at
            menu.save(update_fields=["status", "requested_at", "updated_at"])
            record_menu_event(menu, "Autorización solicitada", request_id=request_row.pk)
        return Response(self.get_serializer(menu).data)

    @action(detail=True, methods=["post"], url_path="approve")
    def approve(self, request, pk=None):
        with transaction.atomic():
            menu = Menu.objects.select_for_update().get(pk=self.get_object().pk)
            self.validate_pending_latest(menu)
            now = timezone.now()
            today = timezone.localdate()
            if menu.date < today:
                raise ValidationError({"date": "No se puede autorizar un menú con fecha pasada."})
            if menu.date > today and menu.scheduled_at is None:
                raise ValidationError({"scheduled_at": "Programa fecha y hora antes de autorizar este menú futuro."})
            should_schedule = bool(menu.scheduled_at and menu.scheduled_at > now)
            menu.status = Menu.Status.SCHEDULED if should_schedule else Menu.Status.PUBLISHED
            menu.authorized = True
            menu.authorized_at = now
            if not should_schedule:
                menu.published_at = now
            menu.save(update_fields=["status", "authorized", "authorized_at", "published_at", "updated_at"])
            MenuAuthorizationRequest.objects.filter(menu=menu, status=MenuAuthorizationRequest.Status.PENDING).update(
                status=MenuAuthorizationRequest.Status.APPROVED,
                decided_at=now,
                reason="",
            )
            if menu.status == Menu.Status.PUBLISHED:
                self.replace_previous_publications(menu, now)
            record_menu_event(menu, "Autorizado y programado" if should_schedule else "Autorizado y publicado")
        return Response(self.get_serializer(menu).data)

    @action(detail=True, methods=["post"], url_path="reject")
    def reject(self, request, pk=None):
        reason = str(request.data.get("reason", "")).strip()
        if len(reason) < 3:
            raise ValidationError({"reason": "El motivo de rechazo es obligatorio."})
        with transaction.atomic():
            menu = Menu.objects.select_for_update().get(pk=self.get_object().pk)
            self.validate_pending_latest(menu)
            now = timezone.now()
            menu.status = Menu.Status.REJECTED
            menu.authorized = False
            menu.save(update_fields=["status", "authorized", "updated_at"])
            MenuAuthorizationRequest.objects.filter(menu=menu, status=MenuAuthorizationRequest.Status.PENDING).update(
                status=MenuAuthorizationRequest.Status.REJECTED,
                decided_at=now,
                reason=reason,
            )
            record_menu_event(menu, "Solicitud rechazada", reason=reason)
        return Response(self.get_serializer(menu).data)

    @action(detail=True, methods=["post"], url_path="cancel-schedule")
    def cancel_schedule(self, request, pk=None):
        menu = self.get_object()
        if menu.status != Menu.Status.SCHEDULED or not menu.authorized:
            raise ValidationError({"status": "Solo se puede cancelar un menú autorizado y programado."})
        menu.status = Menu.Status.RETIRED
        menu.authorized = False
        menu.save(update_fields=["status", "authorized", "updated_at"])
        record_menu_event(menu, "Programación cancelada")
        return Response(self.get_serializer(menu).data)

    @action(detail=True, methods=["post"], url_path="retire")
    def retire(self, request, pk=None):
        menu = self.get_object()
        if menu.status != Menu.Status.PUBLISHED or not menu.authorized:
            raise ValidationError({"status": "Solo se puede retirar una publicación vigente y autorizada."})
        menu.status = Menu.Status.RETIRED
        menu.authorized = False
        menu.save(update_fields=["status", "authorized", "updated_at"])
        record_menu_event(menu, "Publicación retirada")
        return Response(self.get_serializer(menu).data)

    def destroy(self, request, *args, **kwargs):
        menu = self.get_object()
        with transaction.atomic():
            menu = Menu.objects.select_for_update().get(pk=menu.pk)
            pending = MenuAuthorizationRequest.objects.filter(menu=menu, status=MenuAuthorizationRequest.Status.PENDING)
            if menu.status == Menu.Status.DRAFT and not menu.authorization_requests.exists() and not menu.history.exists():
                menu.delete()
                return Response(status=status.HTTP_204_NO_CONTENT)
            if menu.status not in {Menu.Status.DRAFT, Menu.Status.PENDING, Menu.Status.REJECTED}:
                raise ValidationError({"status": "Las versiones autorizadas, publicadas o retiradas se conservan en el historial."})
            now = timezone.now()
            pending.update(status=MenuAuthorizationRequest.Status.WITHDRAWN, decided_at=now, reason="Solicitud retirada por administración.")
            menu.status = Menu.Status.RETIRED
            menu.authorized = False
            menu.save(update_fields=["status", "authorized", "updated_at"])
            record_menu_event(menu, "Solicitud retirada y versión conservada")
        return Response(self.get_serializer(menu).data)

    def validate_pending_latest(self, menu):
        if menu.status != Menu.Status.PENDING:
            raise ValidationError({"status": "El menú no tiene una solicitud pendiente."})
        latest = Menu.objects.filter(date=menu.date).aggregate(value=Max("version"))["value"]
        if latest != menu.version:
            raise ValidationError({"status": "La solicitud fue reemplazada por una versión más reciente."})
        if not menu.authorization_requests.filter(status=MenuAuthorizationRequest.Status.PENDING).exists():
            raise ValidationError({"status": "La solicitud ya no está pendiente de decisión."})

    def replace_previous_publications(self, menu, now):
        previous = Menu.objects.select_for_update().filter(
            date=menu.date, status=Menu.Status.PUBLISHED,
        ).exclude(pk=menu.pk)
        for old in previous:
            old.status = Menu.Status.REPLACED
            old.replaced_by = menu
            old.save(update_fields=["status", "replaced_by", "updated_at"])
            record_menu_event(old, "Publicación reemplazada", replaced_by=menu.pk)

    def activate_due_menus(self):
        now = timezone.now()
        today = timezone.localdate()
        with transaction.atomic():
            expired_publications = Menu.objects.select_for_update().filter(
                status=Menu.Status.PUBLISHED, date__lt=today,
            )
            for menu in expired_publications:
                menu.status = Menu.Status.FINISHED
                menu.save(update_fields=["status", "updated_at"])
                record_menu_event(menu, "Jornada finalizada")
            scheduled = Menu.objects.select_for_update().filter(
                status=Menu.Status.SCHEDULED,
                authorized=True,
            ).filter(models_q_due(today, now))
            for menu in scheduled:
                if menu.date < today:
                    menu.status = Menu.Status.FINISHED
                    menu.authorized = False
                    menu.save(update_fields=["status", "authorized", "updated_at"])
                    record_menu_event(menu, "Activación omitida; la fecha ya pasó")
                    continue
                menu.status = Menu.Status.PUBLISHED
                menu.published_at = now
                menu.save(update_fields=["status", "published_at", "updated_at"])
                self.replace_previous_publications(menu, now)
                record_menu_event(menu, "Menú programado activado")


def models_q_due(today, now):
    from django.db.models import Q
    return Q(date__lt=today) | Q(date=today, scheduled_at__lte=now)
