from collections import defaultdict
from datetime import date as date_type
from uuid import UUID, uuid5, NAMESPACE_URL

from django.db import IntegrityError, transaction
from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from catalog.models import Dish
from menus.models import Menu, MenuItem
from orders.models import Order, OrderHistory, OrderItem
from .models import DailyInventory, InventoryDay, InventoryMovement, ManualReservation, OrderReservation


MENU_STATUSES = [Menu.Status.PUBLISHED, Menu.Status.FINISHED, Menu.Status.SCHEDULED, Menu.Status.RETIRED, Menu.Status.REPLACED]


def _date(value):
    try:
        return date_type.fromisoformat(str(value))
    except (TypeError, ValueError):
        raise ValidationError({"date": "Selecciona una fecha de jornada válida."})


def _select_menu(day, explicit_menu=None):
    if explicit_menu is not None:
        return explicit_menu
    return Menu.objects.filter(date=day, authorized=True, status__in=MENU_STATUSES).order_by(
        models_case_published(), "-version", "-id",
    ).first()


def models_case_published():
    from django.db.models import Case, IntegerField, When
    return Case(When(status=Menu.Status.PUBLISHED, then=0), default=1, output_field=IntegerField())


def ensure_inventory_day(day_value, explicit_menu=None):
    day = _date(day_value)
    with transaction.atomic():
        existing = InventoryDay.objects.select_for_update().filter(date=day).select_related("menu").first()
        menu = _select_menu(day, explicit_menu)
        if existing:
            if explicit_menu is None and menu and (existing.menu_id != menu.id or existing.menu_version != menu.version):
                existing.menu = menu
                existing.menu_version = menu.version
                existing.save(update_fields=["menu", "menu_version"])
            target_menu = existing.menu
            _ensure_menu_balances(existing, target_menu)
            if explicit_menu is not None and explicit_menu.id != target_menu.id:
                _ensure_menu_balances(existing, explicit_menu)
            return existing
        if menu is None:
            raise ValidationError({"date": "No existe un menú autorizado para esta jornada."})
        try:
            with transaction.atomic():
                inventory_day = InventoryDay.objects.create(date=day, menu=menu, menu_version=menu.version)
        except IntegrityError:
            inventory_day = InventoryDay.objects.select_for_update().get(date=day)
        _ensure_menu_balances(inventory_day, menu)
        return inventory_day


def _ensure_menu_balances(inventory_day, menu):
    items = MenuItem.objects.select_related("dish").filter(
        menu=menu, is_active=True, menu_available=True,
    ).order_by("position", "id")
    for item in items:
        DailyInventory.objects.get_or_create(
            day=inventory_day, dish=item.dish,
            defaults={"dish_id_snapshot": item.dish_id, "dish_name": item.name},
        )


def _active_reserved(balance):
    manual = ManualReservation.objects.filter(
        day_id=balance.day_id, dish_id=balance.dish_id, status=ManualReservation.Status.ACTIVE,
    ).aggregate(total=Sum("allocated_quantity"))["total"] or 0
    orders = OrderReservation.objects.filter(
        day_id=balance.day_id, dish_id=balance.dish_id, status=OrderReservation.Status.RESERVED,
    ).aggregate(total=Sum("quantity"))["total"] or 0
    return manual, orders


def balance_data(balance):
    manual_reserved, order_reserved = _active_reserved(balance)
    reserved = manual_reserved + order_reserved
    sold = balance.manual_sold + balance.order_sold
    available = balance.prepared - reserved - sold - balance.waste
    pending_manual = ManualReservation.objects.filter(
        day_id=balance.day_id, dish_id=balance.dish_id, status=ManualReservation.Status.ACTIVE,
    ).aggregate(total=Sum("quantity") - Sum("allocated_quantity"))["total"] or 0
    return {
        "dish_id": balance.dish_id_snapshot, "name": balance.dish_name,
        "prepared": balance.prepared, "available": available,
        "reserved": reserved, "manual_reserved": manual_reserved,
        "order_reserved": order_reserved, "pending_manual": pending_manual,
        "sold": sold, "manual_sold": balance.manual_sold,
        "order_sold": balance.order_sold, "waste": balance.waste,
        "discrepancy": max(0, -available),
    }


