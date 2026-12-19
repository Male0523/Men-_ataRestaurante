import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Utensils, Home, Phone, Clock, MapPin, ShoppingBag, Plus, Minus, Trash2,
  X, Check, AlertCircle, Lock, Eye, EyeOff, LogOut, LayoutDashboard,
  Calendar, BookOpen, ClipboardList, Package, BarChart3, Download,
  Settings, Upload, Image as ImageIcon, CheckCircle2, Sparkles, Share2,
  ChevronRight, ChevronLeft, Menu as MenuIcon, ArrowRight, RefreshCw,
  FileText, FileSpreadsheet, ShieldCheck, AlertTriangle, MessageCircle, Heart, Award, Leaf
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip,
  CartesianGrid, AreaChart, Area, PieChart, Pie, Cell
} from 'recharts';
import { buildReportData, exportReportExcel, exportReportPdf, formatPeriodLabel, getPeriodBounds, isDemoOrder } from './src/reporting.js';
import { activateScheduledMenus, adjustDailyInventory, calculateInventory, calculateInventoryTotals, cancelDeliveredOrder, cancelMenuSchedule, changeOrderStatus, createOrder, deleteMenuVersion, editOrder, getActiveMenu, getApprovedMenuForDate, getBogotaISODate, getInventoryMenuDishes, getMenuDeleteBlockReason, getPublicMenuDishes, migrateWorkflow, publishMenu, reconcileLegacyMenuAuthorizationRequests, rejectMenuAuthorization, requestMenuAuthorization, recordWaste, retirePublishedMenu, saveDish, saveMenuDraft, selectCatalog, selectWasteHistory } from './src/workflow.js';

// --- STORAGE KEYS ---
const STORAGE_KEYS = {
  CATALOG: 'ata_catalog_v1',
  MENUS: 'ata_menus_v1',
  ORDERS: 'ata_orders_v1',
  EXPORTS: 'ata_exports_v1',
  SETTINGS: 'ata_settings_v1',
  AUTH: 'ata_admin_auth_v1',
  WORKFLOW: 'ata_workflow_v2'
};

// --- FORMATTERS ---
const formatCOP = (val) => {
  return '$' + Number(val || 0).toLocaleString('es-CO');
};

const todayISO = () => {
  return getBogotaISODate();
};

const formatDateReadable = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  const months = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];
  return `${parseInt(d, 10)} de ${months[parseInt(m, 10) - 1]} de ${y}`;
};

// --- DEFAULT SEED DATA ---
const DEFAULT_SETTINGS = {
  businessName: 'ATA Cocina Oculta',
  tagline: 'El sabor que te ata a casa',
  whatsappNumber: '573001234567',
  orderHours: 'Lunes a Domingo | Pedidos de 10:00 a.m. a 11:00 a.m.',
  deliveryHours: 'Entregas de 12:00 m. a 2:00 p.m.',
  coverageZones: 'Centro, El Prado, Los Cortijos, Novalito, Barrio Obrero y alrededores',
  address: 'Cocina oculta — Servicio exclusivamente a domicilio',
  instagram: '@atacocinaoculta'
};

const DEFAULT_CATALOG = [
  {
    id: 'dish-1',
    name: 'Pollo Mediterráneo',
    description: 'Pechuga a la parrilla con hierbas aromáticas, arroz blanco y ensalada fresca con tajadas.',
    price: 22000,
    isSpecial: false,
    active: true,
    prepared: 35,
    available: 24,
    reserved: 4,
    sold: 7,
    waste: 0,
    minStock: 6,
    objectPosition: 'center',
    demoImage: 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=900&q=80',
    uploadedImage: null
  },
  {
    id: 'dish-2',
    name: 'Carne en Salsa Criolla',
    description: 'Jugosa carne sudada en salsa criolla casera, arroz y tajadas de plátano maduro.',
    price: 24000,
    isSpecial: false,
    active: true,
    prepared: 30,
    available: 18,
    reserved: 3,
    sold: 9,
    waste: 0,
    minStock: 5,
    objectPosition: 'center',
    demoImage: 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=900&q=80',
    uploadedImage: null
  },
  {
    id: 'dish-3',
    name: 'Risotto de Pollo',
    description: 'Arroz cremoso al estilo risotto con pollo desmechado, champiñones y toque parmesano.',
    price: 23000,
    isSpecial: false,
    active: true,
    prepared: 25,
    available: 16,
    reserved: 2,
    sold: 6,
    waste: 1,
    minStock: 5,
    objectPosition: 'center',
    demoImage: 'https://images.unsplash.com/photo-1633964913295-ceb43826e7c9?auto=format&fit=crop&w=900&q=80',
    uploadedImage: null
  },
  {
    id: 'dish-4',
    name: 'Pechuga en Salsa de Champiñones',
    description: 'Pechuga tierna bañada en salsa cremosa de champiñones, arroz y ensalada fresca.',
    price: 25000,
    isSpecial: false,
    active: true,
    prepared: 20,
    available: 14,
    reserved: 1,
    sold: 5,
    waste: 0,
    minStock: 4,
    objectPosition: 'center',
    demoImage: 'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=900&q=80',
    uploadedImage: null
  },
  {
    id: 'dish-5',
    name: 'Bandeja Casera Especial',
    description: 'Chicharrón crocante, carne molida, arroz, fríjoles, huevo, aguacate y plátano maduro.',
    price: 26000,
    isSpecial: true,
    active: true,
    prepared: 15,
    available: 4,
    reserved: 2,
    sold: 9,
    waste: 0,
    minStock: 5,
    objectPosition: 'center',
    demoImage: 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=80',
    uploadedImage: null
  },
  {
    id: 'dish-6',
    name: 'Jugo Natural del Día',
    description: 'Bebida fría preparada al instante: mora, lulo o maracuyá en agua o leche.',
    price: 6000,
    isSpecial: true,
    active: true,
    prepared: 40,
    available: 28,
    reserved: 3,
    sold: 9,
    waste: 0,
    minStock: 8,
    objectPosition: 'center',
    demoImage: 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=900&q=80',
    uploadedImage: null
  }
];

const DEFAULT_MENUS = [
  {
    id: 'menu-today',
    title: 'Menú del Día — Almuerzos Caseros',
    date: todayISO(),
    version: 1,
    status: 'Publicado', // Borrador | Programado | Publicado | Finalizado
    authorized: true,
    authorizedAt: new Date().toISOString(),
    dishIds: ['dish-1', 'dish-2', 'dish-3', 'dish-4', 'dish-5', 'dish-6'],
    notes: 'Incluye sopa del día o consomé casero hasta agotar existencias.'
  },
  {
    id: 'menu-draft-next',
    title: 'Menú Especial Fin de Semana',
    date: new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0],
    version: 1,
    status: 'Borrador',
    authorized: false,
    authorizedAt: null,
    dishIds: ['dish-1', 'dish-2', 'dish-5'],
    notes: 'Pendiente por revisar porciones y aprobar para publicación.'
  }
];

const DEFAULT_ORDERS = [
  {
    id: 'ORD-1041',
    date: todayISO(),
    createdAt: new Date(Date.now() - 3600000 * 3).toISOString(),
    customerName: 'Carolina Mendoza',
    phone: '3014456677',
    address: 'Calle 12 # 8-45, Apto 302',
    notes: 'Sin cebolla en la ensalada por favor.',
    status: 'Entregado',
    isDemo: true,
    items: [
      { dishId: 'dish-1', name: 'Pollo Mediterráneo', price: 22000, qty: 2, notes: '' },
      { dishId: 'dish-6', name: 'Jugo Natural del Día', price: 6000, qty: 2, notes: 'Mora en agua' }
    ],
    total: 56000
  },
  {
    id: 'ORD-1042',
    date: todayISO(),
    createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    customerName: 'Andrés Felipe Gómez',
    phone: '3107891122',
    address: 'Carrera 15 # 22-10, Oficina 4B',
    notes: 'Llamar al llegar a recepción.',
    status: 'Entregado',
    isDemo: true,
    items: [
      { dishId: 'dish-2', name: 'Carne en Salsa Criolla', price: 24000, qty: 1, notes: '' },
      { dishId: 'dish-5', name: 'Bandeja Casera Especial', price: 26000, qty: 1, notes: '' }
    ],
    total: 50000
  },
  {
    id: 'ORD-1043',
    date: todayISO(),
    createdAt: new Date(Date.now() - 3600000 * 1.2).toISOString(),
    customerName: 'Valeria Ruiz',
    phone: '3152239988',
    address: 'Av. Los Cortijos # 4-19',
    notes: 'Cubiertos incluidos por favor.',
    status: 'En preparación',
    isDemo: true,
    items: [
      { dishId: 'dish-3', name: 'Risotto de Pollo', price: 23000, qty: 2, notes: '' }
    ],
    total: 46000
  },
  {
    id: 'ORD-1044',
    date: todayISO(),
    createdAt: new Date(Date.now() - 1800000).toISOString(),
    customerName: 'Mateo Bermúdez',
    phone: '3008876543',
    address: 'Barrio Obrero, Calle 9 # 14-20',
    notes: 'Pago en efectivo con billete de $50.000',
    status: 'Pendiente de confirmación',
    isDemo: true,
    items: [
      { dishId: 'dish-4', name: 'Pechuga en Salsa de Champiñones', price: 25000, qty: 1, notes: '' },
      { dishId: 'dish-6', name: 'Jugo Natural del Día', price: 6000, qty: 1, notes: 'Maracuyá' }
    ],
    total: 31000
  }
];

const DEFAULT_EXPORTS = [
  {
    id: 'EXP-1',
    generatedAt: new Date(Date.now() - 7200000).toISOString(),
    menuId: 'menu-today',
    menuTitle: 'Menú del Día — Almuerzos Caseros',
    version: 1,
    format: '1080 × 1920 px (Vertical)',
    authorized: true
  }
];

// Helper to get active image for a dish (prioritizes admin uploaded photo)
const getDishImage = (dish) => {
  if (!dish) return 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=900&q=80';
  return dish.uploadedImage || dish.demoImage;
};

// Load helper
const loadState = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const loadWorkflow = () => {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.WORKFLOW);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed?.schemaVersion === 3 && Array.isArray(parsed.catalog) && Array.isArray(parsed.orders) && Array.isArray(parsed.menus) && parsed.inventoryDays) return activateScheduledMenus(reconcileLegacyMenuAuthorizationRequests(parsed));
      if (parsed?.schemaVersion === 2 && Array.isArray(parsed.catalog) && Array.isArray(parsed.orders) && Array.isArray(parsed.menus)) return activateScheduledMenus(migrateWorkflow(parsed));
    }
  } catch (error) {
    console.error('No fue posible leer el flujo guardado de inventario y pedidos:', error);
  }
    return activateScheduledMenus(migrateWorkflow({
    catalog: loadState(STORAGE_KEYS.CATALOG, DEFAULT_CATALOG),
    menus: loadState(STORAGE_KEYS.MENUS, DEFAULT_MENUS),
    orders: loadState(STORAGE_KEYS.ORDERS, DEFAULT_ORDERS)
    }));
};

// --- BOTANICAL DECOR SVG ---
const GoldLeafDivider = ({ className = '' }) => (
  <div className={`flex items-center justify-center gap-3 ${className}`}>
    <span className="h-px w-12 sm:w-20 bg-[#C9A461]/60" />
    <Leaf className="w-4 h-4 text-[#C9A461]" />
    <span className="h-px w-12 sm:w-20 bg-[#C9A461]/60" />
  </div>
);

