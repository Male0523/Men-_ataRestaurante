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

## Alcance y limitaciones

- Es un prototipo de demostración: el inicio de sesión usa credenciales visibles en el código (`admin@atacocina.com` / `ata2026`) y no es autenticación segura.
- Catálogo, menús, pedidos, inventario por jornada, configuración, historial y estado de sesión usan `localStorage`; los cambios son locales a cada navegador y no se sincronizan.
- Las fotografías cargadas desde el dispositivo se guardan como datos locales en el navegador. No existe servicio de almacenamiento.
- Los datos iniciales son demostrativos. WhatsApp y las fotografías de Unsplash dependen de servicios externos.
- No se añadieron backend, base de datos ni variables de entorno.
- No se ha desplegado ni publicado la aplicación.
- Los reportes separan los pedidos de demostración de los pedidos creados en este navegador. Solo los pedidos `Entregado` cuentan como ingresos; costos, gastos y utilidad aparecen únicamente cuando existen datos completos.
- Las exportaciones PDF y Excel usan los filtros activos de periodo y origen de datos. El JSON se conserva como alternativa técnica.
- No existe una fuente contable de costos/gastos en el mockup; por ello no se inventan valores ni utilidad.
- Inventario, pedidos y menús usan el esquema `ata_workflow_v3` en `localStorage`. Los datos `v1` y `v2` se migran al primer inicio sin borrar sus claves; como el inventario antiguo no tenía fechas, sus saldos agregados se asignan a la jornada publicada de migración y las otras jornadas comienzan en cero.
- El inventario guarda una instantánea autorizada de menú por fecha. Los ajustes de preparados, reservas manuales, ventas manuales, reservas por pedidos, entregas y mermas quedan separados y trazables; las fechas pasadas se abren en consulta hasta habilitar una corrección explícita.
- Las reservas automáticas se derivan de pedidos activos. Una entrega suma ventas una sola vez; cancelar una entrega exige motivo y revierte la venta sin borrar el pedido. Los pedidos cancelados no vuelven a reservar.
- Las ventas manuales actualizan cantidades, no generan ingresos en reportes ni se convierten en pedidos; los ingresos de Fase 2 siguen dependiendo exclusivamente de pedidos con estado `Entregado`.
- Cada jornada tiene una identidad estable (`ata-menu:AAAA-MM-DD`) y una sola línea de versiones. La capa de dominio impide crear otro menú para una fecha ocupada. Las migraciones conservan los registros y consolidan publicaciones/solicitudes duplicadas marcando las obsoletas como `Reemplazado`.
- Estados de menús: `Borrador`, `Pendiente de autorización`, `Rechazado`, `Aprobado y programado`, `Publicado`, `Retirado`, `Reemplazado` y `Finalizado`. Solo una solicitud pendiente por jornada puede decidirse; una edición genera una versión nueva y reemplaza la solicitud anterior con motivo e historial.
- Autorizar una fecha futura la programa; la fecha actual se publica inmediatamente. La activación se evalúa al cargar, consultar, volver a enfocar o mantener abierta la aplicación. No hay proceso automático si el navegador está cerrado. Todas las comparaciones de fechas operativas usan `America/Bogota`.
- Retirar una publicación o cancelar programación conserva versiones, inventario y pedidos. La eliminación definitiva se limita a borradores/solicitudes/rechazos sin pedidos, inventario ni movimientos asociados. Pedidos nuevos requieren el menú publicado del día y guardan su identidad y versión.
- Al autorizar una versión para la jornada actual, el inventario reconcilia la lista y precios del menú conservando saldos, ajustes y movimientos existentes; los snapshots de pedidos permanecen intactos. Los platos nuevos parten con saldo cero.
- Las pruebas cubren flujo de pedidos, cancelación excepcional, inventario por fecha, migración, reportes/exportaciones y ciclo de vida de menús (`npm test`).
- `npm audit` no pudo consultar el registro npm en la última ejecución por un error DNS (`ENOTFOUND registry.npmjs.org`); no se pudo confirmar el estado actual de avisos.
- El build termina correctamente, aunque Vite advierte que algunos chunks superan 500 kB minificados. Se verificó visualmente la portada original en una ventana móvil de Chrome; conserva navegación, colores, tipografía y distribución. La interfaz también mantiene controles envolventes y modales adaptables en administración.