def _locked_balance(day, dish_id):
    row = DailyInventory.objects.select_for_update().filter(day=day, dish_id=dish_id).first()
    if row is None:
        raise ValidationError({"dish_id": "El plato no pertenece a un menú autorizado de esta jornada."})
    return row


def _record(balance, kind, quantity, actor=None, reason="", operation_key=None, order=None, reservation=None,
            delta_prepared=0, delta_reserved=0, delta_sold=0, delta_waste=0):
    if operation_key:
        existing = InventoryMovement.objects.filter(operation_key=operation_key).first()
        if existing:
            if existing.balance_id != balance.id or existing.movement_type != kind or existing.quantity != quantity:
                raise ValidationError({"operation_key": "La clave ya pertenece a otro movimiento."})
            return existing
    return InventoryMovement.objects.create(
        day=balance.day, balance=balance, dish=balance.dish, movement_type=kind,
        quantity=abs(int(quantity)), delta_prepared=delta_prepared,
        delta_reserved=delta_reserved, delta_sold=delta_sold, delta_waste=delta_waste,
        order=order, manual_reservation=reservation, actor=actor,
        reason=str(reason or "").strip(), operation_key=operation_key,
    )


def _allocate_pending(day, balance, actor=None):
    pending = ManualReservation.objects.select_for_update().filter(
        day=day, dish_id=balance.dish_id, status=ManualReservation.Status.ACTIVE,
    ).order_by("created_at", "id")
    for reservation in pending:
        requested = reservation.quantity - reservation.allocated_quantity
        if requested <= 0:
            continue
        available = balance_data(balance)["available"]
        amount = min(requested, max(0, available))
        if amount <= 0:
            break
        reservation.allocated_quantity += amount
        reservation.save(update_fields=["allocated_quantity", "updated_at"])
        _record(balance, InventoryMovement.Type.RESERVATION, amount, actor,
                "Compromiso manual asignado al registrar porciones preparadas.",
                reservation=reservation, delta_reserved=amount)


def adjust_balance(day_value, dish_id, field, quantity, reason, actor, operation_key=None):
    if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity < 0:
        raise ValidationError({"quantity": "La cantidad debe ser un entero no negativo."})
    reason = str(reason or "").strip()
    if len(reason) < 3:
        raise ValidationError({"reason": "Escribe una observación para dejar trazabilidad del ajuste."})
    with transaction.atomic():
        day = ensure_inventory_day(day_value)
        balance = _locked_balance(day, dish_id)
        if operation_key:
            prior = InventoryMovement.objects.filter(operation_key=operation_key).first()
            expected_types = {
                "prepared": {InventoryMovement.Type.PREPARATION, InventoryMovement.Type.CORRECTION},
                "available": {InventoryMovement.Type.ADJUSTMENT, InventoryMovement.Type.CORRECTION},
                "sold": {InventoryMovement.Type.SALE, InventoryMovement.Type.CORRECTION},
                "waste": {InventoryMovement.Type.WASTE, InventoryMovement.Type.CORRECTION},
            }.get(field)
            if prior:
                if prior.balance_id != balance.id or prior.movement_type not in expected_types:
                    raise ValidationError({"operation_key": "La clave ya pertenece a otro movimiento."})
                return balance
        before = balance_data(balance)
        old = balance.prepared
        if field == "prepared":
            target = quantity
        elif field == "available":
            pending = before["pending_manual"]
            target = quantity + before["reserved"] + before["sold"] + balance.waste + pending
        elif field == "sold":
            delta = quantity - balance.manual_sold
            if not delta:
                return balance
            if delta > before["available"]:
                raise ValidationError({"quantity": "La venta manual supera las porciones disponibles."})
            balance.manual_sold = quantity
            balance.save(update_fields=["manual_sold", "updated_at"])
            _record(balance, InventoryMovement.Type.SALE if delta > 0 else InventoryMovement.Type.CORRECTION, abs(delta), actor, reason,
                    operation_key, delta_sold=delta)
            return balance
        elif field == "waste":
            delta = quantity - balance.waste
            if not delta:
                return balance
            if delta > before["available"]:
                raise ValidationError({"quantity": "El desperdicio supera las porciones disponibles."})
            balance.waste = quantity
            balance.save(update_fields=["waste", "updated_at"])
            _record(balance, InventoryMovement.Type.WASTE if delta > 0 else InventoryMovement.Type.CORRECTION, abs(delta), actor, reason,
                    operation_key, delta_waste=delta)
            return balance
        else:
            raise ValidationError({"field": "El tipo de ajuste no es válido."})

        occupied = before["reserved"] + before["sold"] + balance.waste
        if target < occupied:
            raise ValidationError({"quantity": f"Las porciones preparadas no pueden quedar por debajo de {occupied} ya comprometidas, vendidas o perdidas."})
        delta = target - old
        if not delta:
            return balance
        balance.prepared = target
        balance.save(update_fields=["prepared", "updated_at"])
        kind = InventoryMovement.Type.PREPARATION if field == "prepared" and delta > 0 else InventoryMovement.Type.ADJUSTMENT if delta > 0 else InventoryMovement.Type.CORRECTION
        _record(balance, kind,
                abs(delta), actor, reason, operation_key, delta_prepared=delta)
        _allocate_pending(day, balance, actor)
        return balance


