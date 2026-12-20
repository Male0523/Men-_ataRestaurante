# ATA Cocina Oculta

Prototipo React con Vite basado en el mockup original de Gemini. La interfaz original se conserva completa en `ATA Cocina Oculta.jsx` y se carga desde `src/App.jsx` sin editarla.

## Requisitos

- Node.js 22.12 o posterior (probado con Node 24.20.0)
- npm 10 o posterior

## Instalación y ejecución

```bash
npm ci
npm run dev
```

Vite mostrará la URL local (normalmente `http://localhost:5173`). Para generar la compilación de producción ejecuta `npm run build`; para previsualizarla localmente, `npm run preview`.

Para validar filtros, exportaciones y reglas de inventario/pedidos/menús ejecuta `npm test`.

## Dependencias principales

- React y React DOM 19.3.1
- Vite 8.4.4 y `@vitejs/plugin-react` 6.3.1
- Tailwind CSS 4.3.5 mediante `@tailwindcss/vite` 4.3.5
- Lucide React 1.94.0
- Recharts 3.11.3
- jsPDF 4.2.1 y jsPDF-AutoTable 5.0.9 (reportes PDF)
- ExcelJS Community 5.3.0 (reportes `.xlsx` editables)

Las dependencias están fijadas a versiones exactas y `package-lock.json` debe mantenerse junto a `package.json`.

## Integraciones actuales y conservación de datos

- El inicio de sesión administrativo valida sesiones de Django. El catálogo, los menús operativos y los pedidos nuevos se leen/escriben mediante Django REST Framework y PostgreSQL.
- Los pedidos públicos no requieren cuenta. Django valida el menú publicado del día, cantidades e identidad de productos; calcula precios y total desde el snapshot del menú y guarda el pedido antes de ofrecer el enlace `wa.me`.
- Las operaciones de gestión de pedidos requieren una sesión de usuario `staff`, cookies y CSRF. `GET /api/orders/` y sus filtros/detalles son administrativos; `POST /api/orders/` es la única operación pública y tiene limitación de frecuencia.
- Los pedidos nuevos y su historial no se escriben en `localStorage`. Los registros anteriores permanecen intactos en `ata_orders_v1` / `ata_workflow_v2` y pueden seguir visibles en las vistas históricas del navegador. No se importan a PostgreSQL ni se mezclan con pedidos operativos o reportes de ventas.
- Los snapshots de nombre, descripción, imagen, precio y cantidades se guardan en cada línea de pedido. Los cambios posteriores al catálogo no reescriben pedidos históricos. Ediciones activas y cambios de estado dejan eventos en `OrderHistory`; un pedido entregado no se puede editar ni cancelar mediante la transición ordinaria.
- La migración `orders.0001_initial` solo crea las tablas de pedidos, líneas e historial. Se aplicó sin insertar datos: al verificar, pedidos, líneas e historial estaban en cero; los recuentos existentes de catálogo y menús permanecieron intactos.
- El inventario operativo se consulta y modifica mediante `/api/inventory/daily/`, `/api/inventory/adjust/` y `/api/inventory/reservations/`. Preparación, venta, desperdicio, reserva y corrección generan movimientos con usuario, fecha de jornada y motivo.
- La migración de inventario solo crea tablas y restricciones. No importa saldos de demostración de `localStorage`; esos valores y movimientos históricos permanecen intactos y separados del inventario PostgreSQL.
- Al confirmar un pedido, Django reserva sus porciones dentro de la misma transacción que cambia el estado. Entregar mueve reserva a vendida; cancelar libera la reserva; corregir una entrega exige motivo y revierte su venta una sola vez. Los pedidos pendientes no reservan existencias hasta ser confirmados.
- Las reservas manuales guardan cliente/referencia, plato, fecha, cantidad y observaciones. Si aún no hay porciones preparadas, el compromiso queda pendiente y se asigna cuando el administrador registra preparación. El saldo disponible se calcula con reservadas, vendidas y mermas descontadas.
- Los pedidos tienen origen `public` o `manual`. Las ventas manuales y las reservas manuales entregadas crean `Order` con estado `Entregado`, snapshots del menú, historial y movimiento de inventario dentro de la misma transacción; los pedidos de reserva conservan una relación única con su reserva.
- Una reserva manual pendiente o cancelada no crea ingresos. Repetir la entrega devuelve el pedido ya asociado sin duplicar pedido ni movimiento. Las ventas manuales históricas que solo existen como movimientos/balance `manual_sold` se conservan y no se convierten en pedidos retroactivos.

## Alcance y limitaciones

