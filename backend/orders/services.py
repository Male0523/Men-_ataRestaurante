from collections import defaultdict
from decimal import Decimal
from uuid import uuid4

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from menus.models import Menu, MenuItem
from menus.public import public_menus
from .models import Order, OrderHistory, OrderItem
from inventory.models import DailyInventory, InventoryDay
from inventory.services import balance_data, deliver_order, release_order, reserve_order, reverse_manual_order_sale, reverse_order_sale


ACTIVE_STATUSES = {Order.Status.PENDING, Order.Status.CONFIRMED, Order.Status.PREPARING}
ALLOWED_TRANSITIONS = {
    Order.Status.PENDING: {Order.Status.CONFIRMED, Order.Status.CANCELLED},
    Order.Status.CONFIRMED: {Order.Status.PREPARING, Order.Status.DELIVERED, Order.Status.CANCELLED},
    Order.Status.PREPARING: {Order.Status.DELIVERED, Order.Status.CANCELLED},
}


def record_order_event(order, event_type, actor=None, old_status="", new_status="", **details):
    return OrderHistory.objects.create(
        order=order, event_type=event_type, status_from=old_status,
        status_to=new_status, actor=actor if getattr(actor, "is_authenticated", False) else None,
        details=details,
    )


class IdempotencyConflict(APIException):
    status_code = 409
    default_detail = "No se puede reutilizar esta clave para el pedido solicitado."


def validate_replay(order, data):
    # A key alone must never disclose another customer's receipt.
    expected_items = sorted((i["dish_id"], i["quantity"], i.get("notes", "")) for i in data["items"])
    stored_items = sorted((i.dish_id_snapshot, i.quantity, i.notes) for i in order.items.all())
    if (order.origin != Order.Origin.PUBLIC or order.menu_id != data["menu_id"] or
            order.menu_version != data["menu_version"] or order.customer_name != data["customer_name"] or
            order.phone != data["phone"] or order.delivery_address != data["delivery_address"] or
            order.notes != data.get("notes", "") or stored_items != expected_items):
        raise IdempotencyConflict()
    return order


def _create_public_order(data):
    with transaction.atomic():
        # Return an earlier committed order for client retries after a lost response.
        previous = Order.objects.select_for_update().filter(client_key=data["client_key"]).first()
        if previous:
            return validate_replay(previous, data), True

        today = timezone.localdate()
        menu = public_menus().select_for_update().filter(
            pk=data["menu_id"], date=today, version=data["menu_version"],
            status=Menu.Status.PUBLISHED, authorized=True,
        ).first()
        if menu is None:
            raise ValidationError({"menu_id": "El menú cambió o ya no está publicado. Actualiza la página e inténtalo de nuevo."})

        requested_ids = [item["dish_id"] for item in data["items"]]
        menu_items = {
            item.dish_id: item for item in MenuItem.objects.select_for_update().filter(
                menu=menu, dish_id__in=requested_ids, is_active=True, menu_available=True,
            )
        }
        if len(menu_items) != len(requested_ids):
            raise ValidationError({"items": "Uno o más platos ya no están disponibles en el menú publicado."})

        inventory_day = InventoryDay.objects.select_for_update().filter(date=today).first()
        if inventory_day is None:
            raise ValidationError({"inventory": "La disponibilidad de hoy todavía no está inicializada. Inténtalo más tarde o contacta al restaurante."})
        locked_balances = {
            row.dish_id_snapshot: row
            for row in DailyInventory.objects.select_for_update().filter(
                day=inventory_day, dish_id__in=requested_ids,
            ).order_by("dish_id")
        }
        pending_quantities = {
            row["dish_id_snapshot"]: row["quantity"]
            for row in OrderItem.objects.filter(
                order__menu_date=today, order__status=Order.Status.PENDING,
                dish_id_snapshot__in=requested_ids,
            ).values("dish_id_snapshot").annotate(quantity=Sum("quantity"))
        }
        for requested in data["items"]:
            balance = locked_balances.get(requested["dish_id"])
            if balance is None:
                raise ValidationError({"inventory": "La disponibilidad de uno o más platos todavía no está inicializada."})
            available = balance_data(balance)["available"]
            pending = pending_quantities.get(requested["dish_id"], 0)
            remaining = max(0, available - pending)
            if requested["quantity"] > remaining:
                raise ValidationError({
                    "items": f"No hay suficientes porciones disponibles de {menu_items[requested['dish_id']].name}. "
                    f"Quedan {remaining} porciones para otros pedidos."
                })

        order = Order.objects.create(
            id=f"ORD-{uuid4().hex[:14].upper()}",
            client_key=data["client_key"], menu=menu, menu_version=menu.version, menu_date=menu.date,
            customer_name=data["customer_name"], phone=data["phone"],
            delivery_address=data["delivery_address"], notes=data.get("notes", ""),
        )
        total = Decimal("0.00")
        for requested in data["items"]:
            menu_item = menu_items[requested["dish_id"]]
            quantity = requested["quantity"]
            unit_price = menu_item.price
            subtotal = unit_price * quantity
            total += subtotal
            OrderItem.objects.create(
                order=order, menu_item=menu_item, dish=menu_item.dish,
                dish_id_snapshot=menu_item.dish_id, name=menu_item.name,
                description=menu_item.description, image=menu_item.image,
                quantity=quantity, unit_price=unit_price, subtotal=subtotal,
                notes=requested.get("notes", ""),
            )
        order.total = total
        order.save(update_fields=["total", "updated_at"])
        record_order_event(order, "Pedido creado", new_status=Order.Status.PENDING, channel="publico")
        return order, False


def create_public_order(data):
    try:
        return _create_public_order(data)
    except IntegrityError:
        # A concurrent request with the same idempotency key may win the unique insert.
        existing = Order.objects.filter(client_key=data["client_key"]).first()
        if existing:
            return validate_replay(existing, data), True
        raise