def reserve_manually(day_value, dish_id, customer_reference, quantity, notes, client_key, actor):
    if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity < 1:
        raise ValidationError({"quantity": "La cantidad debe ser un entero positivo."})
    customer_reference = str(customer_reference or "").strip()
    if len(customer_reference) < 2:
        raise ValidationError({"customer_reference": "Indica el nombre del cliente o una referencia."})
    try:
        client_key = UUID(str(client_key))
    except (TypeError, ValueError):
        raise ValidationError({"client_key": "La clave de reserva no es válida."})
    with transaction.atomic():
        existing = ManualReservation.objects.filter(client_key=client_key).first()
        if existing:
            if (existing.day.date != _date(day_value) or existing.dish_id != dish_id or
                    existing.quantity != quantity or existing.customer_reference != customer_reference or
                    existing.notes != str(notes or "").strip()):
                raise ValidationError({"client_key": "La clave ya corresponde a otra reserva manual."})
            return existing
        day = ensure_inventory_day(day_value)
        balance = _locked_balance(day, dish_id)
        amount = min(quantity, max(0, balance_data(balance)["available"]))
        reservation = ManualReservation.objects.create(
            client_key=client_key, day=day, dish=balance.dish, dish_name=balance.dish_name,
            customer_reference=customer_reference, quantity=quantity,
            allocated_quantity=amount, notes=str(notes or "").strip(), created_by=actor,
        )
        _record(balance, InventoryMovement.Type.RESERVATION, quantity, actor,
                "Reserva manual para cliente." if amount == quantity else "Compromiso manual; porciones restantes pendientes de preparación.",
                reservation=reservation, delta_reserved=amount)
        return reservation


def cancel_manual_reservation(reservation_id, actor, reason, operation_key=None):
    reason = str(reason or "").strip()
    if len(reason) < 3:
        raise ValidationError({"reason": "Escribe el motivo de cancelación."})
    with transaction.atomic():
        reservation = ManualReservation.objects.select_for_update().select_related("day").get(pk=reservation_id)
        if reservation.status == ManualReservation.Status.CANCELLED:
            return reservation
        if reservation.status == ManualReservation.Status.COMPLETED:
            raise ValidationError({"status": "Una reserva entregada no se puede cancelar; registra una corrección explícita."})
        balance = _locked_balance(reservation.day, reservation.dish_id)
        amount = reservation.allocated_quantity
        reservation.status = ManualReservation.Status.CANCELLED
        reservation.cancelled_at = timezone.now()
        reservation.allocated_quantity = 0
        reservation.save(update_fields=["status", "cancelled_at", "allocated_quantity", "updated_at"])
        _record(balance, InventoryMovement.Type.CANCELLATION, reservation.quantity, actor, reason,
                operation_key, reservation=reservation, delta_reserved=-amount)
        _allocate_pending(reservation.day, balance, actor)
        return reservation