- El sitio conserva datos locales de demostración e históricos para configuración, inventario y compatibilidad. La sesión administrativa, catálogo, menús, pedidos operativos y reportes de ventas usan Django; no se sincronizan datos locales históricos automáticamente.
- Los reportes operativos consultan `/api/reports/sales/?start=AAAA-MM-DD&end=AAAA-MM-DD` y usan PostgreSQL. Solo pedidos cuyo estado vigente es `Entregado` entran en ingresos y ventas; se filtra por `delivered_at` interpretado en `America/Bogota`.
- Las fotografías de catálogo se envían a Django; las imágenes históricas/demostrativas guardadas previamente en el navegador se conservan como parte de sus registros locales.
- Los datos iniciales son demostrativos. WhatsApp y las fotografías de Unsplash dependen de servicios externos.
- Django y PostgreSQL forman parte del checkout actual; la configuración de secretos sigue fuera del repositorio y no debe documentarse con valores.
- No se ha desplegado ni publicado la aplicación.
- Los reportes operativos no leen ni combinan pedidos locales o de demostración. La respuesta agrega pedidos, porciones, productos y ventas por fecha desde snapshots de pedidos; no devuelve nombre, teléfono ni dirección del cliente.
- Los filtros de día, semana, mes y rango personalizado envían las mismas fechas al endpoint, a la pantalla y a las exportaciones PDF, Excel y JSON. El libro Excel conserva fórmulas y formatos COP; PDF incluye resumen y platos vendidos.
- Cuando existen balances de inventario en el período, el reporte añade su resumen. Las cantidades son la suma de jornadas con balances guardados, no un saldo único de cierre.
- Costos y gastos no tienen una fuente contable en los modelos actuales; por ello no se inventan ni se calcula utilidad.
- No existe una fuente contable de costos/gastos en el mockup; por ello no se inventan valores ni utilidad.
- Los datos históricos de inventario, pedidos y menús usan el esquema `ata_workflow_v3` en `localStorage`. Los datos `v1` y `v2` se migran al primer inicio sin borrar sus claves; como el inventario antiguo no tenía fechas, sus saldos agregados se asignan a la jornada publicada de migración. Este almacén ya no es fuente de pedidos ni inventario operativos nuevos.
- El inventario guarda una instantánea autorizada de menú por fecha. Los ajustes de preparados, reservas manuales, ventas manuales, reservas por pedidos, entregas y mermas quedan separados y trazables; las fechas pasadas se abren en consulta hasta habilitar una corrección explícita.
- En los flujos históricos todavía conservados en el navegador, las reservas automáticas se derivan de pedidos locales activos. Las operaciones actuales se calculan desde los modelos Django y quedan trazadas en PostgreSQL.
- Las ventas manuales actualizan cantidades, no generan ingresos en reportes ni se convierten en pedidos; los ingresos de Fase 2 siguen dependiendo exclusivamente de pedidos con estado `Entregado`.
- Cada jornada tiene una identidad estable (`ata-menu:AAAA-MM-DD`) y una sola línea de versiones. La capa de dominio impide crear otro menú para una fecha ocupada. Las migraciones conservan los registros y consolidan publicaciones/solicitudes duplicadas marcando las obsoletas como `Reemplazado`.
- Estados de menús: `Borrador`, `Pendiente de autorización`, `Rechazado`, `Aprobado y programado`, `Publicado`, `Retirado`, `Reemplazado` y `Finalizado`. Solo una solicitud pendiente por jornada puede decidirse; una edición genera una versión nueva y reemplaza la solicitud anterior con motivo e historial.
- Autorizar una fecha futura la programa; la fecha actual se publica inmediatamente. La activación se evalúa al cargar, consultar, volver a enfocar o mantener abierta la aplicación. No hay proceso automático si el navegador está cerrado. Todas las comparaciones de fechas operativas usan `America/Bogota`.
- Retirar una publicación o cancelar programación conserva versiones, inventario y pedidos. La eliminación definitiva se limita a borradores/solicitudes/rechazos sin pedidos, inventario ni movimientos asociados. Pedidos nuevos requieren el menú publicado del día y guardan su identidad y versión.
- En el flujo de inventario local, al autorizar una versión para la jornada actual, se reconcilia la lista y los precios conservando saldos, ajustes y movimientos existentes; los snapshots locales de pedidos permanecen intactos. Los platos nuevos parten con saldo cero.
- Las pruebas cubren flujo de pedidos, cancelación excepcional, inventario por fecha, migración, reportes/exportaciones y ciclo de vida de menús (`npm test`).
- `npm audit` no pudo consultar el registro npm en la última ejecución por un error DNS (`ENOTFOUND registry.npmjs.org`); no se pudo confirmar el estado actual de avisos.
- El build termina correctamente, aunque Vite advierte que algunos chunks superan 500 kB minificados. Se verificó visualmente la portada original en una ventana móvil de Chrome; conserva navegación, colores, tipografía y distribución. La interfaz también mantiene controles envolventes y modales adaptables en administración.