def transition_order(order_id, new_status, actor, reason=""):
    with transaction.atomic():
        order = Order.objects.select_for_update().get(pk=order_id)
        if new_status == order.status:
            return order
        if new_status not in ALLOWED_TRANSITIONS.get(order.status, set()):
            raise ValidationError({"status": "La transición solicitada no está permitida para este pedido."})
        old_status = order.status
        quantities = defaultdict(int)
        if new_status in {Order.Status.CONFIRMED, Order.Status.DELIVERED} or old_status in ACTIVE_STATUSES:
            for item in order.items.all():
                quantities[item.dish_id_snapshot] += item.quantity
        order._inventory_actor = actor
        if new_status == Order.Status.CONFIRMED:
            reserve_order(order, quantities)
        elif new_status == Order.Status.DELIVERED:
            deliver_order(order, actor)
        elif new_status == Order.Status.CANCELLED:
            release_order(order, actor, reason.strip() or "Pedido cancelado por administración.")
        now = timezone.now()
        order.status = new_status
        update_fields = ["status", "updated_at"]
        if new_status == Order.Status.DELIVERED:
            order.delivered_at = now
            update_fields.append("delivered_at")
        if new_status == Order.Status.CANCELLED:
            order.cancelled_at = now
            update_fields.append("cancelled_at")
        order.save(update_fields=update_fields)
        record_order_event(
            order, "Estado actualizado", actor=actor, old_status=old_status,
            new_status=new_status, reason=reason.strip(),
        )
        return order


def cancel_delivered_order(order_id, actor, reason):
    reason = str(reason or "").strip()
    if len(reason) < 3:
        raise ValidationError({"reason": "Explica el motivo de la cancelación de entrega."})
    with transaction.atomic():
        order = Order.objects.select_for_update().get(pk=order_id)
        if order.status == Order.Status.CANCELLED:
            if order.history.filter(event_type="Entrega cancelada explícitamente").exists():
                return order
            raise ValidationError({"status": "Este pedido no tiene una entrega vigente que pueda corregirse."})
        if order.status != Order.Status.DELIVERED:
            raise ValidationError({"status": "La cancelación excepcional solo aplica a un pedido entregado."})
        if order.origin == Order.Origin.MANUAL:
            reverse_manual_order_sale(order, actor, reason)
        else:
            reverse_order_sale(order, actor, reason)
        order.status = Order.Status.CANCELLED
        order.cancelled_at = timezone.now()
        order.save(update_fields=["status", "cancelled_at", "updated_at"])
        record_order_event(
            order, "Entrega cancelada explícitamente", actor=actor,
            old_status=Order.Status.DELIVERED, new_status=Order.Status.CANCELLED,
            reason=reason, exceptional_delivery_cancellation=True,
        )
        return order


def _item_snapshot(items):
    return [{
        "dish_id": item.dish_id_snapshot, "name": item.name,
        "quantity": item.quantity, "unit_price": str(item.unit_price),
        "subtotal": str(item.subtotal), "notes": item.notes,
    } for item in items]


def edit_order(order_id, changes, actor):
    with transaction.atomic():
        order = Order.objects.select_for_update().select_related("menu").get(pk=order_id)
        if order.status not in ACTIVE_STATUSES:
            raise ValidationError({"status": "Los pedidos entregados o cancelados no pueden editarse. Una entrega requiere una corrección explícita."})
        before = {
            "customer_name": order.customer_name, "phone": order.phone,
            "delivery_address": order.delivery_address, "notes": order.notes,
            "items": _item_snapshot(order.items.all()), "total": str(order.total),
        }
        for field in ("customer_name", "phone", "delivery_address", "notes"):
            if field in changes:
                setattr(order, field, changes[field])

        if "items" in changes:
            requested = changes["items"]
            dish_ids = [row["dish_id"] for row in requested]
            if len(dish_ids) != len(set(dish_ids)):
                raise ValidationError({"items": "No repitas platos; ajusta la cantidad en una sola fila."})
            menu_items = {
                item.dish_id: item for item in MenuItem.objects.select_for_update().filter(
                    menu=order.menu, dish_id__in=dish_ids, is_active=True, menu_available=True,
                )
            }
            if len(menu_items) != len(dish_ids):
                raise ValidationError({"items": "Los productos deben pertenecer al snapshot del menú del pedido."})
            order.items.all().delete()
            total = Decimal("0.00")
            for row in requested:
                menu_item = menu_items[row["dish_id"]]
                subtotal = menu_item.price * row["quantity"]
                total += subtotal
                OrderItem.objects.create(
                    order=order, menu_item=menu_item, dish=menu_item.dish,
                    dish_id_snapshot=menu_item.dish_id, name=menu_item.name,
                    description=menu_item.description, image=menu_item.image,
                    quantity=row["quantity"], unit_price=menu_item.price,
                    subtotal=subtotal, notes=row.get("notes", ""),
                )
            order.total = total
            if order.status in {Order.Status.CONFIRMED, Order.Status.PREPARING}:
                quantities = defaultdict(int)
                for row in requested:
                    quantities[row["dish_id"]] += row["quantity"]
                order._inventory_actor = actor
                reserve_order(order, quantities)
        order.save()
        after = {
            "customer_name": order.customer_name, "phone": order.phone,
            "delivery_address": order.delivery_address, "notes": order.notes,
            "items": _item_snapshot(order.items.all()), "total": str(order.total),
        }
        record_order_event(
            order, "Pedido corregido", actor=actor, old_status=order.status,
            new_status=order.status, reason=str(changes.get("reason", "")).strip(),
            before=before, after=after,
        )
        return order