def complete_manual_reservation(reservation_id, actor, reason, operation_key=None):
    reason = str(reason or "").strip()
    if len(reason) < 3:
        raise ValidationError({"reason": "Escribe una observación de entrega."})
    with transaction.atomic():
        reservation = ManualReservation.objects.select_for_update().select_related("day").get(pk=reservation_id)
        if reservation.status == ManualReservation.Status.COMPLETED:
            return reservation
        if reservation.status != ManualReservation.Status.ACTIVE or reservation.allocated_quantity != reservation.quantity:
            raise ValidationError({"status": "La reserva aún no tiene todas sus porciones preparadas."})
        balance = _locked_balance(reservation.day, reservation.dish_id)
        menu_item = MenuItem.objects.select_for_update().filter(
            menu=reservation.day.menu, dish_id=reservation.dish_id,
        ).first()
        if menu_item is None:
            raise ValidationError({"dish_id": "No se encuentra el snapshot del plato para convertir la reserva en pedido."})
        delivered_at = timezone.now()
        order = Order.objects.create(
            client_key=uuid5(NAMESPACE_URL, f"ata:manual-reservation:{reservation.pk}"),
            origin=Order.Origin.MANUAL,
            manual_reservation=reservation,
            menu=reservation.day.menu,
            menu_version=reservation.day.menu_version,
            menu_date=reservation.day.date,
            customer_name=reservation.customer_reference,
            customer_reference=reservation.customer_reference,
            phone="", delivery_address="", notes=reservation.notes,
            status=Order.Status.DELIVERED,
            total=menu_item.price * reservation.quantity,
            delivered_at=delivered_at,
        )
        OrderItem.objects.create(
            order=order, menu_item=menu_item, dish=reservation.dish,
            dish_id_snapshot=reservation.dish_id, name=reservation.dish_name,
            description=menu_item.description, image=menu_item.image,
            quantity=reservation.quantity, unit_price=menu_item.price,
            subtotal=menu_item.price * reservation.quantity,
        )
        OrderHistory.objects.create(
            order=order, event_type="Reserva manual entregada como pedido",
            status_to=Order.Status.DELIVERED, actor=actor,
            details={"reason": reason, "manual_reservation_id": reservation.pk, "origin": Order.Origin.MANUAL},
        )
        balance.order_sold += reservation.quantity
        balance.save(update_fields=["order_sold", "updated_at"])
        reservation.status = ManualReservation.Status.COMPLETED
        reservation.completed_at = timezone.now()
        reservation.allocated_quantity = 0
        reservation.save(update_fields=["status", "completed_at", "allocated_quantity", "updated_at"])
        _record(balance, InventoryMovement.Type.SALE, reservation.quantity, actor, reason,
                operation_key, order=order, reservation=reservation, delta_reserved=-reservation.quantity,
                delta_sold=reservation.quantity)
        return reservation


def _create_manual_sale(day_value, dish_id, quantity, customer_reference, reason, client_key, actor):
    with transaction.atomic():
        customer_reference = str(customer_reference or "").strip()
        reason = str(reason or "").strip()
        existing = Order.objects.select_for_update().filter(client_key=client_key).first()
        if existing:
            existing_item = existing.items.first()
            if (existing.origin != Order.Origin.MANUAL or existing.manual_reservation_id is not None or
                    existing.menu_date != _date(day_value) or not existing_item or
                    existing_item.dish_id_snapshot != dish_id or existing_item.quantity != quantity or
                    existing.customer_reference != customer_reference or existing.notes != reason):
                raise ValidationError({"client_key": "La clave ya corresponde a otra operación."})
            return existing

        day = ensure_inventory_day(day_value)
        balance = _locked_balance(day, dish_id)
        if quantity > balance_data(balance)["available"]:
            raise ValidationError({"quantity": "La venta supera las porciones disponibles."})
        menu_item = MenuItem.objects.select_for_update().filter(menu=day.menu, dish_id=dish_id).first()
        if menu_item is None:
            raise ValidationError({"dish_id": "No se encuentra el snapshot del plato para registrar la venta."})
        now = timezone.now()
        total = menu_item.price * quantity
        order = Order.objects.create(
            client_key=client_key, origin=Order.Origin.MANUAL,
            menu=day.menu, menu_version=day.menu_version, menu_date=day.date,
            customer_name=customer_reference or "Venta manual",
            customer_reference=customer_reference,
            phone="", delivery_address="", notes=reason,
            status=Order.Status.DELIVERED, total=total, delivered_at=now,
        )
        OrderItem.objects.create(
            order=order, menu_item=menu_item, dish=balance.dish,
            dish_id_snapshot=balance.dish_id_snapshot, name=balance.dish_name,
            description=menu_item.description, image=menu_item.image,
            quantity=quantity, unit_price=menu_item.price, subtotal=total,
        )
        balance.order_sold += quantity
        balance.save(update_fields=["order_sold", "updated_at"])
        OrderHistory.objects.create(
            order=order, event_type="Venta manual registrada", status_to=Order.Status.DELIVERED,
            actor=actor, details={"reason": reason, "origin": Order.Origin.MANUAL},
        )
        _record(balance, InventoryMovement.Type.SALE, quantity, actor, reason,
                client_key, order=order, delta_sold=quantity)
        return order