const StatusBadge = ({ status }) => {
  const styles = {
    'Publicado': 'bg-emerald-100 text-emerald-800 border-emerald-200',
    'Programado': 'bg-blue-100 text-blue-800 border-blue-200',
    'Borrador': 'bg-amber-100 text-amber-800 border-amber-200',
    'Pendiente de autorización': 'bg-violet-100 text-violet-800 border-violet-200',
    'Finalizado': 'bg-stone-200 text-stone-700 border-stone-300',
    'Entregado': 'bg-emerald-100 text-emerald-800 border-emerald-200',
    'Confirmado': 'bg-blue-100 text-blue-800 border-blue-200',
    'En preparación': 'bg-orange-100 text-orange-800 border-orange-200',
    'Pendiente de confirmación': 'bg-amber-100 text-amber-800 border-amber-200',
    'Cancelado': 'bg-red-100 text-red-800 border-red-200'
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${styles[status] || 'bg-stone-100 text-stone-700 border-stone-200'}`}>
      {status}
    </span>
  );
};

// ==========================================
// MAIN APP COMPONENT
// ==========================================
export default function App() {
  // Inject Google Fonts
  useEffect(() => {
    const id = 'ata-google-fonts';
    if (!document.getElementById(id)) {
      const link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,400;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';
      document.head.appendChild(link);
    }
  }, []);

  // Persisted State
  const [settings, setSettings] = useState(() => loadState(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS));
  const [workflow, setWorkflow] = useState(loadWorkflow);
  const workflowRef = useRef(workflow);
  workflowRef.current = workflow;
  const catalog = useMemo(() => selectCatalog(workflow), [workflow]);
  const menus = workflow.menus;
  const orders = workflow.orders;
  const [exportHistory, setExportHistory] = useState(() => loadState(STORAGE_KEYS.EXPORTS, DEFAULT_EXPORTS));
  const [isAdminAuth, setIsAdminAuth] = useState(() => loadState(STORAGE_KEYS.AUTH, false));

  useEffect(() => { localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings)); }, [settings]);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WORKFLOW, JSON.stringify(workflow));
    } catch (error) {
      console.error('No fue posible guardar inventario, pedidos y menús:', error);
    }
  }, [workflow]);
  useEffect(() => { localStorage.setItem(STORAGE_KEYS.EXPORTS, JSON.stringify(exportHistory)); }, [exportHistory]);
  useEffect(() => { localStorage.setItem(STORAGE_KEYS.AUTH, JSON.stringify(isAdminAuth)); }, [isAdminAuth]);

  useEffect(() => {
    const syncWorkflow = (event) => {
      if (event.key !== STORAGE_KEYS.WORKFLOW || !event.newValue) return;
      try {
        const next = JSON.parse(event.newValue);
        if (next?.schemaVersion === 3) {
          workflowRef.current = next;
          setWorkflow(next);
        }
      } catch (error) {
        console.error('No fue posible sincronizar cambios de otra pestaña:', error);
      }
    };
    window.addEventListener('storage', syncWorkflow);
    return () => window.removeEventListener('storage', syncWorkflow);
  }, []);

  // Navigation State
  // views: 'home' | 'menu' | 'login' | 'admin'
  const [view, setView] = useState('home');
  const [adminTab, setAdminTab] = useState('resumen');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [adminSidebarOpen, setAdminSidebarOpen] = useState(false);

  // Toast Notification
  const [toast, setToast] = useState(null);
  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const commitWorkflow = (transition, successMessage = '') => {
    try {
      let latest = workflowRef.current;
      const saved = localStorage.getItem(STORAGE_KEYS.WORKFLOW);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.schemaVersion === 3) latest = parsed;
      }
      const next = transition(latest);
      if (next === latest) return true;
      localStorage.setItem(STORAGE_KEYS.WORKFLOW, JSON.stringify(next));
      workflowRef.current = next;
      setWorkflow(next);
      if (successMessage) showToast(successMessage);
      return true;
    } catch (error) {
      console.error('No se pudo guardar la operación del pedido o inventario:', error);
      showToast(error.message || 'No se pudo guardar el cambio. Intenta nuevamente.', 'error');
      return false;
    }
  };

  useEffect(() => {
    const refreshSchedule = () => commitWorkflow((current) => activateScheduledMenus(current));
    refreshSchedule();
    const interval = window.setInterval(refreshSchedule, 60_000);
    window.addEventListener('focus', refreshSchedule);
    document.addEventListener('visibilitychange', refreshSchedule);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshSchedule);
      document.removeEventListener('visibilitychange', refreshSchedule);
    };
  }, []);

  // Cart State (Customer)
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState('cart'); // 'cart' | 'form' | 'confirmed'
  const [lastOrder, setLastOrder] = useState(null);
  const [customerForm, setCustomerForm] = useState({
    name: '', phone: '', address: '', notes: ''
  });

  // Active Published & Authorized Menu
  const activeMenu = useMemo(() => {
    return getActiveMenu(workflow);
  }, [workflow]);

  const activeMenuDishes = useMemo(() => {
    return getPublicMenuDishes(workflow);
  }, [workflow]);

  // Cart helpers
  const addToCart = (dish, qty = 1, notes = '') => {
    const available = Math.max(0, Number(calculateInventory(workflowRef.current, dish.id)?.available) || 0);
    if (available < 1) {
      showToast(`${dish.name} ya no tiene porciones disponibles.`, 'error');
      return;
    }
    setCart(prev => {
      const existing = prev.find(i => i.dishId === dish.id);
      if (existing) {
        return prev.map(i =>
          i.dishId === dish.id
            ? { ...i, qty: Math.min(available, i.qty + qty), notes: notes || i.notes }
            : i
        );
      }
      return [...prev, {
        dishId: dish.id,
        name: dish.name,
        price: dish.price,
        unitPrice: dish.price,
        subtotal: dish.price * Math.min(available, qty),
        qty: Math.min(available, qty),
        notes,
        image: getDishImage(dish)
      }];
    });
    showToast(`${dish.name} agregado al carrito`);
  };

  const updateCartQty = (dishId, delta) => {
    const available = Math.max(0, Number(calculateInventory(workflowRef.current, dishId)?.available) || 0);
    setCart(prev => prev.map((item) => {
      if (item.dishId !== dishId) return item;
      const qty = Math.max(0, Math.min(available, item.qty + delta));
      return { ...item, qty, subtotal: qty * item.price };
    }).filter((item) => item.qty > 0));
  };

  const removeFromCart = (dishId) => {
    setCart(prev => prev.filter(i => i.dishId !== dishId));
  };

  const cartTotal = useMemo(() => cart.reduce((sum, i) => sum + i.price * i.qty, 0), [cart]);
  const cartCount = useMemo(() => cart.reduce((sum, i) => sum + i.qty, 0), [cart]);

  // Submit Order & Build WhatsApp Link
  const handleConfirmOrder = (e) => {
    e.preventDefault();
    if (!customerForm.name.trim() || !customerForm.phone.trim() || !customerForm.address.trim()) {
      showToast('Por favor completa nombre, teléfono y dirección.', 'error');
      return;
    }
    if (!cart.length) {
      showToast('Agrega al menos un producto antes de registrar el pedido.', 'error');
      return;
    }
    const orderId = `ORD-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`}`;
    const newOrder = {
      id: orderId,
      date: todayISO(),
      createdAt: new Date().toISOString(),
      customerName: customerForm.name.trim(),
      phone: customerForm.phone.trim(),
      address: customerForm.address.trim(),
      notes: customerForm.notes.trim(),
      status: 'Pendiente de confirmación',
      isDemo: false,
      menuId: activeMenu?.id || null,
      menuVersion: activeMenu?.version || null,
      items: cart.map(i => ({ dishId: i.dishId, name: i.name, price: i.price, unitPrice: i.price, qty: i.qty, subtotal: i.price * i.qty, notes: i.notes })),
      total: cart.reduce((sum, item) => sum + item.price * item.qty, 0)
    };

    const saved = commitWorkflow((current) => {
      const menu = getActiveMenu(current);
      const publishedItems = (menu?.publishedSnapshot || menu?.items || []).filter((item) => item.active && item.menuAvailable);
      const publishedById = new Map(publishedItems.map((item) => [item.dishId, item]));
      if (!menu || cart.some((item) => !publishedById.has(item.dishId) || Number(publishedById.get(item.dishId).price) !== Number(item.price))) {
        throw new Error('El menú cambió. Actualiza la página y revisa los precios antes de registrar el pedido.');
      }
      return createOrder(current, {
        ...newOrder,
        menuId: menu.id,
        menuVersion: menu.version,
        menuDateId: menu.menuDateId,
        menuSnapshot: { id: menu.id, title: menu.title, version: menu.version, date: menu.date, menuDateId: menu.menuDateId }
      });
    });
    if (!saved) return;

    const lines = [
      `Hola *${settings.businessName}*! Quiero realizar el siguiente pedido:`,
      `Pedido: *${orderId}*`,
      `Fecha: ${formatDateReadable(todayISO())}`,
      '',
      '*Platos:*',
      ...cart.map(i => `- ${i.qty}x ${i.name} (${formatCOP(i.price * i.qty)})${i.notes ? ` [Obs: ${i.notes}]` : ''}`),
      '',
      `*Total: ${formatCOP(newOrder.total)}*`,
      '',
      '*Datos de entrega:*',
      `Nombre: ${newOrder.customerName}`,
      `Teléfono: ${newOrder.phone}`,
      `Dirección: ${newOrder.address}`,
      newOrder.notes ? `Observaciones: ${newOrder.notes}` : ''
    ].filter(Boolean);

    const waUrl = `https://wa.me/${settings.whatsappNumber.replace(/\D/g, '')}?text=${encodeURIComponent(lines.join('\n'))}`;
    setLastOrder({ ...newOrder, waUrl });
    setCart([]);
    setCheckoutStep('confirmed');
    showToast('Pedido registrado como pendiente de confirmación.');
  };

  const saveDishRecord = (dish, editingId, reason) => commitWorkflow((current) => saveDish(current, dish, editingId, reason), editingId ? 'Plato actualizado.' : 'Plato agregado al catálogo.');
  const saveMenuRecord = (form, menuId) => commitWorkflow((current) => saveMenuDraft(current, form, menuId), 'Borrador de menú guardado.');
  const requestMenuApproval = (menuId) => commitWorkflow((current) => requestMenuAuthorization(current, menuId), 'Solicitud de autorización registrada.');
  const publishMenuVersion = (menuId) => commitWorkflow((current) => publishMenu(current, menuId), 'Menú autorizado y publicado.');
  const rejectMenuRequest = (menuId, reason) => commitWorkflow((current) => rejectMenuAuthorization(current, menuId, reason), 'Solicitud rechazada con motivo registrado.');
  const cancelMenuProgram = (menuId) => commitWorkflow((current) => cancelMenuSchedule(current, menuId), 'Programación cancelada; se conservó el historial.');
  const withdrawMenuPublication = (menuId) => commitWorkflow((current) => retirePublishedMenu(current, menuId), 'Publicación retirada; se conservó el historial.');
  const removeMenuVersion = (menuId) => commitWorkflow((current) => deleteMenuVersion(current, menuId), 'Menú eliminado.');
  const saveOrderRecord = (orderId, changes, options) => commitWorkflow((current) => editOrder(current, orderId, changes, options), 'Pedido actualizado con trazabilidad.');
  const cancelDeliveryRecord = (orderId, reason) => commitWorkflow((current) => cancelDeliveredOrder(current, orderId, reason), 'Cancelación excepcional registrada y entrega revertida.');
  const saveDailyInventory = (date, dishId, field, value) => commitWorkflow((current) => adjustDailyInventory(current, date, dishId, field, value), 'Inventario del día actualizado.');
  const saveWasteRecord = (date, dishId, quantity, reason, idempotencyKey) => commitWorkflow((current) => recordWaste(current, dishId, quantity, reason, date, idempotencyKey), 'Pérdida registrada; existencias e historial actualizados.');

  // Order status and inventory are committed as one domain transaction.
  const updateOrderStatus = (orderId, newStatus) => {
    commitWorkflow((current) => changeOrderStatus(current, orderId, newStatus), `Pedido ${orderId} actualizado a "${newStatus}"`);
  };

  // Scroll helper
  const scrollToSection = (sectionId) => {
    if (view !== 'home') {
      setView('home');
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
    setMobileMenuOpen(false);
  };

  // --- RENDER: LOGIN SCREEN ---
  if (view === 'login') {
    return (
      <AdminLoginScreen
        settings={settings}
        onBack={() => setView('home')}
        onSuccess={() => {
          setIsAdminAuth(true);
          setView('admin');
          setAdminTab('resumen');
          showToast('Bienvenido al panel administrativo de ATA Cocina Oculta.');
        }}
      />
    );
  }

  // --- RENDER: ADMIN PANEL ---
  if (view === 'admin' && isAdminAuth) {
    return (
      <div className="min-h-screen bg-[#F5F1EB] text-[#2B1410] flex" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
        {/* Toast */}
        {toast && <ToastBanner toast={toast} />}

        {/* Sidebar Desktop */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-[#3D0808] text-[#F7EFE2] shrink-0 border-r border-[#C9A461]/20">
          <div className="p-6 border-b border-[#C9A461]/20">
            <h1 className="text-2xl font-semibold text-[#D4AF37] tracking-wide" style={{ fontFamily: "'Playfair Display', serif" }}>
              ATA
            </h1>
            <p className="text-xs text-[#E5C787]/80 uppercase tracking-[0.2em]">Cocina Oculta • Admin</p>
          </div>

          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {[
              { id: 'resumen', label: 'Resumen', icon: LayoutDashboard },
              { id: 'menus', label: 'Menús', icon: Calendar },
              { id: 'catalogo', label: 'Catálogo de platos', icon: BookOpen },
              { id: 'pedidos', label: 'Pedidos', icon: ClipboardList },
              { id: 'inventario', label: 'Inventario', icon: Package },
              { id: 'reportes', label: 'Reportes', icon: BarChart3 },
              { id: 'exportaciones', label: 'Exportaciones', icon: Download },
              { id: 'configuracion', label: 'Configuración', icon: Settings }
            ].map(item => {
              const Icon = item.icon;
              const active = adminTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setAdminTab(item.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                    active
                      ? 'bg-[#D4AF37] text-[#3D0808] shadow-md'
                      : 'text-[#F7EFE2]/80 hover:bg-[#5C1111] hover:text-[#E5C787]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                  {item.id === 'pedidos' && orders.filter(o => o.status === 'Pendiente de confirmación').length > 0 && (
                    <span className={`ml-auto text-[11px] px-2 py-0.5 rounded-full font-bold ${active ? 'bg-[#3D0808] text-[#D4AF37]' : 'bg-[#D4AF37] text-[#3D0808]'}`}>
                      {orders.filter(o => o.status === 'Pendiente de confirmación').length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-3 border-t border-[#C9A461]/20 space-y-1">
            <button
              onClick={() => setView('home')}
              className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm text-[#E5C787] hover:bg-[#5C1111] transition"
            >
              <Home className="w-4 h-4" />
              Ver sitio público
            </button>
            <button
              onClick={() => {
                setIsAdminAuth(false);
                setView('home');
                showToast('Sesión cerrada correctamente.');
              }}
              className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm text-red-200 hover:bg-red-950/60 transition"
            >
              <LogOut className="w-4 h-4" />
              Cerrar sesión
            </button>
          </div>
        </aside>

        {/* Mobile Admin Drawer */}
        {adminSidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-black/60" onClick={() => setAdminSidebarOpen(false)} />
            <div className="relative w-72 max-w-[85vw] bg-[#3D0808] text-[#F7EFE2] flex flex-col h-full p-4">
              <div className="flex items-center justify-between pb-4 border-b border-[#C9A461]/20">
                <div>
                  <h2 className="text-xl font-bold text-[#D4AF37]" style={{ fontFamily: "'Playfair Display', serif" }}>ATA Admin</h2>
                  <p className="text-xs text-[#E5C787]/70">Panel de gestión</p>
                </div>
                <button onClick={() => setAdminSidebarOpen(false)} className="p-2 text-[#E5C787]"><X className="w-5 h-5" /></button>
              </div>
              <nav className="flex-1 py-4 space-y-1 overflow-y-auto">
                {[
                  { id: 'resumen', label: 'Resumen', icon: LayoutDashboard },
                  { id: 'menus', label: 'Menús', icon: Calendar },
                  { id: 'catalogo', label: 'Catálogo de platos', icon: BookOpen },
                  { id: 'pedidos', label: 'Pedidos', icon: ClipboardList },
                  { id: 'inventario', label: 'Inventario', icon: Package },
                  { id: 'reportes', label: 'Reportes', icon: BarChart3 },
                  { id: 'exportaciones', label: 'Exportaciones', icon: Download },
                  { id: 'configuracion', label: 'Configuración', icon: Settings }
                ].map(item => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => { setAdminTab(item.id); setAdminSidebarOpen(false); }}
                      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium ${
                        adminTab === item.id ? 'bg-[#D4AF37] text-[#3D0808]' : 'text-[#F7EFE2]/80 hover:bg-[#5C1111]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
              <div className="pt-3 border-t border-[#C9A461]/20 space-y-2">
                <button onClick={() => { setView('home'); setAdminSidebarOpen(false); }} className="w-full py-2.5 rounded-xl bg-[#5C1111] text-[#E5C787] text-sm font-medium">
                  Ver sitio público
                </button>
                <button onClick={() => { setIsAdminAuth(false); setView('home'); }} className="w-full py-2.5 rounded-xl border border-red-400/30 text-red-200 text-sm">
                  Cerrar sesión
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="bg-white border-b border-stone-200 px-4 sm:px-6 py-4 flex items-center justify-between sticky top-0 z-30">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setAdminSidebarOpen(true)}
                className="lg:hidden p-2 rounded-lg border border-stone-200 text-[#4E0D0D]"
              >
                <MenuIcon className="w-5 h-5" />
              </button>
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-[#3D0808] capitalize">
                  {adminTab === 'resumen' && 'Resumen General'}
                  {adminTab === 'menus' && 'Gestión de Menús'}
                  {adminTab === 'catalogo' && 'Catálogo de Platos'}
                  {adminTab === 'pedidos' && 'Gestión de Pedidos'}
                  {adminTab === 'inventario' && 'Inventario por Porciones'}
                  {adminTab === 'reportes' && 'Reportes y Analítica'}
                  {adminTab === 'exportaciones' && 'Estudio de Exportación de Menú'}
                  {adminTab === 'configuracion' && 'Configuración del Negocio'}
                </h2>
                <p className="text-xs text-stone-500">{formatDateReadable(todayISO())}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {activeMenu && (
                <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Menú activo: v{activeMenu.version}
                </span>
              )}
              <button
                onClick={() => setView('menu')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#4E0D0D] text-[#E5C787] hover:bg-[#3D0808] transition"
              >
                Ver Menú Público
              </button>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
            {adminTab === 'resumen' && (
              <AdminDashboard
                orders={orders}
                catalog={catalog}
                activeMenu={activeMenu}
                setAdminTab={setAdminTab}
              />
            )}
            {adminTab === 'menus' && (
              <AdminMenus
                menus={menus}
                catalog={catalog}
                saveMenu={saveMenuRecord}
                requestApproval={requestMenuApproval}
                publishMenu={publishMenuVersion}
                rejectMenu={rejectMenuRequest}
                cancelSchedule={cancelMenuProgram}
                retireMenu={withdrawMenuPublication}
                deleteMenu={removeMenuVersion}
                getDeleteBlockReason={(menuId) => getMenuDeleteBlockReason(workflowRef.current, menuId)}
                showToast={showToast}
                setAdminTab={setAdminTab}
              />
            )}
            {adminTab === 'catalogo' && (
              <AdminCatalog
                catalog={catalog}
                saveDish={saveDishRecord}
                showToast={showToast}
              />
            )}
            {adminTab === 'pedidos' && (
              <AdminOrders
                orders={orders}
                catalog={catalog}
                updateOrderStatus={updateOrderStatus}
                saveOrder={saveOrderRecord}
                cancelDelivery={cancelDeliveryRecord}
              />
            )}
            {adminTab === 'inventario' && (
              <AdminInventory
                workflow={workflow}
                saveDailyInventory={saveDailyInventory}
                saveWaste={saveWasteRecord}
              />
            )}
            {adminTab === 'reportes' && (
              <AdminReports
                orders={orders}
                settings={settings}
                showToast={showToast}
              />
            )}
            {adminTab === 'exportaciones' && (
              <AdminExports
                menus={menus}
                activeMenu={activeMenu}
                catalog={catalog}
                settings={settings}
                exportHistory={exportHistory}
                setExportHistory={setExportHistory}
                showToast={showToast}
              />
            )}
            {adminTab === 'configuracion' && (
              <AdminSettings
                settings={settings}
                setSettings={setSettings}
                showToast={showToast}
              />
            )}
          </main>
        </div>
      </div>
    );
  }

  // --- RENDER: PUBLIC EXPERIENCE (HOME & MENU) ---
  return (
    <div
      className="min-h-screen bg-[#F7EFE2] text-[#2B1410] pb-20 md:pb-0"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      {toast && <ToastBanner toast={toast} />}

      {/* PUBLIC HEADER */}
      <header className="sticky top-0 z-40 bg-[#4E0D0D]/95 backdrop-blur-md border-b border-[#C9A461]/30 shadow-lg">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-4">
          {/* Logo */}
          <button
            onClick={() => setView('home')}
            className="flex flex-col items-start text-left group"
          >
            <span
              className="text-2xl sm:text-3xl font-semibold text-[#D4AF37] leading-none tracking-wider group-hover:text-[#E5C787] transition"
              style={{ fontFamily: "'Playfair Display', serif" }}
            >
              ATA
            </span>
            <span className="text-[10px] sm:text-[11px] text-[#E5C787]/90 tracking-[0.22em] uppercase mt-0.5">
              Cocina Oculta
            </span>
          </button>

          {/* Desktop Nav */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#F7EFE2]/90">
            <button onClick={() => setView('home')} className={`hover:text-[#D4AF37] transition ${view === 'home' ? 'text-[#D4AF37] border-b border-[#D4AF37] pb-0.5' : ''}`}>
              Inicio
            </button>
            <button onClick={() => setView('menu')} className={`hover:text-[#D4AF37] transition ${view === 'menu' ? 'text-[#D4AF37] border-b border-[#D4AF37] pb-0.5' : ''}`}>
              Menú
            </button>
            <button onClick={() => scrollToSection('como-pedir')} className="hover:text-[#D4AF37] transition">
              Cómo pedir
            </button>
            <button onClick={() => scrollToSection('contacto')} className="hover:text-[#D4AF37] transition">
              Contacto
            </button>
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => setView('menu')}
              className="px-3.5 sm:px-5 py-2 rounded-full border border-[#D4AF37] bg-[#5C1111] text-[#E5C787] hover:bg-[#D4AF37] hover:text-[#3D0808] text-xs sm:text-sm font-semibold transition-all shadow-sm flex items-center gap-1.5"
            >
              <Utensils className="w-3.5 h-3.5" />
              <span>Ver menú</span>
            </button>

            {view === 'menu' && (
              <button
                onClick={() => { setCartOpen(true); setCheckoutStep('cart'); }}
                className="relative p-2 rounded-full border border-[#C9A461]/50 text-[#E5C787] hover:bg-[#5C1111] transition"
                aria-label="Abrir carrito"
              >
                <ShoppingBag className="w-5 h-5" />
                {cartCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#D4AF37] text-[#3D0808] text-[11px] font-bold flex items-center justify-center">
                    {cartCount}
                  </span>
                )}
              </button>
            )}

            <button
              onClick={() => {
                if (isAdminAuth) setView('admin');
                else setView('login');
              }}
              className="px-3 py-2 rounded-full border border-[#E5C787]/40 text-[#F7EFE2] hover:border-[#D4AF37] hover:text-[#D4AF37] text-xs font-medium transition flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isAdminAuth ? 'Panel Admin' : 'Iniciar sesión'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* PUBLIC CONTENT */}
      {view === 'home' ? (
        <main>
          {/* HERO SECTION */}
          <section className="relative bg-gradient-to-br from-[#3D0808] via-[#4E0D0D] to-[#2B0606] text-[#F7EFE2] overflow-hidden">
            <div className="absolute inset-0 opacity-10 pointer-events-none" style={{
              backgroundImage: 'radial-gradient(circle at 20% 50%, #D4AF37 1px, transparent 1px)',
              backgroundSize: '36px 36px'
            }} />
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-20 lg:py-24 grid lg:grid-cols-12 gap-10 items-center relative z-10">
              <div className="lg:col-span-6 space-y-5 text-center lg:text-left">
                <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full border border-[#C9A461]/40 bg-[#5C1111]/60 text-[#E5C787] text-xs tracking-widest uppercase">
                  <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                  Cocina Oculta Artesanal
                </span>
                <h1
                  className="text-4xl sm:text-6xl font-semibold text-[#D4AF37] leading-tight"
                  style={{ fontFamily: "'Playfair Display', serif" }}
                >
                  {settings.businessName}
                </h1>
                <p
                  className="text-2xl sm:text-3xl italic text-[#F7EFE2] font-normal"
                  style={{ fontFamily: "'Playfair Display', serif" }}
                >
                  {settings.tagline}
                </p>
                <p className="text-sm sm:text-base text-[#EFE3CD]/90 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                  Almuerzos caseros, frescos y llenos de sabor, preparados diariamente con ingredientes seleccionados y el cariño de casa.
                </p>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3">
                  <button
                    onClick={() => setView('menu')}
                    className="w-full sm:w-auto px-8 py-3.5 rounded-full border-2 border-[#D4AF37] bg-[#D4AF37] text-[#3D0808] hover:bg-[#E5C787] font-bold text-sm tracking-wide transition shadow-lg flex items-center justify-center gap-2"
                  >
                    <Utensils className="w-4 h-4" />
                    Ver menú de hoy
                  </button>
                  <button
                    onClick={() => scrollToSection('como-pedir')}
                    className="w-full sm:w-auto px-6 py-3.5 rounded-full border border-[#E5C787]/50 text-[#F7EFE2] hover:bg-[#5C1111] text-sm font-medium transition flex items-center justify-center gap-2"
                  >
                    Cómo pedir
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="pt-4 flex items-center justify-center lg:justify-start gap-2 text-xs sm:text-sm text-[#E5C787]">
                  <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>{settings.orderHours}</span>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="relative mx-auto max-w-lg lg:max-w-none">
                  <div className="absolute -inset-3 rounded-[2rem] border border-[#D4AF37]/30 rotate-2 pointer-events-none" />
                  <div className="relative rounded-[1.75rem] overflow-hidden border-2 border-[#C9A461]/50 shadow-2xl aspect-[4/3]">
                    <img
                      src="https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=1200&q=85"
                      alt="Pollo a la parrilla con hierbas y arroz de ATA Cocina Oculta"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#2B0606]/70 via-transparent to-transparent" />
                    <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-[#F7EFE2]">
                      <div>
                        <p className="text-xs uppercase tracking-widest text-[#D4AF37]">Plato destacado</p>
                        <p className="text-lg font-semibold" style={{ fontFamily: "'Playfair Display', serif" }}>Pollo Mediterráneo</p>
                      </div>
                      <span className="px-4 py-1.5 rounded-full bg-[#4E0D0D] border border-[#D4AF37] text-[#E5C787] font-bold text-sm">
                        $22.000
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* NUESTRA PROPUESTA (4 Pillars matching reference) */}
          <section className="bg-[#EFE3CD] border-b border-[#C9A461]/30">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
              {[
                { icon: Utensils, title: 'Almuerzos caseros', desc: 'Preparados diariamente' },
                { icon: Leaf, title: 'Ingredientes frescos', desc: 'Calidad garantizada' },
                { icon: Award, title: 'Menú variado', desc: 'Recetas de la casa' },
                { icon: MessageCircle, title: 'Pedidos fáciles', desc: 'Directo por WhatsApp' }
              ].map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div key={idx} className="flex flex-col items-center gap-2 p-3 rounded-2xl border border-[#C9A461]/30 bg-[#FDF9F2]/60">
                    <div className="w-11 h-11 rounded-full bg-[#4E0D0D] text-[#D4AF37] flex items-center justify-center shadow-sm">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-[#3D0808]">{item.title}</h3>
                    <p className="text-xs text-[#2B1410]/70">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* PREVIEW DEL MENÚ */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
            <div className="text-center mb-10">
              <h2
                className="text-3xl sm:text-4xl font-semibold text-[#4E0D0D]"
                style={{ fontFamily: "'Playfair Display', serif" }}
              >
                Nuestro Menú
              </h2>
              <GoldLeafDivider className="mt-3" />
              <p className="text-sm text-[#2B1410]/75 mt-3 max-w-xl mx-auto">
                Descubre los almuerzos disponibles hoy. Recetas con sabor casero y porciones generosas.
              </p>
            </div>

            {activeMenu ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {activeMenuDishes.slice(0, 3).map(dish => (
                  <article
                    key={dish.id}
                    className="bg-[#FDF9F2] rounded-2xl overflow-hidden border border-[#C9A461]/40 shadow-sm hover:shadow-md transition flex flex-col"
                  >
                    <div className="aspect-[16/10] overflow-hidden bg-stone-200">
                      <img
                        src={getDishImage(dish)}
                        alt={dish.name}
                        className="w-full h-full object-cover hover:scale-105 transition duration-500"
                        style={{ objectPosition: dish.objectPosition || 'center' }}
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col">
                      <h3 className="text-xl font-semibold text-[#3D0808]" style={{ fontFamily: "'Playfair Display', serif" }}>
                        {dish.name}
                      </h3>
                      <p className="text-sm text-[#2B1410]/75 mt-1.5 flex-1 leading-relaxed">
                        {dish.description}
                      </p>
                      <div className="mt-4 pt-3 border-t border-[#C9A461]/25 flex items-center justify-between">
                        <span className="px-4 py-1.5 rounded-full bg-[#4E0D0D] text-[#E5C787] font-bold text-sm">
                          {formatCOP(dish.price)}
                        </span>
                        <button
                          onClick={() => setView('menu')}
                          className="text-[#4E0D0D] hover:text-[#D4AF37] font-semibold text-sm flex items-center gap-1 transition"
                        >
                          Pedir <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="bg-[#FDF9F2] border border-[#C9A461]/40 rounded-2xl p-8 text-center">
                <p className="text-[#4E0D0D] font-medium">El menú de hoy se publicará pronto.</p>
              </div>
            )}

            <div className="text-center mt-10">
              <button
                onClick={() => setView('menu')}
                className="px-8 py-3.5 rounded-full bg-[#4E0D0D] text-[#E5C787] hover:bg-[#3D0808] font-semibold text-sm transition shadow-md inline-flex items-center gap-2"
              >
                Ver menú completo y pedir
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>

          {/* SOBRE NOSOTROS */}
          <section id="sobre-nosotros" className="bg-[#EFE3CD] py-16 border-y border-[#C9A461]/30">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 grid md:grid-cols-2 gap-10 items-center">
              <div className="rounded-2xl overflow-hidden border border-[#C9A461]/50 shadow-lg aspect-[4/3]">
                <img
                  src="https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=900&q=80"
                  alt="Preparación casera en ATA Cocina Oculta"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="space-y-4">
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#4E0D0D]">Sobre nosotros</span>
                <h2 className="text-3xl font-semibold text-[#3D0808]" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Cocina real, hecha con pasión cada mañana
                </h2>
                <p className="text-sm sm:text-base text-[#2B1410]/80 leading-relaxed">
                  En <strong>ATA Cocina Oculta</strong> creemos que un buen almuerzo puede transformar tu día. Preparamos cada plato desde cero con ingredientes frescos del mercado local, recetas tradicionales y el equilibrio perfecto entre sabor y calidad.
                </p>
                <p className="text-sm text-[#2B1410]/75 leading-relaxed">
                  Nuestro modelo de cocina oculta nos permite concentrar toda nuestra energía en lo que más importa: la sazón, la puntualidad en la entrega y el cuidado en cada empaque.
                </p>
              </div>
            </div>
          </section>

          {/* CÓMO PEDIR */}
          <section id="como-pedir" className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
            <div className="text-center mb-12">
              <h2 className="text-3xl sm:text-4xl font-semibold text-[#4E0D0D]" style={{ fontFamily: "'Playfair Display', serif" }}>
                Cómo pedir tu almuerzo
              </h2>
              <GoldLeafDivider className="mt-3" />
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { num: '1', title: 'Consulta el menú', desc: 'Revisa los platos autorizados disponibles para hoy.' },
                { num: '2', title: 'Selecciona tus platos', desc: 'Elige tus cantidades y añade observaciones si lo deseas.' },
                { num: '3', title: 'Indica tus datos', desc: 'Solo nombre, teléfono y dirección. Sin crear cuentas.' },
                { num: '4', title: 'Envía por WhatsApp', desc: 'Confirma tu pedido directamente con nuestra cocina.' }
              ].map(step => (
                <div key={step.num} className="bg-[#FDF9F2] rounded-2xl p-6 border border-[#C9A461]/40 text-center relative shadow-sm">
                  <div className="w-10 h-10 rounded-full bg-[#4E0D0D] text-[#D4AF37] font-bold text-lg flex items-center justify-center mx-auto mb-4 shadow">
                    {step.num}
                  </div>
                  <h3 className="font-bold text-[#3D0808] text-base mb-1.5">{step.title}</h3>
                  <p className="text-xs sm:text-sm text-[#2B1410]/75">{step.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* CONTACTO Y COBERTURA */}
          <section id="contacto" className="bg-[#3D0808] text-[#F7EFE2] py-14 border-t border-[#C9A461]/30">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 grid md:grid-cols-3 gap-8">
              <div>
                <h3 className="text-2xl font-semibold text-[#D4AF37]" style={{ fontFamily: "'Playfair Display', serif" }}>
                  {settings.businessName}
                </h3>
                <p className="italic text-[#E5C787] text-sm mt-1" style={{ fontFamily: "'Playfair Display', serif" }}>
                  {settings.tagline}
                </p>
                <p className="text-xs text-[#F7EFE2]/70 mt-4 leading-relaxed">
                  {settings.address}
                </p>
              </div>
              <div className="space-y-2.5 text-sm">
                <h4 className="font-bold text-[#D4AF37] uppercase tracking-wider text-xs mb-3">Horarios y Cobertura</h4>
                <p className="flex items-start gap-2"><Clock className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" /> {settings.orderHours}</p>
                <p className="flex items-start gap-2"><Clock className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" /> {settings.deliveryHours}</p>
                <p className="flex items-start gap-2"><MapPin className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" /> {settings.coverageZones}</p>
              </div>
              <div className="space-y-3">
                <h4 className="font-bold text-[#D4AF37] uppercase tracking-wider text-xs mb-3">Canales de pedido</h4>
                <a
                  href={`https://wa.me/${settings.whatsappNumber.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#D4AF37] text-[#E5C787] hover:bg-[#D4AF37] hover:text-[#3D0808] text-sm font-semibold transition"
                >
                  <MessageCircle className="w-4 h-4" />
                  Escribir por WhatsApp
                </a>
                <p className="text-xs text-[#F7EFE2]/70">Instagram: {settings.instagram}</p>
              </div>
            </div>
            <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-10 pt-6 border-t border-[#C9A461]/20 flex flex-col sm:flex-row items-center justify-between text-xs text-[#F7EFE2]/60 gap-2">
              <p>© {new Date().getFullYear()} {settings.businessName}. Todos los derechos reservados.</p>
              <button onClick={() => setView('login')} className="hover:text-[#D4AF37] transition">
                Acceso Administrativo
              </button>
            </div>
          </section>
        </main>
      ) : (
        /* MENU & ORDERING VIEW */
        <PublicMenuView
          activeMenu={activeMenu}
          dishes={activeMenuDishes}
          addToCart={addToCart}
          cartCount={cartCount}
          cartTotal={cartTotal}
          openCart={() => { setCartOpen(true); setCheckoutStep('cart'); }}
          settings={settings}
        />
      )}

      {/* MOBILE BOTTOM NAV (Customer) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#3D0808] border-t border-[#C9A461]/30 flex items-center justify-around py-2 px-2 shadow-2xl">
        <button onClick={() => setView('home')} className={`flex flex-col items-center gap-0.5 text-[11px] ${view === 'home' ? 'text-[#D4AF37]' : 'text-[#F7EFE2]/75'}`}>
          <Home className="w-5 h-5" />
          <span>Inicio</span>
        </button>
        <button onClick={() => setView('menu')} className={`flex flex-col items-center gap-0.5 text-[11px] ${view === 'menu' ? 'text-[#D4AF37]' : 'text-[#F7EFE2]/75'}`}>
          <Utensils className="w-5 h-5" />
          <span>Menú</span>
        </button>
        <button onClick={() => { setCartOpen(true); setCheckoutStep('cart'); }} className="relative flex flex-col items-center gap-0.5 text-[11px] text-[#F7EFE2]/75">
          <ShoppingBag className="w-5 h-5" />
          {cartCount > 0 && (
            <span className="absolute -top-1 right-1 w-4 h-4 rounded-full bg-[#D4AF37] text-[#3D0808] text-[10px] font-bold flex items-center justify-center">
              {cartCount}
            </span>
          )}
          <span>Pedido</span>
        </button>
        <button onClick={() => setView(isAdminAuth ? 'admin' : 'login')} className="flex flex-col items-center gap-0.5 text-[11px] text-[#F7EFE2]/75">
          <Lock className="w-5 h-5" />
          <span>Admin</span>
        </button>
      </nav>

      {/* CART & CHECKOUT DRAWER */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setCartOpen(false)} />
          <div className="relative w-full max-w-md bg-[#FDF9F2] h-full shadow-2xl flex flex-col z-10 border-l border-[#C9A461]/40">
            <div className="bg-[#4E0D0D] text-[#F7EFE2] p-4 flex items-center justify-between border-b border-[#C9A461]/30">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="font-semibold text-lg" style={{ fontFamily: "'Playfair Display', serif" }}>
                  {checkoutStep === 'cart' && 'Tu Pedido'}
                  {checkoutStep === 'form' && 'Datos de Entrega'}
                  {checkoutStep === 'confirmed' && 'Pedido Registrado'}
                </h3>
              </div>
              <button onClick={() => setCartOpen(false)} className="p-1.5 rounded-full hover:bg-[#5C1111] text-[#E5C787]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {checkoutStep === 'cart' && (
                cart.length === 0 ? (
                  <div className="text-center py-16 space-y-3">
                    <ShoppingBag className="w-12 h-12 mx-auto text-[#C9A461]/50" />
                    <p className="text-stone-600 font-medium">Tu carrito está vacío</p>
                    <button
                      onClick={() => { setCartOpen(false); setView('menu'); }}
                      className="px-5 py-2 rounded-full bg-[#4E0D0D] text-[#E5C787] text-sm font-semibold"
                    >
                      Explorar menú de hoy
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {cart.map(item => (
                      <div key={item.dishId} className="bg-white rounded-xl p-3 border border-[#C9A461]/30 flex gap-3 shadow-xs">
                        <img src={item.image} alt={item.name} className="w-16 h-16 rounded-lg object-cover shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-bold text-sm text-[#3D0808] truncate">{item.name}</h4>
                            <button onClick={() => removeFromCart(item.dishId)} className="text-stone-400 hover:text-red-600">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <p className="text-xs font-semibold text-[#4E0D0D] mt-0.5">{formatCOP(item.price)} c/u</p>
                          {item.notes && <p className="text-[11px] text-stone-500 italic mt-0.5">Obs: {item.notes}</p>}
                          <div className="flex items-center justify-between mt-2">
                            <div className="flex items-center gap-2 border border-stone-200 rounded-full px-1 py-0.5">
                              <button onClick={() => updateCartQty(item.dishId, -1)} className="w-6 h-6 rounded-full hover:bg-stone-100 flex items-center justify-center"><Minus className="w-3 h-3" /></button>
                              <span className="text-xs font-bold w-4 text-center">{item.qty}</span>
                              <button onClick={() => updateCartQty(item.dishId, 1)} className="w-6 h-6 rounded-full hover:bg-stone-100 flex items-center justify-center"><Plus className="w-3 h-3" /></button>
                            </div>
                            <span className="text-sm font-bold text-[#3D0808]">{formatCOP(item.price * item.qty)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {checkoutStep === 'form' && (
                <form id="ata-checkout-form" onSubmit={handleConfirmOrder} className="space-y-4">
                  <div className="bg-[#EFE3CD]/70 border border-[#C9A461]/40 rounded-xl p-3 text-xs text-[#3D0808]">
                    No necesitas crear cuenta ni contraseña. Solo ingresa tus datos de entrega para continuar a WhatsApp.
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#3D0808] mb-1">Nombre completo *</label>
                    <input
                      required
                      type="text"
                      value={customerForm.name}
                      onChange={e => setCustomerForm({ ...customerForm, name: e.target.value })}
                      placeholder="Ej: María José Pérez"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#3D0808] mb-1">Número de teléfono *</label>
                    <input
                      required
                      type="tel"
                      value={customerForm.phone}
                      onChange={e => setCustomerForm({ ...customerForm, phone: e.target.value })}
                      placeholder="Ej: 300 123 4567"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#3D0808] mb-1">Dirección de entrega *</label>
                    <input
                      required
                      type="text"
                      value={customerForm.address}
                      onChange={e => setCustomerForm({ ...customerForm, address: e.target.value })}
                      placeholder="Ej: Calle 12 # 8-45, Apto 201"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#3D0808] mb-1">Observaciones adicionales (opcional)</label>
                    <textarea
                      rows={3}
                      value={customerForm.notes}
                      onChange={e => setCustomerForm({ ...customerForm, notes: e.target.value })}
                      placeholder="Ej: sin cebolla, pagaré con billete de $50.000..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D]"
                    />
                  </div>
                </form>
              )}

              {checkoutStep === 'confirmed' && lastOrder && (
                <div className="space-y-4 text-center py-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-xl font-bold text-[#3D0808]">¡Pedido {lastOrder.id} listo!</h4>
                    <p className="text-xs text-stone-600 mt-1">
                      Estado actual: <strong>Pendiente de confirmación</strong>
                    </p>
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 text-left leading-relaxed">
                    <strong>Importante:</strong> abrir WhatsApp no significa que tu pedido haya sido enviado ni confirmado automáticamente. Nuestro equipo lo verificará en cuanto recibamos tu mensaje.
                  </div>
                  <a
                    href={lastOrder.waUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full py-3.5 rounded-full bg-[#25D366] hover:bg-[#1ebd5b] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition"
                  >
                    <MessageCircle className="w-5 h-5" />
                    Enviar pedido por WhatsApp
                  </a>
                  <button
                    onClick={() => { setCartOpen(false); setCheckoutStep('cart'); }}
                    className="text-xs text-[#4E0D0D] font-semibold underline"
                  >
                    Volver al menú
                  </button>
                </div>
              )}
            </div>

            {checkoutStep !== 'confirmed' && cart.length > 0 && (
              <div className="p-4 border-t border-[#C9A461]/30 bg-white space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-stone-600">Subtotal ({cartCount} {cartCount === 1 ? 'plato' : 'platos'})</span>
                  <span className="font-bold text-lg text-[#3D0808]">{formatCOP(cartTotal)}</span>
                </div>
                {checkoutStep === 'cart' ? (
                  <button
                    onClick={() => setCheckoutStep('form')}
                    className="w-full py-3 rounded-full bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] font-bold text-sm transition shadow-md"
                  >
                    Continuar con datos de entrega
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCheckoutStep('cart')}
                      className="px-4 py-3 rounded-full border border-stone-300 text-stone-700 text-sm font-medium"
                    >
                      Volver
                    </button>
                    <button
                      type="submit"
                      form="ata-checkout-form"
                      className="flex-1 py-3 rounded-full bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] font-bold text-sm transition shadow-md"
                    >
                      Finalizar y generar WhatsApp
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// --- TOAST BANNER ---
function ToastBanner({ toast }) {
  return (
    <div className={`fixed top-5 right-5 z-[100] px-4 py-3 rounded-xl shadow-xl border text-sm font-semibold flex items-center gap-2 ${
      toast.type === 'error'
        ? 'bg-red-950 text-red-100 border-red-700'
        : 'bg-[#3D0808] text-[#E5C787] border-[#D4AF37]'
    }`}>
      {toast.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4 text-[#D4AF37]" />}
      {toast.msg}
    </div>
  );
}

// --- PUBLIC MENU VIEW ---
function PublicMenuView({ activeMenu, dishes, addToCart, cartCount, cartTotal, openCart, settings }) {
  const [dishNotes, setDishNotes] = useState({});
  const [dishQty, setDishQty] = useState({});

  const regulars = dishes.filter(d => !d.isSpecial);
  const specials = dishes.filter(d => d.isSpecial);

  const renderCard = (dish) => {
    const qty = dishQty[dish.id] || 1;
    const notes = dishNotes[dish.id] || '';
    const soldOut = dish.available <= 0;

    return (
      <article
        key={dish.id}
        className="bg-[#FDF9F2] rounded-2xl overflow-hidden border border-[#C9A461]/40 shadow-sm flex flex-col"
      >
        <div className="relative aspect-[16/10] bg-stone-200 overflow-hidden">
          <img
            src={getDishImage(dish)}
            alt={dish.name}
            className="w-full h-full object-cover"
            style={{ objectPosition: dish.objectPosition || 'center' }}
          />
          <div className="absolute top-3 right-3 px-3 py-1 rounded-full bg-[#4E0D0D] text-[#E5C787] font-bold text-xs shadow">
            {formatCOP(dish.price)}
          </div>
          {dish.isSpecial && (
            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#D4AF37] text-[#3D0808] font-bold text-[11px] shadow">
              Especial
            </div>
          )}
        </div>
        <div className="p-4 sm:p-5 flex-1 flex flex-col">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-lg font-semibold text-[#3D0808]" style={{ fontFamily: "'Playfair Display', serif" }}>
              {dish.name}
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-[#2B1410]/75 mt-1 flex-1 leading-relaxed">{dish.description}</p>
          <p className={`text-xs font-semibold mt-2 ${soldOut ? 'text-red-600' : dish.available <= dish.minStock ? 'text-amber-700' : 'text-emerald-700'}`}>
            {soldOut ? 'Agotado por hoy' : dish.available <= dish.minStock ? `Disponibilidad limitada · ${dish.available} porciones` : `${dish.available} porciones disponibles`}
          </p>

          <input
            type="text"
            value={notes}
            onChange={e => setDishNotes({ ...dishNotes, [dish.id]: e.target.value })}
            placeholder="Observación (ej: sin ensalada)"
            disabled={soldOut}
            className="mt-3 w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs focus:outline-none focus:border-[#4E0D0D] disabled:bg-stone-100"
          />

          <div className="mt-3 flex items-center gap-2">
            <div className="flex items-center border border-[#C9A461]/50 rounded-full bg-white px-1 py-1">
              <button
                type="button"
                disabled={soldOut}
                onClick={() => setDishQty({ ...dishQty, [dish.id]: Math.max(1, qty - 1) })}
                className="w-7 h-7 rounded-full hover:bg-stone-100 flex items-center justify-center"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-6 text-center text-xs font-bold">{qty}</span>
              <button
                type="button"
                disabled={soldOut}
                onClick={() => setDishQty({ ...dishQty, [dish.id]: Math.min(dish.available || 1, qty + 1) })}
                className="w-7 h-7 rounded-full hover:bg-stone-100 flex items-center justify-center"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              disabled={soldOut}
              onClick={() => {
                addToCart(dish, qty, notes);
                setDishQty({ ...dishQty, [dish.id]: 1 });
                setDishNotes({ ...dishNotes, [dish.id]: '' });
              }}
              className="flex-1 py-2.5 rounded-full bg-[#4E0D0D] hover:bg-[#3D0808] disabled:bg-stone-300 text-[#E5C787] disabled:text-stone-500 font-semibold text-xs sm:text-sm transition"
            >
              {soldOut ? 'Agotado' : 'Agregar'}
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
      <div className="bg-gradient-to-r from-[#3D0808] to-[#5C1111] text-[#F7EFE2] rounded-3xl p-6 sm:p-10 mb-8 border border-[#C9A461]/40 shadow-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            {activeMenu ? `Menú Autorizado • v${activeMenu.version}` : 'Sin menú activo'}
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold text-[#F7EFE2] mt-1" style={{ fontFamily: "'Playfair Display', serif" }}>
            {activeMenu ? activeMenu.title : 'Menú del día'}
          </h1>
          <p className="text-sm text-[#E5C787] mt-1">
            {activeMenu ? formatDateReadable(activeMenu.date) : settings.orderHours}
          </p>
          {activeMenu?.notes && <p className="text-xs text-[#F7EFE2]/80 mt-2">{activeMenu.notes}</p>}
        </div>
        {cartCount > 0 && (
          <button
            onClick={openCart}
            className="px-6 py-3 rounded-full bg-[#D4AF37] text-[#3D0808] font-bold text-sm flex items-center gap-2 shadow-lg shrink-0 self-start md:self-center"
          >
            <ShoppingBag className="w-4 h-4" />
            Ver pedido ({cartCount}) • {formatCOP(cartTotal)}
          </button>
        )}
      </div>

      {!activeMenu ? (
        <div className="bg-[#FDF9F2] rounded-2xl border border-[#C9A461]/40 p-12 text-center">
          <Utensils className="w-10 h-10 mx-auto text-[#C9A461] mb-3" />
          <h2 className="text-xl font-bold text-[#3D0808]">No hay un menú publicado en este momento</h2>
          <p className="text-sm text-stone-600 mt-1">Vuelve pronto o escríbenos por WhatsApp para consultar disponibilidad.</p>
        </div>
      ) : (
        <div className="space-y-12">
          <section>
            <h2 className="text-2xl font-semibold text-[#4E0D0D] mb-5" style={{ fontFamily: "'Playfair Display', serif" }}>
              Almuerzos del día
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {regulars.map(renderCard)}
            </div>
          </section>

          {specials.length > 0 && (
            <section>
              <h2 className="text-2xl font-semibold text-[#4E0D0D] mb-5" style={{ fontFamily: "'Playfair Display', serif" }}>
                Especiales y bebidas
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {specials.map(renderCard)}
              </div>
            </section>
          )}
        </div>
      )}
    </main>
  );
}

// --- ADMIN LOGIN SCREEN ---
function AdminLoginScreen({ settings, onBack, onSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError('Por favor ingresa usuario y contraseña.');
      return;
    }
    if (email.trim().toLowerCase() === 'admin@atacocina.com' && password === 'ata2026') {
      setError('');
      onSuccess();
    } else {
      setError('Credenciales incorrectas. Usa admin@atacocina.com / ata2026');
    }
  };

  return (
    <div
      className="min-h-screen bg-gradient-to-br from-[#3D0808] via-[#4E0D0D] to-[#2B0606] flex items-center justify-center p-4"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      <div className="w-full max-w-md bg-[#FDF9F2] rounded-3xl shadow-2xl border border-[#C9A461]/50 p-6 sm:p-8">
        <div className="text-center mb-6">
          <h1 className="text-4xl font-semibold text-[#4E0D0D]" style={{ fontFamily: "'Playfair Display', serif" }}>
            ATA
          </h1>
          <p className="text-xs uppercase tracking-[0.25em] text-[#C9A461] font-semibold">Cocina Oculta</p>
          <p className="text-sm text-stone-600 mt-3">Acceso exclusivo para administradores</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-[#3D0808] mb-1">Correo o usuario</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="admin@atacocina.com"
              className="w-full px-4 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#3D0808] mb-1">Contraseña</label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-4 py-2.5 pr-10 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D]"
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-[#4E0D0D]"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-full bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] font-bold text-sm transition shadow-md"
          >
            Iniciar sesión
          </button>
        </form>

        <div className="mt-5 p-3 rounded-xl bg-[#EFE3CD] border border-[#C9A461]/40 text-xs text-[#3D0808] text-center">
          <p className="font-semibold">Credenciales de demostración:</p>
          <p className="mt-0.5 font-mono">admin@atacocina.com / ata2026</p>
        </div>

        <button
          onClick={onBack}
          className="mt-5 w-full text-center text-xs font-semibold text-[#4E0D0D] hover:underline"
        >
          ← Volver al sitio público
        </button>
      </div>
    </div>
  );
}

// ==========================================
// ADMIN MODULE 1: DASHBOARD (RESUMEN)
// ==========================================
function AdminDashboard({ orders, catalog, activeMenu, setAdminTab }) {
  const delivered = orders.filter(o => o.status === 'Entregado');
  const pending = orders.filter(o => o.status === 'Pendiente de confirmación');
  const salesTotal = delivered.reduce((s, o) => s + o.total, 0);
  const availablePortions = catalog.reduce((s, d) => s + d.available, 0);

  const chartData = [
    { name: 'Lun', ventas: 320000 },
    { name: 'Mar', ventas: 410000 },
    { name: 'Mié', ventas: 380000 },
    { name: 'Jue', ventas: 495000 },
    { name: 'Vie', ventas: 620000 },
    { name: 'Hoy', ventas: salesTotal }
  ];

  const topDishes = [...catalog].sort((a, b) => b.sold - a.sold).slice(0, 4);

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard title="Ventas del día (Entregados)" value={formatCOP(salesTotal)} subtitle={`${delivered.length} pedidos entregados`} accent />
        <KpiCard title="Pedidos recibidos" value={orders.length} subtitle="Total registrados" />
        <KpiCard title="Pedidos pendientes" value={pending.length} subtitle="Por confirmar" warn={pending.length > 0} />
        <KpiCard title="Porciones disponibles" value={availablePortions} subtitle={`${catalog.filter(d => d.available <= d.minStock).length} platos stock bajo`} />
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#4E0D0D] text-[#D4AF37] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#3D0808]">
              {activeMenu ? `Menú activo: ${activeMenu.title} (v${activeMenu.version})` : 'No hay menú publicado'}
            </p>
            <p className="text-xs text-stone-500">
              {activeMenu ? `Autorizado para clientes y exportación oficial.` : 'Autoriza y publica un menú para recibir pedidos.'}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setAdminTab('menus')} className="px-4 py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:bg-stone-50">
            Gestionar menús
          </button>
          <button onClick={() => setAdminTab('exportaciones')} className="px-4 py-2 rounded-xl bg-[#4E0D0D] text-[#E5C787] text-xs font-semibold hover:bg-[#3D0808]">
            Exportar menú PNG
          </button>
        </div>
      </div>

      {/* Chart & Top Dishes */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-stone-200 p-5">
          <h3 className="font-bold text-[#3D0808] mb-4">Ingresos por ventas realizadas (COP)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `$${v / 1000}k`} />
                <Tooltip formatter={(val) => formatCOP(val)} />
                <Bar dataKey="ventas" fill="#4E0D0D" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <h3 className="font-bold text-[#3D0808] mb-4">Platos más vendidos</h3>
          <div className="space-y-3">
            {topDishes.map(dish => (
              <div key={dish.id} className="flex items-center gap-3">
                <img src={getDishImage(dish)} alt={dish.name} className="w-11 h-11 rounded-lg object-cover" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#3D0808] truncate">{dish.name}</p>
                  <p className="text-xs text-stone-500">{dish.sold} vendidos • {dish.available} disp.</p>
                </div>
                <span className="text-xs font-bold text-[#4E0D0D]">{formatCOP(dish.price)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ title, value, subtitle, accent, warn }) {
  return (
    <div className={`rounded-2xl p-4 sm:p-5 border ${accent ? 'bg-[#4E0D0D] text-[#F7EFE2] border-[#C9A461]/40' : 'bg-white border-stone-200 text-[#2B1410]'}`}>
      <p className={`text-xs font-medium ${accent ? 'text-[#E5C787]' : 'text-stone-500'}`}>{title}</p>
      <p className={`text-2xl sm:text-3xl font-bold mt-1 ${warn ? 'text-amber-600' : ''}`}>{value}</p>
      <p className={`text-[11px] mt-1 ${accent ? 'text-[#F7EFE2]/70' : 'text-stone-400'}`}>{subtitle}</p>
    </div>
  );
}

// ==========================================
// ADMIN MODULE 2: GESTIÓN DE MENÚS
// ==========================================
function AdminMenus({ menus, catalog, saveMenu, requestApproval, publishMenu, rejectMenu, cancelSchedule, retireMenu, deleteMenu, getDeleteBlockReason, showToast, setAdminTab }) {
  const emptyForm = { title: '', date: todayISO(), notes: '', items: [] };
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [confirmAction, setConfirmAction] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const startEdit = (menu) => {
    setEditingId(menu.id);
    setForm({ title: menu.title, date: menu.date, notes: menu.notes || '', items: structuredClone(menu.items || []) });
    setCreating(true);
  };

  const handleSave = (event) => {
    event.preventDefault();
    if (!editingId && menus.some(menu => menu.date === form.date)) {
      showToast('Ya existe un menú para esta fecha. Edita el menú existente.', 'error');
      return;
    }
    if (saveMenu(form, editingId)) {
      setCreating(false);
      setEditingId(null);
      setForm({ ...emptyForm, date: todayISO() });
    }
  };

  const toggleDish = (dish) => {
    setForm((previous) => {
      const existing = previous.items.find((item) => item.dishId === dish.id);
      return {
        ...previous,
        items: existing
          ? previous.items.filter((item) => item.dishId !== dish.id)
          : [...previous.items, { dishId: dish.id, name: dish.name, description: dish.description, price: dish.price, isSpecial: dish.isSpecial, active: dish.active, menuAvailable: true, image: getDishImage(dish), objectPosition: dish.objectPosition }]
      };
    });
  };

  const updateItem = (dishId, field, value) => setForm((previous) => ({
    ...previous,
    items: previous.items.map((item) => item.dishId === dishId ? { ...item, [field]: value } : item)
  }));

  const groupedMenus = Object.values(menus.reduce((groups, menu) => {
    const key = menu.menuDateId || menu.dateKey || `ata-menu:${menu.date}`;
    (groups[key] ||= []).push(menu);
    return groups;
  }, {})).map(group => group.sort((a, b) => (Number(b.version) || 1) - (Number(a.version) || 1)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-stone-600">
            Solo un menú <strong>Autorizado y Publicado</strong> aparece en el sitio del cliente y habilita la exportación oficial.
          </p>
        </div>
        <button
          onClick={() => {
            setCreating(!creating);
            setEditingId(null);
            setForm({ ...emptyForm, date: todayISO() });
          }}
          className="px-4 py-2.5 rounded-xl bg-[#4E0D0D] text-[#E5C787] text-sm font-semibold flex items-center gap-2 hover:bg-[#3D0808]"
        >
          <Plus className="w-4 h-4" />
          {creating ? 'Cancelar' : 'Nuevo menú'}
        </button>
      </div>

      {creating && (
        <form onSubmit={handleSave} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
          <h3 className="font-bold text-[#3D0808]">{editingId ? 'Editar menú — se guardará como nueva versión si ya fue publicado' : 'Crear nuevo menú'}</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold mb-1">Título del menú</label>
              <input
                required
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                placeholder="Ej: Menú Martes Casero"
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Fecha de vigencia</label>
              <input
                type="date"
                value={form.date}
                disabled={Boolean(editingId)}
                onChange={e => setForm({ ...form, date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm disabled:bg-stone-100 disabled:text-stone-500"
              />
              {editingId && <p className="mt-1 text-[11px] text-stone-500">La fecha define la identidad del menú y se conserva entre versiones.</p>}
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Descripción del menú</label>
            <textarea
              value={form.notes}
              onChange={e => setForm({ ...form, notes: e.target.value })}
              placeholder="Ej: Incluye sopa del día hasta agotar existencias"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm resize-y"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-2">Platos del menú ({form.items.length})</label>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {catalog.map(dish => {
                const selected = form.items.some(item => item.dishId === dish.id);
                return (
                  <button
                    key={dish.id}
                    type="button"
                    onClick={() => toggleDish(dish)}
                    className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition ${
                      selected ? 'border-[#4E0D0D] bg-[#4E0D0D]/5' : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <img src={getDishImage(dish)} alt={dish.name} className="w-10 h-10 rounded-lg object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">{dish.name}</p>
                      <p className="text-[11px] text-stone-500">{formatCOP(dish.price)}</p>
                    </div>
                    {selected && <CheckCircle2 className="w-4 h-4 text-[#4E0D0D] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
          {form.items.length > 0 && (
            <div className="space-y-3">
              {form.items.map(item => (
                <div key={item.dishId} className="grid sm:grid-cols-[1fr_140px] gap-3 rounded-xl border border-stone-200 bg-[#FDF9F2] p-3">
                  <label className="text-xs font-semibold text-stone-700">
                    {item.name} · descripción publicada
                    <textarea value={item.description} onChange={event => updateItem(item.dishId, 'description', event.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 font-normal" />
                  </label>
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-stone-700">Precio COP
                      <input type="number" min="0" step="100" value={item.price} onChange={event => updateItem(item.dishId, 'price', Number(event.target.value))} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm" />
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-stone-700">
                      <input type="checkbox" checked={item.menuAvailable} onChange={event => updateItem(item.dishId, 'menuAvailable', event.target.checked)} /> Disponible en este menú
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#4E0D0D] text-[#E5C787] text-sm font-semibold">
              Guardar borrador
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4">
        {groupedMenus.map(group => {
          const live = group.find(menu => menu.status === 'Publicado');
          const candidate = group.find(menu => ['Borrador', 'Pendiente de autorización', 'Rechazado', 'Aprobado y programado'].includes(menu.status));
          return <section key={group[0].menuDateId || group[0].dateKey || group[0].date} className="overflow-hidden rounded-2xl border border-[#C9A461]/40 bg-[#F8F2E8]">
          <header className="flex flex-col gap-1 border-b border-[#C9A461]/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <h3 className="font-bold text-[#3D0808]">Jornada · {formatDateReadable(group[0].date)}</h3>
            <div className="flex flex-wrap gap-2 text-xs">{live && <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">Vigente v{live.version}</span>}{candidate && <span className="rounded-full bg-violet-100 px-2.5 py-1 font-semibold text-violet-800">Última versión v{candidate.version} · {candidate.status}</span>}{!live && !candidate && <span className="text-stone-500">Solo historial</span>}</div>
          </header>
          <div className="grid gap-3 p-3 sm:p-4">{group.map(menu => (
          <div key={menu.id} className="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-[#3D0808] text-base">{formatDateReadable(menu.date)}</h3>
                <StatusBadge status={menu.status} />
                <span className="text-xs px-2 py-0.5 rounded bg-stone-100 text-stone-600 font-mono">v{menu.version}</span>
              </div>
              <p className="text-sm font-semibold text-stone-700">{menu.title}</p>
              <p className="text-xs text-stone-500">
                {formatDateReadable(menu.date)} • {(menu.items || []).length} platos • Identidad {menu.menuDateId || menu.dateKey || `ata-menu:${menu.date}`}
              </p>
              <p className="text-xs text-stone-500">{menu.notes || 'Sin descripción'}</p>
              {menu.requestedAt && <p className="text-xs text-blue-700">Solicitud enviada: {new Date(menu.requestedAt).toLocaleString('es-CO')}</p>}
              {menu.authorized && (
                <p className="text-xs text-emerald-700 font-medium flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Autorizado oficialmente para publicación y exportación PNG
                </p>
              )}
              {menu.authorizationRequests?.some(request => request.status === 'Pendiente') && <p className="text-xs text-violet-700 font-medium">Existe una solicitud de autorización pendiente</p>}
              {menu.status === 'Publicado' && <p className="text-xs text-emerald-700 font-medium">Versión vigente para esta jornada</p>}
              {menu.status === 'Aprobado y programado' && <p className="text-xs text-blue-700 font-medium">Se activa al consultar la aplicación en su fecha · no corre con el navegador cerrado</p>}
              {(menu.history || []).length > 0 && <details className="pt-1 text-xs text-stone-600"><summary className="cursor-pointer font-semibold">Historial de versión ({menu.history.length})</summary><ul className="mt-2 space-y-1">{menu.history.slice().reverse().map((entry, index) => <li key={`${entry.at}-${index}`}>{entry.type} · {new Date(entry.at).toLocaleString('es-CO')}{entry.reason ? ` · ${entry.reason}` : ''}</li>)}</ul></details>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {['Borrador', 'Rechazado', 'Aprobado y programado'].includes(menu.status) && (
                <button onClick={() => startEdit(menu)} className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 text-xs font-semibold flex items-center gap-1.5">
                  <FileText className="w-4 h-4" /> Editar menú
                </button>
              )}
              {menu.status === 'Borrador' && (
                <button onClick={() => requestApproval(menu.id)} className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> Solicitar autorización
                </button>
              )}
              {menu.status === 'Pendiente de autorización' && (
                <>
                <button onClick={() => startEdit(menu)} className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 text-xs font-semibold flex items-center gap-1.5"><FileText className="w-4 h-4" /> Editar menú</button>
                <button onClick={() => publishMenu(menu.id)} className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> {menu.date > todayISO() ? 'Autorizar y programar' : 'Autorizar y publicar'}
                </button>
                <button onClick={() => { setRejectTarget(menu); setRejectReason(''); }} className="px-4 py-2 rounded-xl border border-red-300 text-red-700 text-xs font-semibold">Rechazar</button>
                </>
              )}
              {menu.status === 'Borrador' && <button onClick={() => setConfirmAction({ menu, kind: 'delete' })} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Eliminar menú</button>}
              {menu.status === 'Pendiente de autorización' && <button onClick={() => setConfirmAction({ menu, kind: 'delete' })} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Retirar solicitud y eliminar</button>}
              {menu.status === 'Rechazado' && <button onClick={() => setConfirmAction({ menu, kind: 'delete' })} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Eliminar menú</button>}
              {menu.status === 'Aprobado y programado' && <button onClick={() => setConfirmAction({ menu, kind: 'cancel' })} className="px-4 py-2 rounded-xl border border-amber-300 text-amber-800 text-xs font-semibold">Cancelar programación</button>}
              {menu.status === 'Publicado' && <button onClick={() => setConfirmAction({ menu, kind: 'retire' })} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold">Retirar publicación</button>}
              {menu.status === 'Publicado' && (
                <>
                  <button onClick={() => startEdit(menu)} className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 text-xs font-semibold flex items-center gap-1.5">
                    <FileText className="w-4 h-4" /> Editar menú
                  </button>
                <button
                  onClick={() => setAdminTab('exportaciones')}
                  className="px-4 py-2 rounded-xl bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  Exportar menú como imagen
                </button>
                </>
              )}
            </div>
          </div>
          ))}</div>
        </section>;
        })}
      </div>
      {confirmAction && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="menu-confirm-title"><div className="w-full max-w-md rounded-2xl bg-[#FDF9F2] p-5 shadow-2xl"><h3 id="menu-confirm-title" className="text-lg font-bold text-[#3D0808]">{confirmAction.kind === 'delete' ? 'Confirmar eliminación' : confirmAction.kind === 'cancel' ? 'Cancelar programación' : 'Retirar publicación'}</h3><p className="mt-2 text-sm text-stone-700"><strong>{formatDateReadable(confirmAction.menu.date)} · {confirmAction.menu.title}</strong></p><p className="mt-2 text-sm text-stone-600">{confirmAction.kind === 'delete' ? (getDeleteBlockReason(confirmAction.menu.id) || 'Se eliminará este registro. No se borrarán pedidos, inventario ni movimientos.') : 'Se conservará la versión y su historial.'}</p><div className="mt-5 flex flex-wrap justify-end gap-2"><button onClick={() => setConfirmAction(null)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">Volver</button><button disabled={confirmAction.kind === 'delete' && Boolean(getDeleteBlockReason(confirmAction.menu.id))} onClick={() => { const { menu, kind } = confirmAction; const ok = kind === 'delete' ? deleteMenu(menu.id) : kind === 'cancel' ? cancelSchedule(menu.id) : retireMenu(menu.id); if (ok) setConfirmAction(null); }} className="min-h-11 rounded-xl bg-[#4E0D0D] px-4 text-sm font-semibold text-[#E5C787] disabled:opacity-40">Confirmar</button></div></div></div>}
      {rejectTarget && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="menu-reject-title"><form onSubmit={(event) => { event.preventDefault(); if (rejectMenu(rejectTarget.id, rejectReason)) setRejectTarget(null); }} className="w-full max-w-md rounded-2xl bg-[#FDF9F2] p-5 shadow-2xl"><h3 id="menu-reject-title" className="text-lg font-bold text-[#3D0808]">Rechazar solicitud</h3><p className="mt-2 text-sm text-stone-700">{formatDateReadable(rejectTarget.date)} · {rejectTarget.title}</p><label className="mt-4 block text-sm font-semibold">Motivo obligatorio<textarea required minLength={3} value={rejectReason} onChange={event => setRejectReason(event.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-3" /></label><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setRejectTarget(null)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">Volver</button><button type="submit" className="min-h-11 rounded-xl bg-red-700 px-4 text-sm font-semibold text-white">Rechazar menú</button></div></form></div>}
    </div>
  );
}

// ==========================================
// ADMIN MODULE 3: CATÁLOGO DE PLATOS (REAL DEVICE UPLOAD)
// ==========================================
function AdminCatalog({ catalog, saveDish, showToast }) {
  const [editingId, setEditingId] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);

  const emptyForm = {
    name: '', description: '', price: 22000, active: true, isSpecial: false,
    uploadedImage: null, objectPosition: 'center'
  };
  const [form, setForm] = useState(emptyForm);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    const valid = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!valid.includes(file.type)) {
      setUploadError('Formato no válido. Usa JPG, JPEG, PNG o WEBP.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setUploadError('La imagen es muy pesada (máximo 4 MB para almacenamiento local).');
      return;
    }
    setUploading(true);
    const reader = new FileReader();
    reader.onload = () => {
      setForm(prev => ({ ...prev, uploadedImage: reader.result }));
      setUploading(false);
      showToast('Fotografía cargada y lista para guardar.');
    };
    reader.onerror = () => {
      setUploadError('Error al leer el archivo.');
      setUploading(false);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('El nombre del plato es obligatorio.', 'error');
      return;
    }
    if (editingId) {
      if (!saveDish({ ...form, price: Number(form.price) }, editingId)) return;
    } else {
      const newDish = {
        id: `dish-${Date.now()}`,
        ...form,
        price: Number(form.price),
        available: 0,
        prepared: 0,
        reserved: 0,
        sold: 0,
        waste: 0,
        minStock: 5,
        demoImage: 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=900&q=80'
      };
      if (!saveDish(newDish, null)) return;
    }
    setForm(emptyForm);
    setEditingId(null);
  };

  const startEdit = (dish) => {
    setEditingId(dish.id);
    setForm({
      name: dish.name,
      description: dish.description,
      price: dish.price,
      active: dish.active,
      isSpecial: dish.isSpecial,
      uploadedImage: dish.uploadedImage || null,
      objectPosition: dish.objectPosition || 'center'
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Form */}
      <form onSubmit={handleSave} className="lg:col-span-5 bg-white rounded-2xl border border-stone-200 p-5 space-y-4 h-fit">
        <h3 className="font-bold text-[#3D0808] text-lg">
          {editingId ? 'Editar plato' : 'Registrar nuevo plato'}
        </h3>

        {/* 1. Fotografía del plato */}
        <div>
          <label className="block text-xs font-bold text-[#3D0808] mb-2">1. Fotografía del plato</label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <div className="rounded-xl border-2 border-dashed border-[#C9A461]/60 bg-[#FDF9F2] p-3 text-center space-y-3">
            {form.uploadedImage ? (
              <div className="space-y-2">
                <div className="aspect-[16/10] rounded-lg overflow-hidden bg-stone-200">
                  <img
                    src={form.uploadedImage}
                    alt="Vista previa"
                    className="w-full h-full object-cover"
                    style={{ objectPosition: form.objectPosition }}
                  />
                </div>
                <div className="flex items-center justify-center gap-2 text-xs">
                  <span className="text-stone-500">Encuadre:</span>
                  {['top', 'center', 'bottom'].map(pos => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setForm(prev => ({ ...prev, objectPosition: pos }))}
                      className={`px-2 py-0.5 rounded border ${form.objectPosition === pos ? 'bg-[#4E0D0D] text-[#E5C787] border-[#4E0D0D]' : 'bg-white border-stone-300'}`}
                    >
                      {pos === 'top' ? 'Arriba' : pos === 'center' ? 'Centro' : 'Abajo'}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2 justify-center">
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold">
                    Reemplazar
                  </button>
                  <button type="button" onClick={() => setForm(prev => ({ ...prev, uploadedImage: null }))} className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-semibold">
                    Eliminar
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-4 space-y-2">
                <ImageIcon className="w-8 h-8 mx-auto text-[#C9A461]" />
                <p className="text-xs text-stone-600">JPG, JPEG, PNG o WEBP desde tu celular o computador</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4E0D0D] text-[#E5C787] text-xs font-semibold"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Cargando...' : 'Subir fotografía'}
                </button>
              </div>
            )}
            {uploadError && <p className="text-xs text-red-600 font-medium">{uploadError}</p>}
          </div>
        </div>

        {/* 2. Nombre */}
        <div>
          <label className="block text-xs font-bold text-[#3D0808] mb-1">2. Nombre del plato *</label>
          <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm" placeholder="Ej: Pollo Mediterráneo" />
        </div>

        {/* 3. Descripción */}
        <div>
          <label className="block text-xs font-bold text-[#3D0808] mb-1">3. Descripción</label>
          <textarea rows={2} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm" />
        </div>

        {/* 4. Precio */}
        <div className="grid grid-cols-1 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#3D0808] mb-1">4. Precio (COP)</label>
            <input type="number" min="0" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm" />
          </div>
          <p className="rounded-xl bg-[#FDF9F2] border border-[#C9A461]/40 p-3 text-xs text-stone-600">Las cantidades se gestionan por fecha en Inventario del Día, después de aprobar el menú correspondiente.</p>
        </div>

        {/* 5. Disponibilidad */}
        <div className="flex items-center gap-4 text-xs font-semibold">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.active} onChange={e => setForm({ ...form, active: e.target.checked })} className="rounded" />
            5. Activo / Disponible
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.isSpecial} onChange={e => setForm({ ...form, isSpecial: e.target.checked })} className="rounded" />
            Especial / Bebida
          </label>
        </div>

        {/* 7. Guardar */}
        <div className="flex gap-2">
          <button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] font-bold text-sm">
            7. {editingId ? 'Actualizar plato' : 'Guardar plato'}
          </button>
          {editingId && (
            <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); }} className="px-4 py-2.5 rounded-xl border border-stone-300 text-sm">
              Cancelar
            </button>
          )}
        </div>
      </form>

      {/* Catalog List */}
      <div className="lg:col-span-7 space-y-3">
        {catalog.map(dish => (
          <div key={dish.id} className="bg-white rounded-2xl border border-stone-200 p-4 flex gap-4 items-center">
            <div className="w-20 h-20 rounded-xl overflow-hidden bg-stone-100 shrink-0">
              <img
                src={getDishImage(dish)}
                alt={dish.name}
                className="w-full h-full object-cover"
                style={{ objectPosition: dish.objectPosition || 'center' }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-bold text-[#3D0808]">{dish.name}</h4>
                <span className="text-xs font-bold text-[#4E0D0D]">{formatCOP(dish.price)}</span>
                {dish.uploadedImage && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                    Foto propia
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 mt-0.5 line-clamp-2">{dish.description}</p>
              <p className="text-[11px] text-stone-400 mt-1">
                {dish.active ? 'Activo' : 'Inactivo'} • Stock por jornada
              </p>
            </div>
            <button onClick={() => startEdit(dish)} className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold hover:bg-stone-50 shrink-0">
              Editar
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ==========================================
// ADMIN MODULE 4: GESTIÓN DE PEDIDOS
// ==========================================
function AdminOrders({ orders, catalog, updateOrderStatus, saveOrder, cancelDelivery }) {
  const [filterStatus, setFilterStatus] = useState('Todos');
  const [editing, setEditing] = useState(null);
  const [deliveryToCancel, setDeliveryToCancel] = useState(null);
  const [deliveryReason, setDeliveryReason] = useState('');
  const [addingDishId, setAddingDishId] = useState('');
  const statuses = ['Todos', 'Pendiente de confirmación', 'Confirmado', 'En preparación', 'Entregado', 'Cancelado'];

  const filtered = filterStatus === 'Todos' ? orders : orders.filter(o => o.status === filterStatus);

  const startEdit = (order) => {
    setEditing(structuredClone(order));
    setAddingDishId(catalog.find((dish) => dish.active && dish.available > 0)?.id || '');
  };

  const updateItem = (index, field, value) => setEditing((current) => ({
    ...current,
    items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value, subtotal: field === 'qty' ? item.price * Number(value) : item.subtotal } : item)
  }));

  const addDish = () => {
    const dish = catalog.find((item) => item.id === addingDishId);
    if (!dish) return;
    const existingIndex = editing.items.findIndex((item) => item.dishId === dish.id);
    if (existingIndex >= 0) {
      updateItem(existingIndex, 'qty', editing.items[existingIndex].qty + 1);
      return;
    }
    setEditing((current) => ({ ...current, items: [...current.items, { dishId: dish.id, name: dish.name, price: dish.price, unitPrice: dish.price, qty: 1, subtotal: dish.price, notes: '' }] }));
  };

  const submitEdit = (event) => {
    event.preventDefault();
    const saved = saveOrder(editing.id, editing);
    if (saved) setEditing(null);
  };

  const submitDeliveryCancellation = (event) => {
    event.preventDefault();
    if (!deliveryReason.trim()) return;
    const saved = cancelDelivery(deliveryToCancel.id, deliveryReason.trim());
    if (saved) {
      setDeliveryToCancel(null);
      setDeliveryReason('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {statuses.map(st => (
          <button
            key={st}
            onClick={() => setFilterStatus(st)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
              filterStatus === st ? 'bg-[#4E0D0D] text-[#E5C787] border-[#4E0D0D]' : 'bg-white text-stone-600 border-stone-300 hover:bg-stone-50'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map(order => (
          <div key={order.id} className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-sm text-[#3D0808]">{order.id}</span>
                <StatusBadge status={order.status} />
              </div>
              <span className="text-base font-bold text-[#4E0D0D]">{formatCOP(order.total)}</span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs text-stone-600">
              <div>
                <p><strong>Cliente:</strong> {order.customerName}</p>
                <p><strong>Tel:</strong> {order.phone}</p>
                <p><strong>Dirección:</strong> {order.address}</p>
                {order.notes && <p className="italic text-amber-800 mt-0.5">Obs: {order.notes}</p>}
              </div>
              <div>
                <p className="font-semibold text-stone-700 mb-1">Productos:</p>
                {order.items.map((it, idx) => (
                  <p key={idx}>• {it.qty}x {it.name} ({formatCOP(it.price * it.qty)})</p>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-stone-100 flex flex-wrap items-center gap-2">
              {order.status === 'Entregado' ? (
                <button onClick={() => { setDeliveryToCancel(order); setDeliveryReason(''); }} className="min-h-10 px-4 py-2 rounded-lg border border-red-300 bg-red-50 text-xs font-bold text-red-800 hover:bg-red-100">Cancelar entrega</button>
              ) : order.status !== 'Cancelado' ? (
                <>
                  <span className="text-xs text-stone-500 mr-1">Cambiar estado:</span>
                  {(
                    order.status === 'Pendiente de confirmación' ? ['Confirmado', 'Cancelado'] :
                    order.status === 'Confirmado' ? ['En preparación', 'Entregado', 'Cancelado'] :
                    order.status === 'En preparación' ? ['Entregado', 'Cancelado'] : []
                  ).map(st => (
                    <button key={st} onClick={() => updateOrderStatus(order.id, st)} className="min-h-10 px-3 py-2 rounded-lg border border-stone-300 text-xs font-semibold hover:bg-[#4E0D0D] hover:text-[#E5C787] transition">{st}</button>
                  ))}
                  <button onClick={() => startEdit(order)} className="min-h-10 px-3 py-2 rounded-lg border border-[#C9A461] text-xs font-semibold text-[#4E0D0D] hover:bg-[#FDF9F2]">Corregir trazabilidad</button>
                </>
              ) : <span className="text-xs text-stone-500">Pedido cancelado · historial conservado</span>}
            </div>
            {order.deliveryCancellationReason && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"><strong>Entrega cancelada:</strong> {order.deliveryCancellationReason} · {new Date(order.deliveryCancelledAt).toLocaleString('es-CO')}</p>}
            {((order.statusHistory || []).length > 0 || (order.history || []).length > 0) && <details className="border-t border-stone-100 pt-2 text-xs text-stone-600"><summary className="cursor-pointer font-semibold text-[#4E0D0D]">Ver historial del pedido</summary><ul className="mt-2 space-y-1">{[...(order.statusHistory || []).map(item => ({ ...item, description: `${item.from} → ${item.to}${item.reason ? ` · ${item.reason}` : ''}` })), ...(order.history || []).map(item => ({ ...item, description: `${item.type === 'Edición' ? 'Corrección de trazabilidad' : item.type}${item.reason ? ` · ${item.reason}` : ''}` }))].sort((a, b) => new Date(a.at) - new Date(b.at)).map((item, index) => <li key={`${item.at}-${index}`}>{new Date(item.at).toLocaleString('es-CO')} · {item.description}</li>)}</ul></details>}
          </div>
        ))}
      </div>

      {editing && (
        <form onSubmit={submitEdit} className="fixed inset-0 z-50 bg-black/50 p-3 sm:p-6 flex items-center justify-center">
          <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-[#FDF9F2] rounded-2xl p-4 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="text-lg font-bold text-[#3D0808]">Corregir trazabilidad · {editing.id}</h3><p className="text-xs text-stone-600 mt-1">El total se recalcula y cada cambio conserva el snapshot anterior.</p></div>
              <button type="button" onClick={() => setEditing(null)} className="p-2 rounded-lg hover:bg-stone-200" aria-label="Cerrar edición"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold">Cliente<input value={editing.customerName || ''} onChange={event => setEditing({ ...editing, customerName: event.target.value })} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" /></label>
              <label className="text-xs font-semibold">Teléfono<input value={editing.phone || ''} onChange={event => setEditing({ ...editing, phone: event.target.value })} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" /></label>
              <label className="text-xs font-semibold sm:col-span-2">Dirección<input value={editing.address || ''} onChange={event => setEditing({ ...editing, address: event.target.value })} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" /></label>
              <label className="text-xs font-semibold sm:col-span-2">Observaciones<textarea value={editing.notes || ''} onChange={event => setEditing({ ...editing, notes: event.target.value })} rows={2} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" /></label>
            </div>
            <div className="space-y-2">
              {editing.items.map((item, index) => (
                <div key={`${item.dishId}-${index}`} className="grid grid-cols-[1fr_84px_38px] sm:grid-cols-[1fr_110px_40px] gap-2 items-center rounded-xl bg-white border border-stone-200 p-3">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold text-[#3D0808]">{item.name}</p><p className="text-xs text-stone-500">{formatCOP(item.price)} c/u · {formatCOP(item.price * item.qty)}</p><input value={item.notes || ''} onChange={event => updateItem(index, 'notes', event.target.value)} placeholder="Observación del plato" className="mt-1 w-full rounded-md border border-stone-200 px-2 py-1 text-xs" /></div>
                  <input type="number" min="1" step="1" value={item.qty} onChange={event => updateItem(index, 'qty', event.target.value === '' ? 1 : Number(event.target.value))} className="w-full rounded-lg border border-stone-300 px-2 py-2 text-center text-sm" aria-label={`Cantidad de ${item.name}`} />
                  <button type="button" onClick={() => setEditing({ ...editing, items: editing.items.filter((_, itemIndex) => itemIndex !== index) })} className="p-2 rounded-lg text-red-700 hover:bg-red-50" aria-label={`Retirar ${item.name}`}><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <select value={addingDishId} onChange={event => setAddingDishId(event.target.value)} className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm">{catalog.filter(dish => dish.active).map(dish => <option key={dish.id} value={dish.id}>{dish.name} · {dish.available} disponibles</option>)}</select>
              <button type="button" onClick={addDish} className="px-4 py-2 rounded-lg border border-stone-300 text-sm font-semibold">Añadir producto</button>
            </div>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">La corrección se guardará en la trazabilidad del pedido.</p>
            <div className="flex items-center justify-between border-t border-stone-200 pt-3"><span className="text-base font-bold text-[#3D0808]">Total: {formatCOP(editing.items.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0))}</span><div className="flex gap-2"><button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg border border-stone-300 text-sm">Cancelar</button><button type="submit" className="px-4 py-2 rounded-lg bg-[#4E0D0D] text-[#E5C787] text-sm font-bold">Guardar cambios</button></div></div>
          </div>
        </form>
      )}
      {deliveryToCancel && (
        <form onSubmit={submitDeliveryCancellation} className="fixed inset-0 z-50 bg-black/50 p-3 sm:p-6 flex items-center justify-center">
          <div className="w-full max-w-lg bg-[#FDF9F2] rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl border border-[#C9A461]/50">
            <div><h3 className="text-lg font-bold text-[#3D0808]">Cancelar entrega registrada</h3><p className="text-sm text-stone-600 mt-1">Pedido {deliveryToCancel.id}. Esta acción revierte una vez la venta y conserva el historial.</p></div>
            <label className="block text-sm font-semibold text-[#3D0808]">Observación obligatoria<textarea required autoFocus value={deliveryReason} onChange={event => setDeliveryReason(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" placeholder="Explica por qué no se completó la entrega" /></label>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setDeliveryToCancel(null)} className="min-h-10 px-4 py-2 rounded-lg border border-stone-300 text-sm">Volver</button><button type="submit" className="min-h-10 px-4 py-2 rounded-lg bg-red-800 text-white text-sm font-bold">Confirmar cancelación</button></div>
          </div>
        </form>
      )}
    </div>
  );
}

// ==========================================
// ADMIN MODULE 5: INVENTARIO POR PORCIONES
// ==========================================
function DailyQuantityControl({ value, onCommit, label, disabled = false, disableDecrease = false }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    if (!/^\d+$/.test(draft)) { setDraft(String(value)); return; }
    onCommit(Number(draft));
  };
  const step = (delta) => {
    const current = /^\d+$/.test(draft) ? Number(draft) : value;
    const next = Math.max(0, current + delta);
    setDraft(String(next));
    onCommit(next);
  };
  return (
    <div className="flex items-center justify-center gap-1.5">
      <button type="button" disabled={disabled || disableDecrease} onClick={() => step(-1)} aria-label={`Disminuir ${label}`} className="min-w-10 min-h-10 rounded-lg border border-stone-300 bg-white text-lg font-bold text-[#4E0D0D] disabled:opacity-40">−</button>
      <input type="number" min="0" step="1" inputMode="numeric" aria-label={label} value={draft} disabled={disabled} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} className="w-16 min-h-10 rounded-lg border border-stone-300 bg-white px-1 text-center font-bold text-sm disabled:bg-stone-100" />
      <button type="button" disabled={disabled} onClick={() => step(1)} aria-label={`Aumentar ${label}`} className="min-w-10 min-h-10 rounded-lg border border-stone-300 bg-white text-lg font-bold text-[#4E0D0D] disabled:opacity-40">+</button>
    </div>
  );
}

function AdminInventory({ workflow, saveDailyInventory, saveWaste }) {
  const [date, setDate] = useState(todayISO());
  const [historicalEditEnabled, setHistoricalEditEnabled] = useState(false);
  const [wasteDishId, setWasteDishId] = useState('');
  const [wasteQuantity, setWasteQuantity] = useState('1');
  const [wasteReason, setWasteReason] = useState('');
  const [wasteError, setWasteError] = useState('');
  const [confirmWaste, setConfirmWaste] = useState(false);
  const [wasteActionId, setWasteActionId] = useState('');
  const isHistorical = date < todayISO();
  const controlsDisabled = isHistorical && !historicalEditEnabled;
  const menu = getApprovedMenuForDate(workflow, date);
  const dishes = getInventoryMenuDishes(workflow, date);
  const balances = dishes.map((dish) => ({ dish, balance: calculateInventory(workflow, dish.id, date) })).filter((row) => row.balance);
  const totals = calculateInventoryTotals(balances);
  const reconciliationDelta = totals.prepared - totals.available - totals.reserved - totals.sold - totals.waste;
  const reconciled = reconciliationDelta === 0 && totals.discrepancy === 0;
  const wasteHistory = selectWasteHistory(workflow, date);
  const save = (dish, field, value) => saveDailyInventory(date, dish.id, field, value);
  const inheritedWasteFor = (dishId) => Number(workflow.inventoryDays?.[date]?.opening?.[dishId]?.waste) || 0;
  const manualWasteFor = (dishId, balance) => Math.max(0, balance.waste - inheritedWasteFor(dishId));
  const statusFor = (balance, dish) => balance.available === 0 ? 'Agotado' : balance.available <= Number(dish.minStock || 0) ? 'Stock bajo' : 'Disponible';
  const statusStyle = { 'Disponible': 'bg-emerald-50 text-emerald-800', 'Stock bajo': 'bg-amber-50 text-amber-800', 'Agotado': 'bg-red-50 text-red-800' };
  const closeWasteForm = () => {
    setWasteDishId(''); setWasteQuantity('1'); setWasteReason(''); setWasteError(''); setConfirmWaste(false); setWasteActionId('');
  };
  const openWasteForm = (dishId) => {
    setWasteDishId(dishId); setWasteQuantity('1'); setWasteReason(''); setWasteError(''); setConfirmWaste(false);
    setWasteActionId(globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  };
  const prepareWasteConfirmation = (event) => {
    event.preventDefault();
    const rawQuantity = String(wasteQuantity).trim();
    const quantity = Number(rawQuantity);
    const balance = balances.find((row) => row.dish.id === wasteDishId)?.balance;
    if (!/^[0-9]+$/.test(rawQuantity) || !Number.isSafeInteger(quantity) || quantity < 1) {
      setWasteError('Ingresa una cantidad entera positiva, sin decimales.'); return;
    }
    if (!wasteReason.trim()) { setWasteError('La observación es obligatoria.'); return; }
    if (!balance || quantity > balance.available) { setWasteError(`La cantidad no puede superar las ${balance?.available || 0} porciones disponibles.`); return; }
    setWasteError(''); setConfirmWaste(true);
  };
  const confirmWasteRecord = () => {
    const saved = saveWaste(date, wasteDishId, Number(wasteQuantity), wasteReason.trim(), wasteActionId);
    if (saved) closeWasteForm();
  };
  const wasteBreakdown = (dishId, balance) => {
    const inherited = inheritedWasteFor(dishId);
    const manual = manualWasteFor(dishId, balance);
    return inherited || manual ? `Heredada demo ${inherited} · Registrada ${manual}` : 'Sin pérdidas';
  };
  const rowControls = (dish, balance) => ({
    prepared: <DailyQuantityControl disabled={controlsDisabled} label={`Preparadas ${dish.name}`} value={balance.prepared} onCommit={value => save(dish, 'prepared', value)} />,
    reserved: <DailyQuantityControl disabled={controlsDisabled} disableDecrease={balance.manualReserved === 0} label={`Reservadas ${dish.name}`} value={balance.reserved} onCommit={value => save(dish, 'reserved', Math.max(0, value - balance.orderReserved))} />,
    sold: <DailyQuantityControl disabled={controlsDisabled} disableDecrease={balance.manualSold === 0} label={`Vendidas ${dish.name}`} value={balance.sold} onCommit={value => save(dish, 'sold', Math.max(0, value - balance.orderSold))} />
  });
  const badge = (dish, balance) => <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle[statusFor(balance, dish)]}`}>{statusFor(balance, dish)}</span>;
  return (
    <div className="space-y-4 sm:space-y-5">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div><h2 className="font-bold text-xl sm:text-2xl text-[#3D0808]">Inventario del Día</h2><p className="text-sm text-stone-600 mt-1">Control de cantidades del menú aprobado</p></div>
        <label className="text-xs font-bold text-[#3D0808]">Fecha de jornada<input type="date" value={date} onChange={event => { setDate(event.target.value); setHistoricalEditEnabled(false); }} className="mt-1 block min-h-11 w-full sm:w-auto rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm" /></label>
      </header>
      {menu ? <>
        <div className="rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] px-4 py-3 text-sm text-[#4E0D0D]"><strong>{menu.title}</strong> · Versión {menu.version || 1} · {formatDateReadable(date)}</div>
        {isHistorical && <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"><p className="text-xs text-amber-900">Fecha histórica en modo consulta. {historicalEditEnabled ? 'La corrección está habilitada.' : 'Los controles están bloqueados para evitar cambios accidentales.'}</p><button type="button" onClick={() => setHistoricalEditEnabled(value => !value)} className="min-h-10 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900">{historicalEditEnabled ? 'Bloquear edición' : 'Habilitar corrección histórica'}</button></div>}
        <section aria-label="Resumen de cantidades del día" className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-3">
          {[['Preparadas', totals.prepared], ['Disponibles', totals.available], ['Reservadas', totals.reserved], ['Vendidas', totals.sold]].map(([label, value]) => <div key={label} className="rounded-xl border border-stone-200 bg-white px-3 py-3 sm:px-4"><p className="text-[11px] sm:text-xs font-semibold text-stone-500">{label}</p><p className="mt-1 text-xl sm:text-2xl font-bold text-[#3D0808]">{value}</p></div>)}
          <div className="col-span-2 flex items-center justify-between rounded-xl border border-[#C9A461]/50 bg-[#FDF9F2] px-3 py-2.5 sm:col-span-1 sm:block sm:px-4 sm:py-3"><div><p className="text-[11px] sm:text-xs font-semibold text-stone-600">Merma total</p><p className="text-[10px] text-stone-500">Saldo heredado + pérdidas registradas</p></div><p className="text-xl font-bold text-[#7C5618] sm:mt-1 sm:text-2xl">{totals.waste}</p></div>
        </section>
        <p role="status" className={`rounded-lg px-3 py-2 text-xs ${reconciled ? 'bg-emerald-50 text-emerald-800' : 'border border-amber-200 bg-amber-50 text-amber-900'}`}>
          {reconciled ? 'Inventario conciliado: preparadas = disponibles + reservadas + vendidas + merma.' : `Inventario con diferencia de ${Math.abs(reconciliationDelta)} porción(es). Revisa los ajustes del día.`}
        </p>
        {balances.length ? <>
          <div className="hidden lg:block overflow-x-auto rounded-2xl border border-stone-200 bg-white">
            <table className="w-full min-w-[1060px] text-sm text-left">
              <thead className="bg-[#FDF9F2] border-b border-stone-200 text-xs uppercase text-stone-600"><tr><th className="px-4 py-3">Plato</th><th className="px-3 py-3 text-center">Preparadas</th><th className="px-3 py-3 text-center">Disponibles</th><th className="px-3 py-3 text-center">Reservadas</th><th className="px-3 py-3 text-center">Vendidas</th><th className="px-3 py-3 text-center">Merma</th><th className="px-3 py-3 text-center">Estado</th><th className="px-3 py-3 text-center">Acción</th></tr></thead>
              <tbody className="divide-y divide-stone-100">{balances.map(({ dish, balance }) => { const controls = rowControls(dish, balance); return <tr key={dish.id} className="hover:bg-stone-50"><td className="px-4 py-3"><div className="flex items-center gap-3"><img src={dish.image || getDishImage(dish)} alt={dish.name} className="h-11 w-11 rounded-lg object-cover" style={{ objectPosition: dish.objectPosition || 'center' }} /><span className="font-semibold text-[#3D0808]">{dish.name}</span></div></td><td className="px-2 py-3">{controls.prepared}</td><td className="px-3 py-3 text-center text-lg font-bold text-[#3D0808]">{balance.available}</td><td className="px-2 py-3"><div>{controls.reserved}<p className="mt-1 text-center text-[10px] text-stone-500">Pedidos {balance.orderReserved} · Manuales {balance.manualReserved}</p></div></td><td className="px-2 py-3"><div>{controls.sold}<p className="mt-1 text-center text-[10px] text-stone-500">Pedidos {balance.orderSold} · Manuales {balance.manualSold}</p></div></td><td className="px-3 py-3 text-center"><span className="font-bold text-[#3D0808]">{balance.waste || '—'}</span>{balance.waste > 0 && <p className="mt-1 text-[10px] text-stone-500">{wasteBreakdown(dish.id, balance)}</p>}</td><td className="px-3 py-3 text-center">{badge(dish, balance)}</td><td className="px-2 py-3 text-center"><button type="button" disabled={controlsDisabled || balance.available < 1} onClick={() => openWasteForm(dish.id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#C9A461]/60 px-2.5 py-2 text-xs font-semibold text-[#6D4815] hover:bg-[#FDF9F2] disabled:cursor-not-allowed disabled:opacity-50"><AlertTriangle className="h-3.5 w-3.5" />Registrar pérdida</button></td></tr>; })}</tbody>
            </table>
          </div>
          <div className="lg:hidden space-y-3">{balances.map(({ dish, balance }) => { const controls = rowControls(dish, balance); return <article key={dish.id} className="rounded-2xl border border-stone-200 bg-white p-3.5 space-y-3"><div className="flex items-center gap-3"><img src={dish.image || getDishImage(dish)} alt={dish.name} className="h-14 w-14 rounded-xl object-cover" style={{ objectPosition: dish.objectPosition || 'center' }} /><div className="min-w-0 flex-1"><h3 className="truncate font-bold text-[#3D0808]">{dish.name}</h3><div className="mt-1">{badge(dish, balance)}</div></div><div className="text-right"><p className="text-[10px] uppercase text-stone-500">Disponibles</p><p className="text-xl font-bold text-[#3D0808]">{balance.available}</p></div></div><div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-stone-100 pt-2 text-[11px] text-stone-600"><span>Merma: <strong className="text-[#3D0808]">{balance.waste > 0 ? `${balance.waste} porción(es)` : 'Sin pérdidas'}</strong></span>{balance.waste > 0 && <span className="break-words">{wasteBreakdown(dish.id, balance)}</span>}</div><div className="grid grid-cols-1 gap-2 border-t border-stone-100 pt-3"><div className="flex items-center justify-between"><span className="text-sm font-semibold">Preparadas</span>{controls.prepared}</div><div><div className="flex items-center justify-between"><span className="text-sm font-semibold">Reservadas</span>{controls.reserved}</div><p className="text-right text-[10px] text-stone-500">Pedidos {balance.orderReserved} · Manuales {balance.manualReserved}</p></div><div><div className="flex items-center justify-between"><span className="text-sm font-semibold">Vendidas</span>{controls.sold}</div><p className="text-right text-[10px] text-stone-500">Pedidos {balance.orderSold} · Manuales {balance.manualSold}</p></div><button type="button" disabled={controlsDisabled || balance.available < 1} onClick={() => openWasteForm(dish.id)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#C9A461]/60 px-3 py-2 text-xs font-semibold text-[#6D4815] hover:bg-[#FDF9F2] disabled:cursor-not-allowed disabled:opacity-50"><AlertTriangle className="h-3.5 w-3.5" />Registrar pérdida</button></div></article>; })}</div>
        </> : <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600">El menú aprobado para esta jornada no contiene platos disponibles.</div>}
        <p className="text-xs text-stone-500">Las cantidades reservadas y vendidas incluyen pedidos registrados por separado de los ajustes manuales.</p>
        <details className="rounded-2xl border border-stone-200 bg-white">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-[#3D0808]">Historial de pérdidas · {wasteHistory.length}</summary>
          <div className="space-y-2 border-t border-stone-100 p-3 sm:p-4">
            {wasteHistory.length ? wasteHistory.map((item) => {
              const dishName = workflow.catalog.find((dish) => dish.id === item.dishId)?.name || 'Plato no disponible';
              return <article key={item.id} className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl bg-[#FDF9F2] p-3 text-xs sm:grid-cols-[1fr_1.2fr_0.6fr_1.6fr_1.2fr] sm:items-center">
                <div className="col-span-2 min-w-0 sm:col-span-1"><span className="block text-[10px] font-semibold uppercase text-stone-500">Fecha</span><span className="break-words font-medium text-[#3D0808]">{item.date ? formatDateReadable(item.date) : 'Sin fecha histórica'}</span></div>
                <div className="min-w-0"><span className="block text-[10px] font-semibold uppercase text-stone-500">Plato</span><span className="break-words font-medium text-[#3D0808]">{dishName}</span></div>
                <div><span className="block text-[10px] font-semibold uppercase text-stone-500">Cantidad</span><span className="font-bold text-[#3D0808]">{item.quantity}</span></div>
                <div className="col-span-2 min-w-0 sm:col-span-1"><span className="block text-[10px] font-semibold uppercase text-stone-500">Observación</span><span className="break-words text-stone-700">{item.reason || 'Sin observación conservada'}</span></div>
                <div className="col-span-2 min-w-0 sm:col-span-1"><span className="block text-[10px] font-semibold uppercase text-stone-500">Tipo de movimiento</span><span className="break-words font-semibold text-[#6D4815]">{item.type}</span></div>
              </article>;
            }) : <p className="text-xs text-stone-500">Sin pérdidas registradas ni mermas heredadas para esta fecha.</p>}
          </div>
        </details>
      </> : <div className="rounded-2xl border border-dashed border-[#C9A461] bg-[#FDF9F2] p-6 text-center"><h3 className="font-bold text-[#3D0808]">No hay menú aprobado para esta fecha</h3><p className="mt-1 text-sm text-stone-600">Solo se muestran y modifican cantidades de platos incluidos en una versión autorizada para la jornada.</p></div>}
      {wasteDishId && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeWasteForm(); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="waste-dialog-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#C9A461]/50 bg-[#FBF6EC] shadow-2xl">
          <header className="flex items-start justify-between gap-3 rounded-t-2xl bg-[#4E0D0D] px-5 py-4 text-[#F8F0E1]"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4AF37]">Inventario del día</p><h3 id="waste-dialog-title" className="mt-1 font-serif text-xl">{confirmWaste ? 'Confirmar pérdida' : 'Registrar pérdida'}</h3></div><button type="button" aria-label="Cerrar" onClick={closeWasteForm} className="rounded-lg p-1.5 text-[#E5C787] hover:bg-white/10"><X className="h-5 w-5" /></button></header>
          {!confirmWaste ? <form onSubmit={prepareWasteConfirmation} className="space-y-4 p-5">
            <label className="block text-xs font-bold text-[#3D0808]">Plato<select value={wasteDishId} onChange={event => setWasteDishId(event.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal" required>{balances.map(({ dish }) => <option key={dish.id} value={dish.id}>{dish.name}</option>)}</select></label>
            <p className="rounded-lg border border-[#C9A461]/40 bg-white px-3 py-2 text-xs text-stone-600">Fecha del inventario: <strong className="text-[#3D0808]">{formatDateReadable(date)}</strong></p>
            <label className="block text-xs font-bold text-[#3D0808]">Porciones perdidas<input type="number" min="1" step="1" inputMode="numeric" value={wasteQuantity} onChange={event => setWasteQuantity(event.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal" required /><span className="mt-1 block font-normal text-stone-500">Disponibles: {balances.find(row => row.dish.id === wasteDishId)?.balance.available || 0}</span></label>
            <label className="block text-xs font-bold text-[#3D0808]">Motivo u observación obligatoria<textarea value={wasteReason} onChange={event => setWasteReason(event.target.value)} rows={3} maxLength={500} className="mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal" placeholder="Ej.: preparación dañada antes del servicio" required /></label>
            {wasteError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{wasteError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={closeWasteForm} className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700">Cancelar</button><button type="submit" className="min-h-11 rounded-xl bg-[#4E0D0D] px-4 py-2 text-sm font-bold text-[#E5C787]">Revisar pérdida</button></div>
          </form> : <div className="space-y-4 p-5"><p className="text-sm text-stone-700">Al confirmar, se registrará un movimiento trazable y se descontarán porciones de la disponibilidad.</p><div className="space-y-2 rounded-xl border border-[#C9A461]/40 bg-white p-4 text-sm"><p><span className="text-stone-500">Plato:</span> <strong className="text-[#3D0808]">{balances.find(row => row.dish.id === wasteDishId)?.dish.name}</strong></p><p><span className="text-stone-500">Fecha:</span> <strong className="text-[#3D0808]">{formatDateReadable(date)}</strong></p><p><span className="text-stone-500">Cantidad:</span> <strong className="text-[#3D0808]">{wasteQuantity}</strong></p><p className="break-words"><span className="text-stone-500">Observación:</span> <strong className="text-[#3D0808]">{wasteReason.trim()}</strong></p></div>{wasteError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{wasteError}</p>}<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setConfirmWaste(false)} className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700">Volver</button><button type="button" onClick={confirmWasteRecord} className="min-h-11 rounded-xl bg-[#4E0D0D] px-4 py-2 text-sm font-bold text-[#E5C787]">Confirmar registro</button></div></div>}
        </section>
      </div>}
    </div>
  );
}

// ==========================================
// ADMIN MODULE 6: REPORTES Y ANALÍTICA
// ==========================================
function AdminReports({ orders, settings, showToast }) {
  const initialRange = getPeriodBounds('mes');
  const [period, setPeriod] = useState('semana');
  const [customStart, setCustomStart] = useState(initialRange.start);
  const [customEnd, setCustomEnd] = useState(initialRange.end);
  const [source, setSource] = useState('registrados');
  const [exporting, setExporting] = useState('');

  const bounds = useMemo(() => getPeriodBounds(period, customStart, customEnd), [period, customStart, customEnd]);
  const report = useMemo(() => buildReportData(orders, { ...bounds, source }), [orders, bounds, source]);
  const demoCount = orders.filter(isDemoOrder).length;
  const periodButtons = [
    { id: 'dia', label: 'Día' },
    { id: 'semana', label: 'Semana' },
    { id: 'mes', label: 'Mes' },
    { id: 'personalizado', label: 'Rango personalizado' }
  ];

  const handleExport = async (format) => {
    if (!report.validRange) {
      showToast('Revisa que la fecha inicial no sea posterior a la fecha final.', 'error');
      return;
    }
    setExporting(format);
    try {
      if (format === 'pdf') exportReportPdf(report, settings);
      if (format === 'excel') await exportReportExcel(report, settings);
      if (format === 'json') {
        const payload = {
          generatedAt: new Date().toISOString(),
          businessName: settings.businessName,
          period: { start: report.start, end: report.end },
          dataSource: report.sourceLabel,
          deliveredCount: report.deliveredCount,
          revenueCOP: report.revenue,
          averageTicketCOP: report.averageTicket,
          portionsSold: report.portionsSold,
          products: report.products,
          salesByDate: report.dailySales,
          costsCOP: report.costs,
          expensesCOP: report.expenses,
          profitCOP: report.profit
        };
        const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `reporte-ata-${report.start}-${report.end}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      showToast(`${format === 'pdf' ? 'PDF' : format === 'excel' ? 'Excel' : 'JSON'} descargado correctamente.`);
    } catch (error) {
      console.error('No fue posible exportar el reporte:', error);
      showToast(`No fue posible generar el archivo ${format.toUpperCase()}. Intenta de nuevo.`, 'error');
    } finally {
      setExporting('');
    }
  };

  const selectedPeriodLabel = report.validRange ? formatPeriodLabel(report) : 'Rango inválido';

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar reportes por periodo">
          {periodButtons.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={period === id}
              onClick={() => setPeriod(id)}
              className={`px-3.5 py-2 rounded-full text-xs font-semibold border transition ${
                period === id ? 'bg-[#4E0D0D] text-[#E5C787] border-[#4E0D0D]' : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {period === 'personalizado' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
            <label className="text-xs font-semibold text-stone-700">
              Desde
              <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)} className="block mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold text-stone-700">
              Hasta
              <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)} className="block mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal" />
            </label>
          </div>
        )}

        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 pt-3 border-t border-stone-100">
          <div>
            <p className="text-sm font-bold text-[#3D0808]">{selectedPeriodLabel}</p>
            <p className="text-xs text-stone-500 mt-0.5">El reporte y las descargas usan el mismo periodo y origen de datos.</p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de datos del reporte">
            <button
              type="button"
              aria-pressed={source === 'registrados'}
              onClick={() => setSource('registrados')}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold ${source === 'registrados' ? 'border-[#4E0D0D] bg-[#4E0D0D]/5 text-[#4E0D0D]' : 'border-stone-300 text-stone-600'}`}
            >
              Pedidos registrados
            </button>
            <button
              type="button"
              aria-pressed={source === 'demo'}
              onClick={() => setSource('demo')}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold ${source === 'demo' ? 'border-amber-600 bg-amber-50 text-amber-900' : 'border-stone-300 text-stone-600'}`}
            >
              Demostración ({demoCount})
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
          <button disabled={!report.validRange || Boolean(exporting)} onClick={() => handleExport('pdf')} className="px-4 py-2.5 rounded-xl bg-[#4E0D0D] hover:bg-[#3D0808] disabled:opacity-50 text-[#E5C787] text-xs font-bold flex items-center justify-center gap-2">
            <FileText className="w-4 h-4" /> {exporting === 'pdf' ? 'Generando PDF…' : 'Descargar PDF'}
          </button>
          <button disabled={!report.validRange || Boolean(exporting)} onClick={() => handleExport('excel')} className="px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2">
            <FileSpreadsheet className="w-4 h-4" /> {exporting === 'excel' ? 'Generando Excel…' : 'Descargar Excel (.xlsx)'}
          </button>
          <button disabled={!report.validRange || Boolean(exporting)} onClick={() => handleExport('json')} className="px-4 py-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-50 text-stone-700 text-xs font-semibold flex items-center justify-center gap-2">
            <Download className="w-4 h-4" /> {exporting === 'json' ? 'Generando JSON…' : 'JSON técnico'}
          </button>
        </div>
      </div>

      {!report.validRange && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-800" role="alert">
          La fecha inicial debe ser igual o anterior a la fecha final.
        </div>
      )}

      <div className={`${source === 'demo' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-[#FDF9F2] border-[#C9A461]/40 text-[#3D0808]'} border rounded-xl p-3.5 text-xs`}>
        {source === 'demo' ? (
          <><strong>Datos de demostración:</strong> los resultados siguientes se calculan solo con pedidos de ejemplo. No se combinan con pedidos registrados.</>
        ) : (
          <><strong>Pedidos registrados:</strong> las cifras se calculan solo con pedidos guardados en este navegador. Los datos iniciales de demostración quedan separados.</>
        )}
        {' '}Los ingresos incluyen exclusivamente pedidos con estado <strong>Entregado</strong>.
        {report.financeComplete ? ' Los costos y gastos registrados están completos para estos pedidos; la utilidad se calcula con esos datos.' : ' No hay datos completos de costos y gastos; no se calcula utilidad.'}
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard title="Ingresos realizados" value={formatCOP(report.revenue)} subtitle={`${report.deliveredCount} pedidos entregados`} accent />
        <KpiCard title="Porciones vendidas" value={report.portionsSold} subtitle="Solo pedidos entregados" />
        <KpiCard title="Ticket promedio" value={formatCOP(report.averageTicket)} subtitle="Por pedido entregado" />
        <KpiCard title="Más vendido" value={report.bestProduct?.name || 'Sin ventas'} subtitle={`${report.bestProduct?.portions || 0} porciones`} />
      </div>

      {report.financeComplete && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <KpiCard title="Costos registrados" value={formatCOP(report.costs)} subtitle="Pedidos entregados" />
          <KpiCard title="Gastos registrados" value={formatCOP(report.expenses)} subtitle="Pedidos entregados" />
          <KpiCard title="Utilidad calculada" value={formatCOP(report.profit)} subtitle="Ingresos − costos − gastos" accent />
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 min-w-0">
          <h3 className="font-bold text-[#3D0808]">Ingresos por fecha (COP)</h3>
          <p className="text-xs text-stone-500 mt-1 mb-4">Solo pedidos entregados • {selectedPeriodLabel}</p>
          {report.deliveredCount === 0 ? (
            <div className="h-56 rounded-xl bg-[#FDF9F2] flex items-center justify-center text-center px-4 text-sm text-stone-600">No hay ventas entregadas en este periodo.</div>
          ) : (
            <div className="h-56 sm:h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.chartSales} margin={{ top: 8, right: 6, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 10 }} tickFormatter={value => `$${Math.round(value / 1000)}k`} width={48} />
                  <Tooltip formatter={value => formatCOP(value)} labelFormatter={label => `Fecha: ${label}`} />
                  <Bar dataKey="revenue" name="Ingresos realizados" fill="#4E0D0D" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 min-w-0">
          <h3 className="font-bold text-[#3D0808]">Platos más vendidos</h3>
          <p className="text-xs text-stone-500 mt-1 mb-4">Porciones agrupadas desde pedidos entregados</p>
          {report.products.length === 0 ? (
            <div className="h-56 rounded-xl bg-[#FDF9F2] flex items-center justify-center text-center px-4 text-sm text-stone-600">No hay productos vendidos en este periodo.</div>
          ) : (
            <div className="h-56 sm:h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.products.slice(0, 5)} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                  <XAxis type="number" tick={{ fontSize: 10 }} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" width={118} tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(value, name) => [value, name === 'portions' ? 'Porciones' : name]} />
                  <Bar dataKey="portions" name="Porciones vendidas" fill="#C9A461" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 overflow-hidden">
          <h3 className="font-bold text-[#3D0808] mb-3">Detalle de productos entregados</h3>
          {report.products.length === 0 ? <p className="text-sm text-stone-500">Sin productos vendidos para este periodo.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs text-left">
                <thead className="bg-[#FDF9F2] text-stone-600"><tr><th className="p-2.5">Plato</th><th className="p-2.5 text-right">Porciones</th><th className="p-2.5 text-right">Ingresos</th></tr></thead>
                <tbody className="divide-y divide-stone-100">{report.products.slice(0, 8).map(product => <tr key={product.id}><td className="p-2.5 font-medium text-[#3D0808]">{product.name}</td><td className="p-2.5 text-right">{product.portions}</td><td className="p-2.5 text-right">{formatCOP(product.revenue)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 overflow-hidden">
          <h3 className="font-bold text-[#3D0808] mb-3">Ventas por fecha</h3>
          {report.deliveredCount === 0 ? <p className="text-sm text-stone-500">No hay ventas para desglosar por fecha.</p> : (
            <div className="max-h-72 overflow-auto">
              <table className="w-full min-w-[360px] text-xs text-left">
                <thead className="sticky top-0 bg-[#FDF9F2] text-stone-600"><tr><th className="p-2.5">Fecha</th><th className="p-2.5 text-right">Pedidos entregados</th><th className="p-2.5 text-right">Ingresos</th></tr></thead>
                <tbody className="divide-y divide-stone-100">{report.dailySales.filter(day => day.orders > 0).map(day => <tr key={day.date}><td className="p-2.5">{new Date(`${day.date}T12:00:00`).toLocaleDateString('es-CO')}</td><td className="p-2.5 text-right">{day.orders}</td><td className="p-2.5 text-right">{formatCOP(day.revenue)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// ==========================================
// ADMIN MODULE 7: EXPORTACIÓN DE MENÚ PNG (CANVAS)
// ==========================================
function AdminExports({ activeMenu, catalog, settings, exportHistory, setExportHistory, showToast }) {
  const [format, setFormat] = useState('vertical'); // 'vertical' | 'square' | 'horizontal'
  const canvasRef = useRef(null);

  const formats = {
    vertical: { w: 1080, h: 1920, label: '1080 × 1920 px (Vertical)' },
    square: { w: 1080, h: 1080, label: '1080 × 1080 px (Cuadrado)' },
    horizontal: { w: 1200, h: 675, label: '1200 × 675 px (Horizontal)' }
  };

  const menuDishes = useMemo(() => {
    if (!activeMenu) return [];
    return (activeMenu.publishedSnapshot || activeMenu.items || []).filter(item => item.active && item.menuAvailable);
  }, [activeMenu]);

  // Draw gourmet composition on HTML5 Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeMenu) return;
    const ctx = canvas.getContext('2d');
    const { w, h } = formats[format];
    canvas.width = w;
    canvas.height = h;

    // Background gradient (Deep Burgundy)
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#3D0808');
    grad.addColorStop(0.5, '#4E0D0D');
    grad.addColorStop(1, '#2B0606');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Antique gold border frame
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = format === 'horizontal' ? 4 : 6;
    ctx.strokeRect(32, 32, w - 64, h - 64);

    // Header Title
    ctx.fillStyle = '#D4AF37';
    ctx.textAlign = 'center';
    ctx.font = `bold ${format === 'horizontal' ? 54 : 84}px Georgia, serif`;
    ctx.fillText('ATA', w / 2, format === 'horizontal' ? 105 : 155);

    ctx.fillStyle = '#E5C787';
    ctx.font = `${format === 'horizontal' ? 20 : 28}px sans-serif`;
    ctx.fillText('COCINA OCULTA', w / 2, format === 'horizontal' ? 138 : 200);

    ctx.fillStyle = '#F7EFE2';
    ctx.font = `italic ${format === 'horizontal' ? 26 : 38}px Georgia, serif`;
    ctx.fillText(`"${settings.tagline}"`, w / 2, format === 'horizontal' ? 180 : 265);

    // Menu del dia badge
    ctx.fillStyle = '#D4AF37';
    ctx.font = `bold ${format === 'horizontal' ? 26 : 36}px sans-serif`;
    ctx.fillText(`MENÚ DEL DÍA • ${formatDateReadable(activeMenu.date).toUpperCase()}`, w / 2, format === 'horizontal' ? 225 : 340);

    // Parchment card for dishes
    const cardX = format === 'horizontal' ? 70 : 75;
    const cardY = format === 'horizontal' ? 255 : 390;
    const cardW = w - cardX * 2;
    const cardH = format === 'horizontal' ? h - 350 : h - 590;
    ctx.fillStyle = '#FDF9F2';
    ctx.fillRect(cardX, cardY, cardW, cardH);

    // Dishes list
    ctx.textAlign = 'left';
    const maxItems = format === 'horizontal' ? 4 : 6;
    const list = menuDishes.slice(0, maxItems);
    const stepY = Math.min(format === 'horizontal' ? 72 : 185, (cardH - 60) / Math.max(1, list.length));

    list.forEach((dish, idx) => {
      const y = cardY + (format === 'horizontal' ? 58 : 100) + idx * stepY;
      ctx.fillStyle = '#3D0808';
      ctx.font = `bold ${format === 'horizontal' ? 24 : 38}px Georgia, serif`;
      ctx.fillText(dish.name, cardX + 45, y);

      ctx.fillStyle = '#5C1111';
      ctx.textAlign = 'right';
      ctx.font = `bold ${format === 'horizontal' ? 24 : 38}px sans-serif`;
      ctx.fillText(formatCOP(dish.price), cardX + cardW - 45, y);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#5c4a42';
      ctx.font = `${format === 'horizontal' ? 16 : 24}px sans-serif`;
      const desc = dish.description.length > 62 ? dish.description.slice(0, 62) + '...' : dish.description;
      ctx.fillText(desc, cardX + 45, y + (format === 'horizontal' ? 24 : 38));

      // subtle divider
      if (idx < list.length - 1) {
        ctx.strokeStyle = 'rgba(201,164,97,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cardX + 45, y + (format === 'horizontal' ? 38 : 68));
        ctx.lineTo(cardX + cardW - 45, y + (format === 'horizontal' ? 38 : 68));
        ctx.stroke();
      }
    });

    // Footer Contact
    ctx.textAlign = 'center';
    ctx.fillStyle = '#E5C787';
    ctx.font = `bold ${format === 'horizontal' ? 22 : 30}px sans-serif`;
    ctx.fillText(`Pedidos por WhatsApp: ${settings.whatsappNumber}  •  v${activeMenu.version}`, w / 2, h - (format === 'horizontal' ? 52 : 95));
  }, [activeMenu, format, menuDishes, settings]);

  const handleDownload = () => {
    if (!activeMenu || !canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `ATA-Menu-${activeMenu.date}-v${activeMenu.version}-${format}.png`;
    a.click();

    setExportHistory(prev => [
      {
        id: `EXP-${Date.now()}`,
        generatedAt: new Date().toISOString(),
        menuId: activeMenu.id,
        menuTitle: activeMenu.title,
        version: activeMenu.version,
        format: formats[format].label,
        authorized: true
      },
      ...prev
    ]);
    showToast('Imagen PNG oficial descargada.');
  };

  if (!activeMenu) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center">
        <AlertTriangle className="w-10 h-10 mx-auto text-amber-600 mb-2" />
        <h3 className="font-bold text-amber-900">Exportación bloqueada</h3>
        <p className="text-sm text-amber-800 mt-1">
          No existe un menú autorizado y publicado. Ve a <strong>Menús</strong> y autoriza uno para habilitar la exportación oficial.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-stone-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          {Object.entries(formats).map(([key, info]) => (
            <button
              key={key}
              onClick={() => setFormat(key)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold border transition ${
                format === key ? 'bg-[#4E0D0D] text-[#E5C787] border-[#4E0D0D]' : 'bg-white border-stone-300'
              }`}
            >
              {info.label}
            </button>
          ))}
        </div>
        <button
          onClick={handleDownload}
          className="px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#c9a461] text-[#3D0808] font-bold text-sm flex items-center gap-2 shadow-sm"
        >
          <Download className="w-4 h-4" />
          Descargar imagen PNG
        </button>
      </div>

      {/* Preview Canvas */}
      <div className="bg-stone-900 rounded-2xl p-4 sm:p-6 flex items-center justify-center overflow-hidden">
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-[540px] w-auto h-auto rounded-lg shadow-2xl border border-[#C9A461]/40"
        />
      </div>

      {/* History */}
      <div className="bg-white rounded-2xl border border-stone-200 p-5">
        <h3 className="font-bold text-[#3D0808] mb-3">Historial de exportaciones oficiales</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-stone-50 border-b text-stone-500 uppercase">
              <tr>
                <th className="p-2.5">Fecha</th>
                <th className="p-2.5">Menú</th>
                <th className="p-2.5">Versión</th>
                <th className="p-2.5">Formato</th>
                <th className="p-2.5">Autorización</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {exportHistory.map(exp => (
                <tr key={exp.id}>
                  <td className="p-2.5">{new Date(exp.generatedAt).toLocaleString('es-CO')}</td>
                  <td className="p-2.5 font-semibold">{exp.menuTitle}</td>
                  <td className="p-2.5 font-mono">v{exp.version}</td>
                  <td className="p-2.5">{exp.format}</td>
                  <td className="p-2.5 text-emerald-700 font-semibold">Autorizado</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// ADMIN MODULE 8: CONFIGURACIÓN
// ==========================================
function AdminSettings({ settings, setSettings, showToast }) {
  const [form, setForm] = useState(settings);

  const handleSave = (e) => {
    e.preventDefault();
    setSettings(form);
    showToast('Configuración del negocio guardada.');
  };

  return (
    <form onSubmit={handleSave} className="max-w-2xl bg-white rounded-2xl border border-stone-200 p-6 space-y-4">
      <h3 className="font-bold text-[#3D0808] text-lg">Datos comerciales del negocio</h3>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-bold mb-1">Nombre del negocio</label>
          <input value={form.businessName} onChange={e => setForm({ ...form, businessName: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Eslogan / Tagline</label>
          <input value={form.tagline} onChange={e => setForm({ ...form, tagline: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-bold mb-1">Número WhatsApp (con código país)</label>
          <input value={form.whatsappNumber} onChange={e => setForm({ ...form, whatsappNumber: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Instagram</label>
          <input value={form.instagram} onChange={e => setForm({ ...form, instagram: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
        </div>
      </div>
      <div>
        <label className="block text-xs font-bold mb-1">Horario de pedidos</label>
        <input value={form.orderHours} onChange={e => setForm({ ...form, orderHours: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
      </div>
      <div>
        <label className="block text-xs font-bold mb-1">Zonas de cobertura</label>
        <textarea rows={2} value={form.coverageZones} onChange={e => setForm({ ...form, coverageZones: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
      </div>
      <button type="submit" className="px-6 py-2.5 rounded-xl bg-[#4E0D0D] text-[#E5C787] font-bold text-sm hover:bg-[#3D0808]">
        Guardar cambios
      </button>
    </form>
  );
}
