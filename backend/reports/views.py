from datetime import datetime, time, timedelta
from decimal import Decimal

from django.utils import timezone
from django.db.models import Count, Sum
from django.utils.dateparse import parse_date
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from inventory.models import DailyInventory, ManualReservation, OrderReservation
from inventory.services import balance_data
from orders.models import Order


def _date_range(request):
    start = parse_date(request.query_params.get("start", ""))
    end = parse_date(request.query_params.get("end", ""))
    if start is None or end is None:
        raise ValidationError({"period": "Envía fechas válidas en formato YYYY-MM-DD."})
    if start > end:
        raise ValidationError({"period": "La fecha inicial no puede ser posterior a la fecha final."})
    if (end - start).days > 3700:
        raise ValidationError({"period": "El rango no puede superar 3700 días."})
    return start, end


def _local_midnight(day):
    return timezone.make_aware(datetime.combine(day, time.min), timezone.get_current_timezone())


def _delivered_orders(start, end):
    return Order.objects.filter(
        status=Order.Status.DELIVERED,
        delivered_at__gte=_local_midnight(start),
        delivered_at__lt=_local_midnight(end + timedelta(days=1)),
    )


def _daily_sales_series(start, end):
    daily = {
        (start + timedelta(days=offset)).isoformat(): {
            "date": (start + timedelta(days=offset)).isoformat(),
            "label": (start + timedelta(days=offset)).strftime("%d/%m"),
            "orders": 0, "revenue": Decimal("0.00"),
        }
        for offset in range((end - start).days + 1)
    }
    for order in _delivered_orders(start, end).values("delivered_at", "total"):
        row = daily[timezone.localtime(order["delivered_at"]).date().isoformat()]
        row["orders"] += 1
        row["revenue"] += order["total"]
    return [{**row, "revenue": float(row["revenue"])} for row in daily.values()]


def _sales_report(start, end):
    delivered = list(_delivered_orders(start, end).prefetch_related("items").order_by("delivered_at", "id"))

    total = sum((order.total for order in delivered), Decimal("0.00"))
    product_totals = {}
    daily = {
        (start + timedelta(days=offset)).isoformat(): {"date": (start + timedelta(days=offset)).isoformat(), "orders": 0, "revenue": 0}
        for offset in range((end - start).days + 1)
    }
    orders = []
    portions = 0
    for order in delivered:
        delivered_date = timezone.localtime(order.delivered_at).date().isoformat()
        daily[delivered_date]["orders"] += 1
        daily[delivered_date]["revenue"] += order.total
        item_rows = []
        for item in order.items.all():
            quantity = int(item.quantity)
            portions += quantity
            row = product_totals.setdefault(item.dish_id_snapshot, {"id": item.dish_id_snapshot, "name": item.name, "portions": 0, "revenue": 0})
            row["portions"] += quantity
            row["revenue"] += item.subtotal
            item_rows.append({
                "dish_id": item.dish_id_snapshot, "name": item.name,
                "quantity": quantity, "qty": quantity,
                "unit_price": float(item.unit_price), "price": float(item.unit_price),
                "subtotal": float(item.subtotal),
            })
        orders.append({
            "id": order.pk, "date": delivered_date, "delivered_at": order.delivered_at.isoformat(),
            "status": order.status, "origin": order.origin, "total": float(order.total), "items": item_rows,
        })

    products = sorted(product_totals.values(), key=lambda row: (-row["portions"], -row["revenue"]))
    for product in products:
        product["revenue"] = float(product["revenue"])
    daily_sales = list(daily.values())
    for row in daily_sales:
        row["revenue"] = float(row["revenue"])
        row["label"] = row["date"][5:].replace("-", "/")
    chart_sales = daily_sales
    if len(daily_sales) > 31:
        monthly = {}
        for row in daily_sales:
            month = row["date"][:7]
            target = monthly.setdefault(month, {"date": f"{month}-01", "label": month, "orders": 0, "revenue": 0.0})
            target["orders"] += row["orders"]
            target["revenue"] += row["revenue"]
        chart_sales = list(monthly.values())

    inventory_rows = []
    balances = DailyInventory.objects.select_related("day").filter(day__date__gte=start, day__date__lte=end)
    for balance in balances:
        values = balance_data(balance)
        inventory_rows.append({"date": balance.day.date.isoformat(), **values})
    inventory = None
    if inventory_rows:
        inventory = {key: sum(int(row[key]) for row in inventory_rows) for key in (
            "prepared", "available", "reserved", "sold", "waste",
        )}
        inventory["days_with_data"] = len({row["date"] for row in inventory_rows})

    count = len(delivered)
    return {
        "start": start.isoformat(), "end": end.isoformat(), "valid_range": True,
        "source": "postgresql", "source_label": "Pedidos operativos de PostgreSQL",
        "delivered_count": count, "revenue": float(total),
        "average_ticket": float(total / count) if count else 0,
        "portions_sold": portions, "products": products,
        "best_product": products[0] if products else None,
        "daily_sales": daily_sales, "chart_sales": chart_sales,
        "period_orders": orders, "delivered_orders": orders,
        "costs": None, "expenses": None, "profit": None,
        "finance_complete": False, "has_any_cost_data": False,
        "inventory": inventory,
    }


class SalesReportView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        start, end = _date_range(request)
        data = _sales_report(start, end)
        if request.query_params.get("dashboard") == "1":
            if start != end:
                raise ValidationError({"period": "El resumen diario requiere una sola fecha."})
            received = Order.objects.filter(created_at__gte=_local_midnight(start),
                                            created_at__lt=_local_midnight(end + timedelta(days=1)))
            counts = dict(received.values("status").annotate(count=Count("id")).values_list("status", "count"))
            recent = list(received.order_by("-created_at", "id").values("id", "status", "origin", "total", "created_at")[:10])
            for row in recent:
                row["total"] = float(row["total"])
                row["created_at"] = row["created_at"].isoformat()
            reservations = ManualReservation.objects.filter(day__date=start, status=ManualReservation.Status.ACTIVE)
            reservation_totals = reservations.aggregate(count=Count("id"), portions=Sum("quantity"))
            order_reservations = OrderReservation.objects.filter(day__date=start, status=OrderReservation.Status.RESERVED)
            order_totals = order_reservations.aggregate(count=Count("order_id", distinct=True), portions=Sum("quantity"))
            data["dashboard"] = {
                "received_count": sum(counts.values()),
                "status_counts": {status: counts.get(status, 0) for status, _ in Order.Status.choices},
                "recent_orders": recent,
                "manual_reservations": {"count": reservation_totals["count"], "portions": reservation_totals["portions"] or 0},
                "order_reservations": {"count": order_totals["count"], "portions": order_totals["portions"] or 0},
                "chart_sales": _daily_sales_series(end - timedelta(days=6), end),
            }
        return Response(data)