def record_manual_sale(day_value, dish_id, quantity, customer_reference, reason, client_key, actor):
    if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity < 1:
        raise ValidationError({"quantity": "La cantidad debe ser un entero positivo."})
    try:
        client_key = UUID(str(client_key))
    except (TypeError, ValueError):
        raise ValidationError({"client_key": "La clave de venta no es válida."})
    reason = str(reason or "").strip()
    if len(reason) < 3:
        raise ValidationError({"reason": "Escribe una observación para registrar la venta."})
    try:
        return _create_manual_sale(day_value, dish_id, quantity, customer_reference, reason, client_key, actor)
    except IntegrityError:
        existing = Order.objects.filter(client_key=client_key).first()
        if existing and existing.origin == Order.Origin.MANUAL and existing.manual_reservation_id is None:
            item = existing.items.first()
            if (item and item.dish_id_snapshot == dish_id and item.quantity == quantity and
                    existing.menu_date == _date(day_value) and existing.customer_reference == str(customer_reference or "").strip() and
                    existing.notes == reason):
                return existing
        raise


def reserve_order(order, new_quantities):
    """Create/update reservations atomically before Confirmed or En preparación."""
    with transaction.atomic():
        day = ensure_inventory_day(order.menu_date, explicit_menu=order.menu)
        rows = list(DailyInventory.objects.select_for_update().filter(day=day).order_by("dish_id"))
        by_dish = {row.dish_id_snapshot: row for row in rows}
        targets = {int(dish_id): int(quantity) for dish_id, quantity in new_quantities.items() if quantity > 0}
        existing = {item.dish_id: item for item in OrderReservation.objects.select_for_update().filter(order=order, day=day)}
        for dish_id in sorted(set(targets) | set(existing)):
            balance = by_dish.get(dish_id)
            if balance is None:
                raise ValidationError({"items": "Un plato del pedido no pertenece al inventario autorizado de su jornada."})
            old = existing.get(dish_id)
            old_qty = old.quantity if old and old.status == OrderReservation.Status.RESERVED else 0
            target = targets.get(dish_id, 0)
            delta = target - old_qty
            if delta > balance_data(balance)["available"]:
                raise ValidationError({"items": f"No hay suficientes porciones disponibles de {balance.dish_name}."})
            if not delta:
                continue
            if old is None:
                old = OrderReservation.objects.create(order=order, day=day, dish=balance.dish,
                    dish_name=balance.dish_name, quantity=target, status=OrderReservation.Status.RESERVED)
            elif target:
                old.quantity = target
                old.status = OrderReservation.Status.RESERVED
                old.save(update_fields=["quantity", "status", "updated_at"])
            else:
                old.status = OrderReservation.Status.RELEASED
                old.save(update_fields=["status", "updated_at"])
            _record(balance, InventoryMovement.Type.RESERVATION if delta > 0 else InventoryMovement.Type.RELEASE,
                    abs(delta), getattr(order, "_inventory_actor", None), "Reserva reconciliada con pedido.",
                    order=order, delta_reserved=delta)


def deliver_order(order, actor):
    with transaction.atomic():
        rows = list(OrderReservation.objects.select_for_update().filter(
            order=order, status=OrderReservation.Status.RESERVED,
        ).select_related("day", "dish").order_by("dish_id"))
        if not rows:
            raise ValidationError({"status": "No hay reservas activas para entregar este pedido."})
        for reservation in rows:
            balance = _locked_balance(reservation.day, reservation.dish_id)
            balance.order_sold += reservation.quantity
            balance.save(update_fields=["order_sold", "updated_at"])
            reservation.status = OrderReservation.Status.SOLD
            reservation.save(update_fields=["status", "updated_at"])
            _record(balance, InventoryMovement.Type.SALE, reservation.quantity, actor,
                    "Pedido entregado.", order=order, delta_reserved=-reservation.quantity,
                    delta_sold=reservation.quantity)


def release_order(order, actor, reason="Pedido cancelado"):
    with transaction.atomic():
        rows = list(OrderReservation.objects.select_for_update().filter(
            order=order, status=OrderReservation.Status.RESERVED,
        ).select_related("day", "dish").order_by("dish_id"))
        for reservation in rows:
            balance = _locked_balance(reservation.day, reservation.dish_id)
            reservation.status = OrderReservation.Status.RELEASED
            reservation.save(update_fields=["status", "updated_at"])
            _record(balance, InventoryMovement.Type.CANCELLATION, reservation.quantity, actor,
                    reason, order=order, delta_reserved=-reservation.quantity)
            _allocate_pending(reservation.day, balance, actor)


def reverse_order_sale(order, actor, reason):
    with transaction.atomic():
        rows = list(OrderReservation.objects.select_for_update().filter(
            order=order, status=OrderReservation.Status.SOLD,
        ).select_related("day", "dish").order_by("dish_id"))
        if not rows:
            raise ValidationError({"status": "No se encontró una venta activa que pueda corregirse."})
        for reservation in rows:
            balance = _locked_balance(reservation.day, reservation.dish_id)
            if balance.order_sold < reservation.quantity:
                raise ValidationError({"status": "El saldo vendido no coincide con la reserva del pedido."})
            balance.order_sold -= reservation.quantity
            balance.save(update_fields=["order_sold", "updated_at"])
            reservation.status = OrderReservation.Status.REVERSED
            reservation.save(update_fields=["status", "updated_at"])
            _record(balance, InventoryMovement.Type.CORRECTION, reservation.quantity, actor,
                    reason, order=order, delta_sold=-reservation.quantity)


def reverse_manual_order_sale(order, actor, reason):
    with transaction.atomic():
        items = list(order.items.select_for_update().order_by("dish_id_snapshot", "id"))
        if not items:
            raise ValidationError({"status": "El pedido manual no contiene productos que puedan corregirse."})
        manual_reservation = None
        if order.manual_reservation_id:
            manual_reservation = ManualReservation.objects.select_for_update().get(pk=order.manual_reservation_id)
            if manual_reservation.status != ManualReservation.Status.COMPLETED:
                raise ValidationError({"status": "La reserva asociada no está en estado entregado."})
        for item in items:
            day = InventoryDay.objects.filter(date=order.menu_date).first()
            if day is None:
                raise ValidationError({"status": "No se encontró la jornada del pedido manual."})
            balance = _locked_balance(day, item.dish_id_snapshot)
            if balance.order_sold < item.quantity:
                raise ValidationError({"status": "El saldo vendido no coincide con el pedido manual."})
            balance.order_sold -= item.quantity
            balance.save(update_fields=["order_sold", "updated_at"])
            _record(
                balance, InventoryMovement.Type.CORRECTION, item.quantity, actor, reason,
                order=order, reservation=manual_reservation, delta_sold=-item.quantity,
            )
        if manual_reservation:
            manual_reservation.status = ManualReservation.Status.REVERSED
            manual_reservation.save(update_fields=["status", "updated_at"])
            _allocate_pending(reservation.day, balance, actor)
