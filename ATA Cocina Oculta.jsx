import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Utensils, Home, Phone, Clock, MapPin, ShoppingBag, Plus, Minus, Trash2,
  X, Check, AlertCircle, Lock, Eye, EyeOff, LogOut, LayoutDashboard,
  Calendar, BookOpen, ClipboardList, Package, BarChart3, Download,
  Settings, Upload, Image as ImageIcon, CheckCircle2, Sparkles, Share2,
  ChevronRight, ChevronLeft, Menu as MenuIcon, ArrowRight, RefreshCw,
  FileText, FileSpreadsheet, ShieldCheck, AlertTriangle, MessageCircle, Heart, Award, Leaf, Users
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip,
  CartesianGrid, AreaChart, Area, PieChart, Pie, Cell
} from 'recharts';
import { exportReportExcel, exportReportPdf, formatPeriodLabel, getPeriodBounds } from './src/reporting.js';
import { fetchDashboardReport, fetchSalesReport } from './src/reports-api.js';
import { fetchAdminSession, fetchSessionInfo, loginAdmin, logoutAdmin } from './src/auth.js';
import { RequiredPasswordChange, UsersAdmin } from './src/UsersAdmin.jsx';
import { fetchCatalogData, mergeCatalogIntoWorkflow, normalizeCatalogDish, saveCatalogDish } from './src/catalog-api.js';
import { approveMenu, cancelMenuSchedule as cancelBackendMenuSchedule, deleteMenu as deleteBackendMenu, fetchActiveMenu, fetchMenusAdmin, rejectMenu as rejectBackendMenu, requestMenuApproval as requestBackendMenuApproval, retireMenu as retireBackendMenu, saveMenuDraft as saveBackendMenuDraft, toDateTimeLocal } from './src/menus-api.js';
import { buildWhatsAppOrderUrl, cancelDeliveredAdminOrder, createPublicOrder, fetchAdminOrders, transitionAdminOrder, updateAdminOrder } from './src/orders-api.js';
import { actOnManualReservation, adjustInventory as adjustBackendInventory, createManualReservation, createManualSale, fetchInventoryDay, fetchPublicInventoryAvailability } from './src/inventory-api.js';
import { activateScheduledMenus, adjustDailyInventory, calculateInventory, calculateInventoryTotals, getApprovedMenuForDate, getBogotaISODate, getInventoryMenuDishes, getMenuDeleteBlockReason, migrateWorkflow, reconcileLegacyMenuAuthorizationRequests, recordWaste, selectCatalog, selectWasteHistory } from './src/workflow.js';

// --- STORAGE KEYS ---
const STORAGE_KEYS = {
  CATALOG: 'ata_catalog_v1',
  MENUS: 'ata_menus_v1',
  ORDERS: 'ata_orders_v1',
  EXPORTS: 'ata_exports_v1',
  SETTINGS: 'ata_settings_v1',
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
    customerName: 'Cliente de ejemplo Uno',
    phone: '12025550100',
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
    customerName: 'Cliente de ejemplo Dos',
    phone: '12025550101',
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
    customerName: 'Cliente de ejemplo Tres',
    phone: '12025550102',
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
    customerName: 'Cliente de ejemplo Cuatro',
    phone: '12025550103',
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
  return dish.image || dish.uploadedImage || dish.demoImage || 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=900&q=80';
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
  const orders = workflow.orders;
  const [exportHistory, setExportHistory] = useState(() => loadState(STORAGE_KEYS.EXPORTS, DEFAULT_EXPORTS));
  const [isAdminAuth, setIsAdminAuth] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [backendCatalog, setBackendCatalog] = useState([]);
  const [catalogCategories, setCatalogCategories] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogRefreshToken, setCatalogRefreshToken] = useState(0);
  const backendDishesRef = useRef([]);
  const [backendMenus, setBackendMenus] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState('');
  const [menuRefreshToken, setMenuRefreshToken] = useState(0);
  const [serverActiveMenu, setServerActiveMenu] = useState(null);
  const [publicAvailability, setPublicAvailability] = useState({});
  const [publicInventoryLoading, setPublicInventoryLoading] = useState(false);
  const [publicInventoryReady, setPublicInventoryReady] = useState(false);
  const [publicInventoryError, setPublicInventoryError] = useState('');
  const [publicInventoryRefreshToken, setPublicInventoryRefreshToken] = useState(0);
  const [backendOrders, setBackendOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [ordersRefreshToken, setOrdersRefreshToken] = useState(0);

  useEffect(() => { localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings)); }, [settings]);
  useEffect(() => {
    try {
      const localWorkflow = {
        ...workflow,
        catalog: workflow.catalog.filter((dish) => !dish.backendId),
        menus: workflow.menus.filter((menu) => !menu.backendId),
      };
      localStorage.setItem(STORAGE_KEYS.WORKFLOW, JSON.stringify(localWorkflow));
    } catch (error) {
      console.error('No fue posible guardar inventario, pedidos y menús:', error);
    }
  }, [workflow]);
  useEffect(() => { localStorage.setItem(STORAGE_KEYS.EXPORTS, JSON.stringify(exportHistory)); }, [exportHistory]);
  // Verificar la sesión real del administrador en Django.
  useEffect(() => {
    let active = true;

    const checkAdminSession = async () => {
      try {
        const session = await fetchSessionInfo();
        if (active) {
          setIsAdminAuth(Boolean(session.authenticated && session.is_staff && !session.must_change_password));
          setIsSuperAdmin(Boolean(session.is_superuser && !session.must_change_password));
          if (session.authenticated && session.is_staff && session.must_change_password) setView('password-change');
        }
      } catch (error) {
        console.error('Error verificando sesión:', error);

        if (active) {
          setIsAdminAuth(false);
        }
      } finally {
        if (active) setAuthChecking(false);
      }
    };

    checkAdminSession();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (authChecking) return undefined;
    let active = true;
    setCatalogLoading(true);
    setCatalogError('');

    const loadBackendCatalog = async () => {
      try {
        const data = await fetchCatalogData();
        if (!active) return;
        backendDishesRef.current = data.dishes;
        setCatalogCategories(data.categories);
        setBackendCatalog(data.dishes.map((dish) => normalizeCatalogDish(dish)));
        const nextWorkflow = mergeCatalogIntoWorkflow(workflowRef.current, data.dishes);
        workflowRef.current = nextWorkflow;
        setWorkflow(nextWorkflow);
      } catch (error) {
        if (active) {
          setCatalogError(error.message || 'No se pudo cargar el catálogo de Django.');
          if (error.status === 401 || error.status === 403) {
            try {
              const validSession = await fetchAdminSession();
              if (!validSession) {
                setIsAdminAuth(false);
                setView('login');
              }
            } catch {
              // El error del catálogo permanece visible aunque falle la consulta de sesión.
            }
          }
        }
      } finally {
        if (active) setCatalogLoading(false);
      }
    };

    loadBackendCatalog();
    return () => { active = false; };
  }, [authChecking, isAdminAuth, catalogRefreshToken]);

  // Menús operativos: la lista administrativa y la publicación pública vienen de Django.
  // Los registros históricos de localStorage se conservan y no se mezclan en estas vistas.
  useEffect(() => {
    let active = true;
    setMenuLoading(true);
    setMenuError('');
    const loadMenus = async () => {
      try {
        const activeRequest = fetchActiveMenu();
        const adminRequest = isAdminAuth ? fetchMenusAdmin() : Promise.resolve([]);
        const [published, managed] = await Promise.all([activeRequest, adminRequest]);
        if (!active) return;
        setBackendMenus(managed);
        setServerActiveMenu(published);
      } catch (error) {
        if (!active) return;
        setMenuError(error.message || 'No se pudo conectar con los menús de Django.');
        if (error.status === 401 || error.status === 403) {
          try {
            if (!await fetchAdminSession()) {
              setIsAdminAuth(false);
              setView('login');
            }
          } catch { /* Se conserva el error de carga para mostrar el estado del servidor. */ }
        }
      } finally {
        if (active) setMenuLoading(false);
      }
    };
    loadMenus();
    const refreshPublicMenu = async () => {
      try {
        const published = await fetchActiveMenu();
        if (!active) return;
        setServerActiveMenu(published);
      } catch (error) {
        if (active) setMenuError(error.message || 'No se pudo actualizar el menú publicado.');
      }
    };
    const interval = window.setInterval(refreshPublicMenu, 60_000);
    window.addEventListener('focus', refreshPublicMenu);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshPublicMenu);
    };
  }, [authChecking, isAdminAuth, menuRefreshToken]);

  // Public ordering reads only safe availability counts from PostgreSQL.
  useEffect(() => {
    if (!serverActiveMenu) {
      setPublicAvailability({});
      setPublicInventoryReady(false);
      setPublicInventoryError('');
      return undefined;
    }
    let active = true;
    let requestNumber = 0;
    const refreshAvailability = async () => {
      const thisRequest = ++requestNumber;
      setPublicInventoryLoading(true);
      setPublicInventoryError('');
      try {
        const availability = await fetchPublicInventoryAvailability(serverActiveMenu.date);
        if (active && thisRequest === requestNumber) {
          setPublicAvailability(availability);
          setPublicInventoryReady(true);
        }
      } catch (error) {
        if (active && thisRequest === requestNumber) {
          setPublicAvailability({});
          setPublicInventoryReady(false);
          setPublicInventoryError(error.message || 'No se pudo consultar la disponibilidad actual.');
        }
      } finally {
        if (active && thisRequest === requestNumber) setPublicInventoryLoading(false);
      }
    };
    refreshAvailability();
    const interval = window.setInterval(refreshAvailability, 30_000);
    window.addEventListener('focus', refreshAvailability);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshAvailability);
    };
  }, [serverActiveMenu?.backendId, serverActiveMenu?.version, serverActiveMenu?.date, publicInventoryRefreshToken]);

  // Los pedidos operativos se leen exclusivamente desde PostgreSQL.
  // Los pedidos históricos locales se conservan en workflow sin mezclarse aquí.
  useEffect(() => {
    if (authChecking || !isAdminAuth) {
      setBackendOrders([]);
      setOrdersLoading(false);
      setOrdersError('');
      return undefined;
    }
    let active = true;
    setOrdersLoading(true);
    setOrdersError('');
    fetchAdminOrders().then((data) => {
      if (active) setBackendOrders(data);
    }).catch(async (error) => {
      if (!active) return;
      setOrdersError(error.message || 'No se pudieron cargar los pedidos de PostgreSQL.');
      if (error.status === 401 || error.status === 403) {
        try {
          if (!await fetchAdminSession()) {
            setIsAdminAuth(false);
            setView('login');
          }
        } catch { /* El mensaje de pedidos conserva el fallo de conexión/autorización. */ }
      }
    }).finally(() => {
      if (active) setOrdersLoading(false);
    });
    return () => { active = false; };
  }, [authChecking, isAdminAuth, ordersRefreshToken]);




  useEffect(() => {
    const syncWorkflow = (event) => {
      if (event.key !== STORAGE_KEYS.WORKFLOW || !event.newValue) return;
      try {
        const next = JSON.parse(event.newValue);
        if (next?.schemaVersion === 3) {
          const merged = mergeCatalogIntoWorkflow(next, backendDishesRef.current);
          workflowRef.current = merged;
          setWorkflow(merged);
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

  useEffect(() => {
    if (view === 'admin' && !authChecking && !isAdminAuth) {
      setView('login');
    }
  }, [view, authChecking, isAdminAuth]);

  // Toast Notification
  const [toast, setToast] = useState(null);
  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const commitWorkflow = (transition, successMessage = '') => {
    try {
      let latest = mergeCatalogIntoWorkflow(workflowRef.current, backendDishesRef.current);
      const saved = localStorage.getItem(STORAGE_KEYS.WORKFLOW);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.schemaVersion === 3) latest = mergeCatalogIntoWorkflow(parsed, backendDishesRef.current);
      }
      const next = transition(latest);
      if (next === latest) return true;
      const localWorkflow = {
        ...next,
        catalog: next.catalog.filter((dish) => !dish.backendId),
        menus: next.menus.filter((menu) => !menu.backendId),
      };
      localStorage.setItem(STORAGE_KEYS.WORKFLOW, JSON.stringify(localWorkflow));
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
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderSubmissionError, setOrderSubmissionError] = useState('');
  const orderAttemptKey = useRef(null);
  const [customerForm, setCustomerForm] = useState({
    name: '', phone: '', address: '', notes: ''
  });

  // Active Published & Authorized Menu
  const activeMenu = serverActiveMenu;
  const activeMenuDishes = useMemo(() => {
    if (!serverActiveMenu) return [];
    return (serverActiveMenu.publishedSnapshot || serverActiveMenu.items || [])
      .filter((item) => item.active && item.menuAvailable)
      .map((item) => {
        const dish = workflow.catalog.find((entry) => entry.id === item.dishId);
        return {
          ...(dish || {}),
          ...item,
          id: item.dishId,
          available: publicInventoryReady ? Number(publicAvailability[Number(item.backendDishId)]) || 0 : 0,
        };
      });
  }, [workflow, publicAvailability, publicInventoryReady, serverActiveMenu]);

  // Cart helpers
  const addToCart = (dish, qty = 1, notes = '') => {
    const backendDishId = Number(dish.backendDishId ?? dish.backendId);
    const available = publicInventoryReady ? Math.max(0, Number(publicAvailability[backendDishId]) || 0) : 0;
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
    const dish = activeMenuDishes.find((item) => item.id === dishId);
    const available = publicInventoryReady ? Math.max(0, Number(dish?.available) || 0) : 0;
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

  // PostgreSQL confirms the order before the existing wa.me link is offered.
  const handleConfirmOrder = async (e) => {
    e.preventDefault();
    if (orderSubmitting) return;
    setOrderSubmissionError('');
    if (!customerForm.name.trim() || !customerForm.phone.trim() || !customerForm.address.trim()) {
      showToast('Por favor completa nombre, teléfono y dirección.', 'error');
      return;
    }
    if (!cart.length) {
      showToast('Agrega al menos un producto antes de registrar el pedido.', 'error');
      return;
    }
    if (!serverActiveMenu) {
      setOrderSubmissionError('No hay un menú publicado disponible. Actualiza la página e inténtalo de nuevo.');
      return;
    }
    if (!publicInventoryReady) {
      setOrderSubmissionError(publicInventoryError || 'Todavía no se pudo confirmar la disponibilidad del menú. Intenta nuevamente.');
      return;
    }
    const availabilityById = new Map(activeMenuDishes.map((dish) => [dish.id, dish.available]));
    const unavailable = cart.find((item) => !availabilityById.has(item.dishId) || item.qty > availabilityById.get(item.dishId));
    if (unavailable) {
      setOrderSubmissionError(`La disponibilidad de ${unavailable.name} cambió. Revisa el carrito antes de continuar.`);
      return;
    }
    setOrderSubmitting(true);
    try {
      const requestData = {
        menuId: serverActiveMenu.id,
        menuVersion: serverActiveMenu.version,
        customerName: customerForm.name.trim(),
        phone: customerForm.phone.trim(),
        address: customerForm.address.trim(),
        notes: customerForm.notes.trim(),
        items: cart.map((item) => ({ dishId: item.dishId, qty: item.qty, notes: item.notes || '' })),
      };
      const fingerprint = JSON.stringify(requestData);
      if (!orderAttemptKey.current || orderAttemptKey.current.fingerprint !== fingerprint) {
        orderAttemptKey.current = { fingerprint, key: crypto.randomUUID() };
      }
      const savedOrder = await createPublicOrder({ ...requestData, clientKey: orderAttemptKey.current.key });
      const waUrl = buildWhatsAppOrderUrl(savedOrder, settings.businessName, settings.whatsappNumber, formatDateReadable, formatCOP);
      setLastOrder({ ...savedOrder, waUrl });
      orderAttemptKey.current = null;
      setCart([]);
      setCheckoutStep('confirmed');
      showToast('Pedido guardado en PostgreSQL y pendiente de confirmación.');
    } catch (error) {
      setOrderSubmissionError(error.message || 'No se pudo guardar el pedido. Intenta nuevamente.');
      showToast(error.message || 'No se pudo guardar el pedido.', 'error');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const saveDishRecord = async (dish, editingId = null) => {
    try {
      const savedDish = await saveCatalogDish(dish, editingId);
      const nextBackendDishes = editingId
        ? backendDishesRef.current.map((item) => Number(item.id) === Number(savedDish.id) ? savedDish : item)
        : [savedDish, ...backendDishesRef.current];
      backendDishesRef.current = nextBackendDishes;
      setBackendCatalog(nextBackendDishes.map((item) => normalizeCatalogDish(item)));
      const merged = mergeCatalogIntoWorkflow(workflowRef.current, nextBackendDishes);
      workflowRef.current = merged;
      setWorkflow(merged);
      showToast(editingId ? 'Plato actualizado en el catálogo.' : 'Plato agregado al catálogo.');
      return true;
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        try {
          const validSession = await fetchAdminSession();
          if (!validSession) {
            setIsAdminAuth(false);
            setView('login');
            showToast('Tu sesión expiró. Inicia sesión para continuar.', 'error');
            return false;
          }
        } catch {
          // Se conserva y muestra el error original de la operación.
        }
      }
      showToast(error.message || 'No se pudo guardar el plato.', 'error');
      return false;
    }
  };
  const refreshManagedMenus = async () => {
    const [managed, published] = await Promise.all([fetchMenusAdmin(), fetchActiveMenu()]);
    setBackendMenus(managed);
    setServerActiveMenu(published);
    return true;
  };
  const runMenuOperation = async (operation, successMessage) => {
    try {
      await operation();
      try {
        await refreshManagedMenus();
      } catch (refreshError) {
        setMenuError(`La operación se guardó, pero no fue posible actualizar la lista: ${refreshError.message}`);
      }
      setMenuRefreshToken((value) => value + 1);
      showToast(successMessage);
      return true;
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        try {
          if (!await fetchAdminSession()) {
            setIsAdminAuth(false);
            setView('login');
            showToast('Tu sesión expiró. Inicia sesión para continuar.', 'error');
            return false;
          }
        } catch { /* Presentamos abajo el error original de la API. */ }
      }
      showToast(error.message || 'No se pudo completar la operación del menú.', 'error');
      return false;
    }
  };
  const saveMenuRecord = (form, menuId) => runMenuOperation(() => saveBackendMenuDraft(form, menuId), 'Borrador guardado en PostgreSQL.');
  const requestMenuApproval = (menuId) => runMenuOperation(() => requestBackendMenuApproval(menuId), 'Solicitud de autorización registrada.');
  const publishMenuVersion = (menuId) => runMenuOperation(() => approveMenu(menuId), 'Autorización registrada; menú publicado o programado.');
  const rejectMenuRequest = (menuId, reason) => runMenuOperation(() => rejectBackendMenu(menuId, reason), 'Solicitud rechazada con motivo registrado.');
  const cancelMenuProgram = (menuId) => runMenuOperation(() => cancelBackendMenuSchedule(menuId), 'Programación cancelada; se conservó el historial.');
  const withdrawMenuPublication = (menuId) => runMenuOperation(() => retireBackendMenu(menuId), 'Publicación retirada; se conservó el historial.');
  const removeMenuVersion = (menuId) => runMenuOperation(() => deleteBackendMenu(menuId), 'Operación de eliminación registrada en PostgreSQL.');
  const refreshBackendOrders = () => setOrdersRefreshToken((value) => value + 1);
  const runOrderOperation = async (operation, successMessage) => {
    try {
      await operation();
      showToast(successMessage);
      refreshBackendOrders();
      return true;
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        try {
          if (!await fetchAdminSession()) {
            setIsAdminAuth(false);
            setView('login');
          }
        } catch { /* Se muestra el error original de la petición. */ }
      }
      showToast(error.message || 'No se pudo actualizar el pedido.', 'error');
      return false;
    }
  };
  const saveOrderRecord = (orderId, changes) => runOrderOperation(
    () => updateAdminOrder(orderId, changes), 'Pedido actualizado en PostgreSQL con trazabilidad.',
  );
  const cancelDeliveryRecord = (orderId, reason) => runOrderOperation(
    () => cancelDeliveredAdminOrder(orderId, reason), 'Cancelación excepcional registrada en PostgreSQL.',
  );
  const handleAdminLogout = async () => {
    try {
      await logoutAdmin();
      setIsAdminAuth(false);
      setIsSuperAdmin(false);
      setView('home');
      setAdminSidebarOpen(false);
      showToast('Sesión cerrada correctamente.');
    } catch (error) {
      // Se bloquea el panel localmente aunque el servidor no haya confirmado
      // la revocación; el aviso permite distinguir un fallo de red.
      setIsAdminAuth(false);
      setIsSuperAdmin(false);
      setView('home');
      setAdminSidebarOpen(false);
      showToast(error.message || 'No se pudo confirmar el cierre de sesión.', 'error');
    }
  };

  const updateOrderStatus = (orderId, newStatus) => runOrderOperation(
    () => transitionAdminOrder(orderId, newStatus), `Pedido ${orderId} actualizado a "${newStatus}" en PostgreSQL.`,
  );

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

  const acceptSession = (session) => {
    setAuthChecking(false);
    setIsSuperAdmin(Boolean(session.is_superuser && !session.must_change_password));
    setIsAdminAuth(Boolean(session.authenticated && session.is_staff && !session.must_change_password));
    if (session.must_change_password) {
      setView('password-change');
      return;
    }
    setView('admin');
    setAdminTab('resumen');
    showToast('Bienvenido al panel administrativo de ATA Cocina Oculta.');
  };

  if (view === 'password-change') {
    return <RequiredPasswordChange onLogout={handleAdminLogout} onSuccess={async () => {
      const session = await fetchSessionInfo();
      if (!session.authenticated || session.must_change_password) throw new Error('No se pudo confirmar la sesión actualizada.');
      acceptSession(session);
    }} />;
  }

  // --- RENDER: LOGIN SCREEN ---
  if (view === 'login') {
    return (
      <AdminLoginScreen
        settings={settings}
        onBack={() => setView('home')}
        onSuccess={acceptSession}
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
              { id: 'configuracion', label: 'Configuración', icon: Settings },
              ...(isSuperAdmin ? [{ id: 'usuarios', label: 'Usuarios y accesos', icon: Users }] : [])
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
                  {item.id === 'pedidos' && backendOrders.filter(o => o.status === 'Pendiente de confirmación').length > 0 && (
                    <span className={`ml-auto text-[11px] px-2 py-0.5 rounded-full font-bold ${active ? 'bg-[#3D0808] text-[#D4AF37]' : 'bg-[#D4AF37] text-[#3D0808]'}`}>
                      {backendOrders.filter(o => o.status === 'Pendiente de confirmación').length}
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
              onClick={handleAdminLogout}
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
                  { id: 'configuracion', label: 'Configuración', icon: Settings },
                  ...(isSuperAdmin ? [{ id: 'usuarios', label: 'Usuarios y accesos', icon: Users }] : [])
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
                <button onClick={handleAdminLogout} className="w-full py-2.5 rounded-xl border border-red-400/30 text-red-200 text-sm">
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
                  {adminTab === 'usuarios' && 'Usuarios y accesos'}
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
            {adminTab === 'usuarios' && isSuperAdmin && <UsersAdmin onSessionExpired={() => {
              setIsAdminAuth(false); setIsSuperAdmin(false); setView('login');
            }} />}
            {adminTab === 'resumen' && (
              <AdminDashboard
                activeMenu={activeMenu}
                setAdminTab={setAdminTab}
                onSessionExpired={() => { setIsAdminAuth(false); setView('login'); }}
              />
            )}
            {adminTab === 'menus' && (
              <AdminMenus
                menus={backendMenus}
                catalog={backendCatalog}
                loading={menuLoading}
                error={menuError}
                onRefresh={() => setMenuRefreshToken((value) => value + 1)}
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
                catalog={backendCatalog}
                categories={catalogCategories}
                loading={catalogLoading}
                error={catalogError}
                onRefresh={() => setCatalogRefreshToken((value) => value + 1)}
                saveDish={saveDishRecord}
                showToast={showToast}
              />
            )}
            {adminTab === 'pedidos' && (
              <AdminOrders
                orders={backendOrders}
                loading={ordersLoading}
                error={ordersError}
                onRefresh={refreshBackendOrders}
                updateOrderStatus={updateOrderStatus}
                saveOrder={saveOrderRecord}
                cancelDelivery={cancelDeliveryRecord}
              />
            )}
            {adminTab === 'inventario' && (
              <AdminInventoryServer showToast={showToast} />
            )}
            {adminTab === 'reportes' && (
              <AdminReports
                settings={settings}
                showToast={showToast}
              />
            )}
            {adminTab === 'exportaciones' && (
              <AdminExports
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
          loading={menuLoading}
          error={menuError || publicInventoryError}
          inventoryError={publicInventoryError}
          availabilityReady={publicInventoryReady}
          inventoryLoading={publicInventoryLoading}
          retryInventory={() => setPublicInventoryRefreshToken(value => value + 1)}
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
                      placeholder="Ej: +1 202 555 0100"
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
              {checkoutStep === 'form' && orderSubmissionError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">{orderSubmissionError}</div>}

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
                      disabled={orderSubmitting}
                      className="flex-1 min-h-11 py-3 rounded-full bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] font-bold text-sm transition shadow-md disabled:opacity-60"
                    >
                      {orderSubmitting ? 'Guardando pedido…' : 'Finalizar y generar WhatsApp'}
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
function PublicMenuView({ activeMenu, dishes, loading, error, inventoryError, availabilityReady, inventoryLoading, retryInventory, addToCart, cartCount, cartTotal, openCart, settings }) {
  const [dishNotes, setDishNotes] = useState({});
  const [dishQty, setDishQty] = useState({});

  const regulars = dishes.filter(d => !d.isSpecial);
  const specials = dishes.filter(d => d.isSpecial);

  const renderCard = (dish) => {
    const qty = dishQty[dish.id] || 1;
    const notes = dishNotes[dish.id] || '';
    const soldOut = !availabilityReady || dish.available <= 0;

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
            {!availabilityReady ? inventoryLoading ? 'Consultando disponibilidad…' : error ? 'No se pudo confirmar disponibilidad' : 'Disponibilidad no disponible' : soldOut ? 'Agotado por hoy' : dish.available <= dish.minStock ? `Disponibilidad limitada · ${dish.available} porciones` : `${dish.available} porciones disponibles`}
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
              {!availabilityReady ? 'Consultar' : soldOut ? 'Agotado' : 'Agregar'}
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
          <h2 className="text-xl font-bold text-[#3D0808]">{loading ? 'Consultando el menú publicado…' : error ? 'No fue posible consultar el menú' : 'No hay un menú publicado en este momento'}</h2>
          <p className="text-sm text-stone-600 mt-1">{error || (loading ? 'Conectando con el servidor.' : 'Vuelve pronto o escríbenos por WhatsApp para consultar disponibilidad.')}</p>
        </div>
      ) : (
        <div className="space-y-12">
          {!availabilityReady && !inventoryLoading && inventoryError && <div role="alert" className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"><span>{inventoryError}</span><button type="button" onClick={retryInventory} className="min-h-10 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold">Reintentar disponibilidad</button></div>}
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
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const identifier = email.trim();

    if (!identifier || !password) {
      setError('Por favor ingresa usuario y contraseña.');
      return;
    }

    setLoading(true);

    try {
      const session = await loginAdmin(identifier, password);

      setPassword('');
      onSuccess(session);

    } catch (err) {
      setError(err.message || 'Ocurrió un error al conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-gradient-to-br from-[#3D0808] via-[#4E0D0D] to-[#2B0606] flex items-center justify-center p-4"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      <div className="w-full max-w-md bg-[#FDF9F2] rounded-3xl shadow-2xl border border-[#C9A461]/50 p-6 sm:p-8">
        <div className="text-center mb-6">
          <h1
            className="text-4xl font-semibold text-[#4E0D0D]"
            style={{ fontFamily: "'Playfair Display', serif" }}
          >
            ATA
          </h1>
          <p className="text-xs uppercase tracking-[0.25em] text-[#C9A461] font-semibold">
            Cocina Oculta
          </p>
          <p className="text-sm text-stone-600 mt-3">
            Acceso exclusivo para administradores
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#3D0808] mb-1">
              Correo o usuario
            </label>
            <input
              type="text"
              autoComplete="username"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="Ingresa tu usuario o correo"
              disabled={loading}
              className="w-full px-4 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D] disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#3D0808] mb-1">
              Contraseña
            </label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Ingresa tu contraseña"
                disabled={loading}
                className="w-full px-4 py-2.5 pr-10 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:border-[#4E0D0D] disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-[#4E0D0D]"
                aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPass
                  ? <EyeOff className="w-4 h-4" />
                  : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-full bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] font-bold text-sm transition shadow-md disabled:opacity-60 disabled:cursor-wait"
          >
            {loading ? 'Verificando acceso...' : 'Iniciar sesión'}
          </button>
        </form>

        <button
          onClick={onBack}
          disabled={loading}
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
function AdminDashboard({ activeMenu, setAdminTab, onSessionExpired }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [date, setDate] = useState(todayISO);

  useEffect(() => {
    const syncDate = () => setDate(todayISO());
    window.addEventListener('focus', syncDate);
    const timer = window.setInterval(syncDate, 60000);
    return () => {
      window.removeEventListener('focus', syncDate);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setReport(null);
    const load = async () => {
      try {
        const result = await fetchDashboardReport(date);
        if (active) setReport(result);
      } catch (failure) {
        if (!active) return;
        setError(failure.message || 'No se pudo cargar el resumen.');
        if (failure.status === 401 || failure.status === 403) {
          try {
            if (!await fetchAdminSession() && active) onSessionExpired();
          } catch { /* La consulta conserva su mensaje de error. */ }
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [date, refresh]);

  const dashboard = report?.dashboard;
  const statuses = ['Pendiente de confirmación', 'Confirmado', 'En preparación', 'Entregado', 'Cancelado'];
  const chart = dashboard?.chart_sales || [];
  const refreshReport = () => setRefresh(value => value + 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-stone-600">Jornada {formatDateReadable(date)} · America/Bogota</p>
        <button type="button" onClick={refreshReport} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-semibold text-[#4E0D0D] disabled:opacity-50">
          <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} /> Actualizar
        </button>
      </div>
      {loading && <p role="status" className="rounded-xl border border-stone-200 bg-white p-5 text-sm text-stone-600">Cargando resumen de PostgreSQL…</p>}
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p>{error}</p><button type="button" onClick={refreshReport} className="mt-2 font-semibold underline">Reintentar</button></div>}
      {report && dashboard && <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KpiCard title="Ingresos del día" value={formatCOP(report.revenue)} subtitle={report.deliveredCount + ' pedidos entregados'} accent />
          <KpiCard title="Pedidos recibidos" value={dashboard.received_count} subtitle="Registrados en la jornada" />
          <KpiCard title="Porciones vendidas" value={report.portionsSold} subtitle="Entregas vigentes" />
          <KpiCard title="Ticket promedio" value={formatCOP(report.averageTicket)} subtitle="Pedidos entregados" />
          <KpiCard title="Por confirmar" value={dashboard.status_counts[statuses[0]] || 0} subtitle="Pedidos pendientes" warn={dashboard.status_counts[statuses[0]] > 0} />
          <KpiCard title="Porciones disponibles" value={report.inventory?.available ?? '—'} subtitle={report.inventory ? 'Inventario de la jornada' : 'Sin inventario registrado'} />
          <KpiCard title="Reservas activas" value={dashboard.manual_reservations.count + dashboard.order_reservations.count} subtitle={(dashboard.manual_reservations.portions + dashboard.order_reservations.portions) + ' porciones reservadas'} />
        </div>
        <section className="rounded-2xl border border-stone-200 bg-white p-5">
          <h3 className="mb-3 font-bold text-[#3D0808]">Pedidos por estado</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {statuses.map(status => <div key={status} className="rounded-xl bg-[#FDF9F2] p-3"><p className="text-xs text-stone-600">{status}</p><p className="mt-1 font-bold text-[#3D0808]">{dashboard.status_counts[status] || 0}</p></div>)}
          </div>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#4E0D0D] text-[#D4AF37]"><ShieldCheck className="h-5 w-5" /></div>
            <div><p className="text-sm font-bold text-[#3D0808]">{activeMenu ? 'Menú activo: ' + activeMenu.title + ' (v' + activeMenu.version + ')' : 'No hay menú publicado'}</p><p className="text-xs text-stone-500">Gestión de publicaciones y exportaciones</p></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setAdminTab('menus')} className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold">Gestionar menús</button>
            <button onClick={() => setAdminTab('exportaciones')} className="rounded-xl bg-[#4E0D0D] px-4 py-2 text-xs font-semibold text-[#E5C787]">Exportar menú PNG</button>
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-2">
            <h3 className="mb-4 font-bold text-[#3D0808]">Ingresos por ventas · últimos 7 días</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%"><BarChart data={chart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={v => '$' + v / 1000 + 'k'} />
                <Tooltip formatter={val => formatCOP(val)} />
                <Bar dataKey="revenue" name="Ingresos" fill="#4E0D0D" radius={[8, 8, 0, 0]} />
              </BarChart></ResponsiveContainer>
            </div>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="mb-4 font-bold text-[#3D0808]">Platos más vendidos hoy</h3>
            {report.products.length ? report.products.slice(0, 4).map(dish => <div key={dish.id} className="flex justify-between gap-3 border-b border-stone-100 py-2 text-sm"><span className="font-semibold text-[#3D0808]">{dish.name}</span><span className="text-stone-500">{dish.portions} vendidos</span></div>) : <p className="text-sm text-stone-500">Sin ventas entregadas en la jornada.</p>}
          </div>
        </div>
        <section className="rounded-2xl border border-stone-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-bold text-[#3D0808]">Últimos pedidos de la jornada</h3><button onClick={() => setAdminTab('pedidos')} className="text-xs font-semibold text-[#4E0D0D] underline">Ver pedidos</button></div>
          {dashboard.recent_orders.length ? dashboard.recent_orders.map(order => <div key={order.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 py-2 text-xs"><span className="font-semibold text-[#3D0808]">{order.id} · {order.origin === 'manual' ? 'Manual' : 'Público'}</span><span>{order.status}</span><strong>{formatCOP(order.total)}</strong></div>) : <p className="text-sm text-stone-500">No hay pedidos registrados en la jornada.</p>}
        </section>
      </>}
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
function AdminMenus({ menus, catalog, loading, error, onRefresh, saveMenu, requestApproval, publishMenu, rejectMenu, cancelSchedule, retireMenu, deleteMenu, getDeleteBlockReason, showToast, setAdminTab }) {
  const emptyForm = { title: '', date: todayISO(), notes: '', scheduledAt: '', items: [] };
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [confirmAction, setConfirmAction] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [saving, setSaving] = useState(false);
  const loadToken = useRef(0);
  const runAction = async (action, ...args) => {
    if (saving) return false;
    setSaving(true);
    try { return await action(...args); } finally { setSaving(false); }
  };

  const startEdit = (menu) => {
    setEditingId(menu.id);
    setForm({ title: menu.title, date: menu.date, notes: menu.notes || '', scheduledAt: toDateTimeLocal(menu.scheduledAt), items: structuredClone(menu.items || []) });
    setCreating(true);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (!editingId && menus.some(menu => menu.date === form.date)) {
      showToast('Ya existe un menú para esta fecha. Edita el menú existente.', 'error');
      return;
    }
    setSaving(true);
    const saved = await saveMenu(form, editingId);
    setSaving(false);
    if (saved) {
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

      <div className="rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] p-3 text-xs text-stone-600">
        Los menús que ya existían en este navegador permanecen en localStorage para conservar sus referencias históricas. Esta pantalla gestiona exclusivamente menús de PostgreSQL; no se importan datos automáticamente.
      </div>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><p>{error}</p><button type="button" onClick={onRefresh} className="mt-2 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold">Reintentar conexión</button></div>}
      {loading && <p role="status" className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">Cargando menús y versiones desde Django…</p>}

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
          {(form.date > todayISO() || form.scheduledAt) && (
            <div>
              <label className="block text-xs font-bold mb-1">Fecha y hora de publicación · America/Bogota</label>
              <input
                type="datetime-local"
                required={form.date > todayISO()}
                value={form.scheduledAt}
                onChange={event => setForm({ ...form, scheduledAt: event.target.value })}
                className="w-full sm:max-w-sm px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
              <p className="mt-1 text-[11px] text-stone-500">Los menús futuros requieren autorización y hora programada. Se activan en la primera consulta pública o administrativa después de esa hora.</p>
            </div>
          )}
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
              {catalog.length === 0 && <p className="sm:col-span-2 lg:col-span-3 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-600">{loading ? 'Cargando platos desde PostgreSQL…' : 'No hay platos en PostgreSQL para añadir. Crea primero el plato en Catálogo.'}</p>}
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
            <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-[#4E0D0D] text-[#E5C787] text-sm font-semibold disabled:opacity-60">
              {saving ? 'Guardando…' : 'Guardar borrador en PostgreSQL'}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4">
        {!loading && !error && groupedMenus.length === 0 && <p className="rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-600">Aún no hay menús operativos en PostgreSQL. Crea un borrador para iniciar el flujo de autorización.</p>}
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
                <button disabled={saving} onClick={() => runAction(requestApproval, menu.id)} className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50">
                  <ShieldCheck className="w-4 h-4" /> Solicitar autorización
                </button>
              )}
              {menu.status === 'Pendiente de autorización' && (
                <>
                <button onClick={() => startEdit(menu)} className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 text-xs font-semibold flex items-center gap-1.5"><FileText className="w-4 h-4" /> Editar menú</button>
                <button disabled={saving} onClick={() => runAction(publishMenu, menu.id)} className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50">
                  <ShieldCheck className="w-4 h-4" /> {menu.date > todayISO() ? 'Autorizar y programar' : 'Autorizar y publicar'}
                </button>
                <button onClick={() => { setRejectTarget(menu); setRejectReason(''); }} className="px-4 py-2 rounded-xl border border-red-300 text-red-700 text-xs font-semibold">Rechazar</button>
                </>
              )}
              {menu.status === 'Borrador' && <button onClick={() => setConfirmAction({ menu, kind: 'delete' })} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Retirar borrador</button>}
              {menu.status === 'Pendiente de autorización' && <button onClick={() => setConfirmAction({ menu, kind: 'delete' })} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Retirar solicitud</button>}
              {menu.status === 'Rechazado' && <button onClick={() => setConfirmAction({ menu, kind: 'delete' })} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Retirar menú</button>}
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
      {confirmAction && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="menu-confirm-title"><div className="w-full max-w-md rounded-2xl bg-[#FDF9F2] p-5 shadow-2xl"><h3 id="menu-confirm-title" className="text-lg font-bold text-[#3D0808]">{confirmAction.kind === 'delete' ? 'Confirmar eliminación o retiro' : confirmAction.kind === 'cancel' ? 'Cancelar programación' : 'Retirar publicación'}</h3><p className="mt-2 text-sm text-stone-700"><strong>{formatDateReadable(confirmAction.menu.date)} · {confirmAction.menu.title}</strong></p><p className="mt-2 text-sm text-stone-600">{confirmAction.kind === 'delete' ? (getDeleteBlockReason(confirmAction.menu.id) || 'El registro se retirará conservando su historial; no se borrarán pedidos, inventario ni movimientos.') : 'Se conservará la versión y su historial.'}</p><div className="mt-5 flex flex-wrap justify-end gap-2"><button disabled={saving} onClick={() => setConfirmAction(null)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">Volver</button><button disabled={saving || (confirmAction.kind === 'delete' && Boolean(getDeleteBlockReason(confirmAction.menu.id)))} onClick={async () => { const { menu, kind } = confirmAction; const action = kind === 'delete' ? deleteMenu : kind === 'cancel' ? cancelSchedule : retireMenu; const ok = await runAction(action, menu.id); if (ok) setConfirmAction(null); }} className="min-h-11 rounded-xl bg-[#4E0D0D] px-4 text-sm font-semibold text-[#E5C787] disabled:opacity-40">{saving ? 'Guardando…' : 'Confirmar'}</button></div></div></div>}
      {rejectTarget && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="menu-reject-title"><form onSubmit={async (event) => { event.preventDefault(); if (await runAction(rejectMenu, rejectTarget.id, rejectReason)) setRejectTarget(null); }} className="w-full max-w-md rounded-2xl bg-[#FDF9F2] p-5 shadow-2xl"><h3 id="menu-reject-title" className="text-lg font-bold text-[#3D0808]">Rechazar solicitud</h3><p className="mt-2 text-sm text-stone-700">{formatDateReadable(rejectTarget.date)} · {rejectTarget.title}</p><label className="mt-4 block text-sm font-semibold">Motivo obligatorio<textarea required minLength={3} value={rejectReason} onChange={event => setRejectReason(event.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-3" /></label><div className="mt-5 flex justify-end gap-2"><button disabled={saving} type="button" onClick={() => setRejectTarget(null)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">Volver</button><button disabled={saving} type="submit" className="min-h-11 rounded-xl bg-red-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Guardando…' : 'Rechazar menú'}</button></div></form></div>}
    </div>
  );
}

// ==========================================
// ADMIN MODULE 3: CATÁLOGO DE PLATOS (REAL DEVICE UPLOAD)
// ==========================================
function AdminCatalog({ catalog, categories, loading, error, onRefresh, saveDish, showToast }) {
  const [editingId, setEditingId] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [clearImage, setClearImage] = useState(false);
  const fileInputRef = useRef(null);
  const previewUrlRef = useRef(null);

  const emptyForm = {
    name: '', description: '', price: 22000, active: true, isSpecial: false,
    uploadedImage: null, objectPosition: 'center'
  };
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    const lunch = categories.find((category) => category.name.toLocaleLowerCase('es-CO') === 'almuerzos');
    if (lunch && !categoryId) setCategoryId(String(lunch.id));
  }, [categories, categoryId]);

  const clearPreview = () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
  };

  useEffect(() => () => clearPreview(), []);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    const valid = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!valid.includes(file.type)) {
      setUploadError('Formato no válido. Usa JPG, JPEG, PNG o WEBP.');
      e.target.value = '';
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setUploadError('La imagen es muy pesada (máximo 4 MB).');
      e.target.value = '';
      return;
    }
    setUploading(true);
    clearPreview();
    const previewUrl = URL.createObjectURL(file);
    previewUrlRef.current = previewUrl;
    setImageFile(file);
    setClearImage(false);
    setForm(prev => ({ ...prev, uploadedImage: previewUrl }));
    setUploading(false);
    showToast('Fotografía cargada y lista para guardar.');
  };

  const resetForm = () => {
    clearPreview();
    setForm(emptyForm);
    setEditingId(null);
    setImageFile(null);
    setClearImage(false);
    setUploadError('');
    const lunch = categories.find((category) => category.name.toLocaleLowerCase('es-CO') === 'almuerzos');
    setCategoryId(lunch ? String(lunch.id) : '');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('El nombre del plato es obligatorio.', 'error');
      return;
    }
    if (!categoryId) {
      showToast('La categoría Almuerzos no está disponible en Django.', 'error');
      return;
    }
    if (!Number.isFinite(Number(form.price)) || Number(form.price) <= 0) {
      showToast('Ingresa un precio mayor que cero.', 'error');
      return;
    }
    setSaving(true);
    const saved = await saveDish({
      ...form,
      price: Number(form.price),
      categoryId: Number(categoryId),
      imageFile,
      clearImage,
    }, editingId);
    setSaving(false);
    if (saved) resetForm();
  };

  const startEdit = (dish) => {
    clearPreview();
    setEditingId(dish.backendId);
    setCategoryId(String(dish.categoryId || ''));
    setImageFile(null);
    setClearImage(false);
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
                  <button type="button" onClick={() => { clearPreview(); setImageFile(null); setClearImage(true); setForm(prev => ({ ...prev, uploadedImage: null })); }} className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-semibold">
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

        <div>
          <label className="block text-xs font-bold text-[#3D0808] mb-1">Categoría</label>
          <select required value={categoryId} onChange={event => setCategoryId(event.target.value)} disabled={saving || loading} className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm disabled:bg-stone-100">
            <option value="">Selecciona una categoría</option>
            {categories.filter(category => category.name.toLocaleLowerCase('es-CO') === 'almuerzos' && (category.is_active || String(category.id) === categoryId)).map(category => <option key={category.id} value={category.id}>{category.name}{category.is_active ? '' : ' (inactiva)'}</option>)}
          </select>
          {!categories.some(category => category.name.toLocaleLowerCase('es-CO') === 'almuerzos' && category.is_active) && !loading && <p className="mt-1 text-xs text-amber-800">La categoría activa “Almuerzos” no está disponible en PostgreSQL.</p>}
        </div>

        {/* 5. Disponibilidad */}
        <div className="flex items-center gap-4 text-xs font-semibold">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.active} disabled={saving} onChange={e => setForm({ ...form, active: e.target.checked })} className="rounded" />
            5. Activo / Disponible
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.isSpecial} disabled={saving} onChange={e => setForm({ ...form, isSpecial: e.target.checked })} className="rounded" />
            Especial / Bebida
          </label>
        </div>

        {/* 7. Guardar */}
        <div className="flex gap-2">
          <button type="submit" disabled={saving || uploading || loading || !categoryId} className="flex-1 py-2.5 rounded-xl bg-[#4E0D0D] hover:bg-[#3D0808] text-[#E5C787] font-bold text-sm disabled:opacity-60 disabled:cursor-wait">
            {saving ? 'Guardando en PostgreSQL…' : `7. ${editingId ? 'Actualizar plato' : 'Guardar plato'}`}
          </button>
          {editingId && (
            <button type="button" disabled={saving} onClick={resetForm} className="px-4 py-2.5 rounded-xl border border-stone-300 text-sm disabled:opacity-50">
              Cancelar
            </button>
          )}
        </div>
      </form>

      {/* Catalog List */}
      <div className="lg:col-span-7 space-y-3">
        <div className="rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] p-3 text-xs text-stone-600">
          El catálogo de esta lista se consulta desde Django. Los datos que ya estaban guardados en este navegador se conservan para proteger menús, pedidos e inventario históricos; no se copian automáticamente a PostgreSQL.
        </div>
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><p>{error}</p><button type="button" onClick={onRefresh} className="mt-2 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold">Reintentar conexión</button></div>}
        {loading && <p role="status" className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">Cargando catálogo desde Django…</p>}
        {!loading && !error && catalog.length === 0 && <p className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">No hay platos registrados en PostgreSQL. Los datos de demostración no se cargan automáticamente.</p>}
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
                {dish.active ? 'Activo' : 'Inactivo'} · {dish.categoryName || 'Almuerzos'} · {dish.isSpecial ? 'Especial' : 'Regular'}
              </p>
            </div>
            <button disabled={saving} onClick={() => startEdit(dish)} className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold hover:bg-stone-50 shrink-0 disabled:opacity-50">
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
function AdminOrders({ orders, loading, error, onRefresh, updateOrderStatus, saveOrder, cancelDelivery }) {
  const [filterStatus, setFilterStatus] = useState('Todos');
  const [editing, setEditing] = useState(null);
  const [deliveryToCancel, setDeliveryToCancel] = useState(null);
  const [deliveryReason, setDeliveryReason] = useState('');
  const [addingDishId, setAddingDishId] = useState('');
  const statuses = ['Todos', 'Pendiente de confirmación', 'Confirmado', 'En preparación', 'Entregado', 'Cancelado'];

  const filtered = filterStatus === 'Todos' ? orders : orders.filter(o => o.status === filterStatus);

  const startEdit = (order) => {
    setEditing(structuredClone(order));
    setAddingDishId(order.availableMenuItems?.[0]?.id || '');
  };

  const updateItem = (index, field, value) => setEditing((current) => ({
    ...current,
    items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value, subtotal: field === 'qty' ? item.price * Number(value) : item.subtotal } : item)
  }));

  const addDish = () => {
    const dish = editing.availableMenuItems?.find((item) => item.id === addingDishId);
    if (!dish) return;
    const existingIndex = editing.items.findIndex((item) => item.dishId === dish.id);
    if (existingIndex >= 0) {
      updateItem(existingIndex, 'qty', editing.items[existingIndex].qty + 1);
      return;
    }
    setEditing((current) => ({ ...current, items: [...current.items, { dishId: dish.id, name: dish.name, price: dish.price, unitPrice: dish.price, qty: 1, subtotal: dish.price, notes: '' }] }));
  };

  const submitEdit = async (event) => {
    event.preventDefault();
    if (!editing.items.length) return;
    const saved = await saveOrder(editing.id, editing);
    if (saved) setEditing(null);
  };

  const submitDeliveryCancellation = async (event) => {
    event.preventDefault();
    if (!deliveryReason.trim()) return;
    const saved = await cancelDelivery(deliveryToCancel.id, deliveryReason.trim());
    if (saved) {
      setDeliveryToCancel(null);
      setDeliveryReason('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] px-4 py-3">
        <div><p className="text-sm font-bold text-[#3D0808]">Pedidos operativos · PostgreSQL</p><p className="text-xs text-stone-600">Los pedidos históricos del navegador se conservan aparte y no se mezclan con esta lista.</p></div>
        <button type="button" onClick={onRefresh} disabled={loading} className="min-h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-[#4E0D0D] disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />Actualizar</button>
      </div>
      {error && <div role="alert" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"><span>{error}</span><button type="button" onClick={onRefresh} className="min-h-10 rounded-lg border border-red-300 px-3 py-2 text-xs font-bold">Reintentar</button></div>}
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
        {loading && orders.length === 0 && <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">Cargando pedidos desde PostgreSQL…</div>}
        {!loading && !error && filtered.length === 0 && <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">No hay pedidos para este filtro.</div>}
        {filtered.map(order => (
          <div key={order.id} className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-sm text-[#3D0808]">{order.id}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${order.origin === 'manual' ? 'bg-amber-100 text-amber-900' : 'bg-stone-100 text-stone-700'}`}>{order.origin === 'manual' ? 'Manual' : 'Público'}</span>
                <StatusBadge status={order.status} />
              </div>
              <span className="text-base font-bold text-[#4E0D0D]">{formatCOP(order.total)}</span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs text-stone-600">
              <div>
                <p><strong>{order.origin === 'manual' ? 'Referencia:' : 'Cliente:'}</strong> {order.customerReference || order.customerName || 'Venta de mostrador'}</p>
                {order.origin !== 'manual' && <><p><strong>Tel:</strong> {order.phone}</p><p><strong>Dirección:</strong> {order.address}</p></>}
                <p><strong>Fecha:</strong> {new Date(order.createdAt).toLocaleString('es-CO')}</p>
                <p><strong>Menú:</strong> {formatDateReadable(order.menuDate)} · v{order.menuVersion}</p>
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
              <select value={addingDishId} onChange={event => setAddingDishId(event.target.value)} disabled={!editing.availableMenuItems?.length} className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm">{(editing.availableMenuItems || []).map(dish => <option key={dish.id} value={dish.id}>{dish.name} · {formatCOP(dish.price)}</option>)}</select>
              <button type="button" onClick={addDish} disabled={!editing.availableMenuItems?.length} className="min-h-10 px-4 py-2 rounded-lg border border-stone-300 text-sm font-semibold disabled:opacity-50">Añadir producto</button>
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
      {menu?.backendId && <p className="rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] p-3 text-xs text-stone-600">El menú publicado se lee desde Django. Preparaciones y movimientos de esta jornada continúan guardándose localmente; el sistema conserva una copia del menú en el snapshot del inventario y no importa pedidos ni existencias a PostgreSQL.</p>}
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
function AdminInventoryServer({ showToast }) {
  const [date, setDate] = useState(todayISO());
  const [daily, setDaily] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historicalEditEnabled, setHistoricalEditEnabled] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [customerReference, setCustomerReference] = useState('');
  const [reservationNotes, setReservationNotes] = useState('');
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const loadToken = useRef(0);
  const operationKeys = useRef(new Map());
  const reservationKeys = useRef(new Map());
  const isHistorical = date < todayISO();
  const controlsDisabled = (isHistorical && !historicalEditEnabled) || saving;

  const load = async () => {
    const requestId = ++loadToken.current;
    setLoading(true);
    setError('');
    setDaily(null);
    try {
      const result = await fetchInventoryDay(date);
      if (requestId === loadToken.current) setDaily(result);
    } catch (loadError) {
      if (requestId === loadToken.current) {
        setError(loadError.message || 'No se pudo cargar el inventario de PostgreSQL.');
        if (loadError.status === 401) showToast('Tu sesión administrativa expiró. Inicia sesión nuevamente.', 'error');
      }
    } finally {
      if (requestId === loadToken.current) setLoading(false);
    }
  };
  useEffect(() => { load(); }, [date]);

  const rows = daily?.balances || [];
  const totals = daily?.totals || { prepared: 0, available: 0, reserved: 0, sold: 0, waste: 0, discrepancy: 0 };
  const reconciliationDelta = totals.prepared - totals.available - totals.reserved - totals.sold - totals.waste;
  const reconciled = reconciliationDelta === 0 && totals.discrepancy === 0;
  const openAction = (type, row) => {
    setDialog({ type, row });
    setQuantity(type === 'prepared' ? String(row.prepared) : type === 'available' ? String(row.available) : '1');
    setReason(''); setCustomerReference(''); setReservationNotes(''); setReview(false);
  };
  const closeDialog = () => { setDialog(null); setReview(false); setReason(''); };
  const getKey = (map, signature) => {
    if (!map.has(signature)) map.set(signature, globalThis.crypto.randomUUID());
    return map.get(signature);
  };
  const runMutation = async (operation, successMessage) => {
    setSaving(true);
    setError('');
    try {
      const result = await operation();
      closeDialog();
      showToast(typeof successMessage === 'function' ? successMessage(result) : successMessage);
      await load();
      return true;
    } catch (mutationError) {
      setError(mutationError.message || 'No se pudo guardar el movimiento.');
      showToast(mutationError.message || 'No se pudo guardar el movimiento.', 'error');
      return false;
    } finally { setSaving(false); }
  };
  const confirmAdjustment = () => {
    const raw = String(quantity).trim();
    const amount = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(amount) || amount < 0) {
      setError('Ingresa una cantidad entera no negativa.'); return;
    }
    if (!reason.trim()) { setError('La observación es obligatoria para guardar el movimiento.'); return; }
    const { type, row } = dialog;
    if ((type === 'sold' || type === 'waste') && amount < 1) { setError('Ingresa al menos una porción.'); return; }
    if ((type === 'sold' || type === 'waste') && amount > row.available) { setError(`La cantidad supera las ${row.available} porciones disponibles.`); return; }
    if (type === 'sold') {
      const signature = JSON.stringify([date, row.dish.backendId, 'manual-sale', amount, customerReference.trim(), reason.trim()]);
      const key = getKey(operationKeys.current, signature);
      void runMutation(async () => {
        const order = await createManualSale(date, row.dish.backendId, {
          quantity: amount, customerReference: customerReference.trim(), reason: reason.trim(), clientKey: key,
        });
        operationKeys.current.delete(signature);
        return order;
      }, order => `Venta guardada como pedido manual ${order.id}.`);
      return;
    }
    const movementQuantity = type === 'waste' ? row.waste + amount : amount;
    const signature = JSON.stringify([date, row.dish.backendId, type, movementQuantity, reason.trim()]);
    const key = getKey(operationKeys.current, signature);
    void runMutation(async () => {
      await adjustBackendInventory(date, row.dish.backendId, type, movementQuantity, reason.trim(), key);
      operationKeys.current.delete(signature);
    }, type === 'waste' ? 'Desperdicio registrado.' : 'Inventario actualizado con trazabilidad.');
  };
  const confirmManualReservation = () => {
    const amount = Number(String(quantity).trim());
    if (!Number.isSafeInteger(amount) || amount < 1) { setError('La cantidad debe ser un entero positivo.'); return; }
    if (!customerReference.trim()) { setError('Indica el cliente o una referencia.'); return; }
    const row = dialog.row;
    if (!window.confirm(`¿Registrar ${amount} porción(es) para ${customerReference.trim()}? Si faltan preparadas, quedarán pendientes.`)) return;
    const signature = JSON.stringify([date, row.dish.backendId, customerReference.trim(), amount, reservationNotes.trim()]);
    const key = getKey(reservationKeys.current, signature);
    void runMutation(async () => {
      const result = await createManualReservation(date, row.dish.backendId, {
        clientKey: key, customerReference: customerReference.trim(), quantity: amount, notes: reservationNotes.trim(),
      });
      reservationKeys.current.delete(signature);
      if (result.allocated_quantity < result.quantity) {
        showToast(`Reserva creada: ${result.quantity - result.allocated_quantity} porción(es) quedan pendientes de preparación.`, 'success');
      }
    }, 'Reserva manual registrada.');
  };
  const reservationAction = (reservation, action) => {
    const actionReason = window.prompt(action === 'cancel' ? 'Motivo para cancelar esta reserva:' : 'Observación de entrega:');
    if (!actionReason?.trim() || !window.confirm(action === 'cancel' ? '¿Cancelar esta reserva y liberar las porciones asignadas?' : '¿Registrar la entrega y venta de esta reserva?')) return;
    const signature = JSON.stringify([reservation.id, action, actionReason.trim()]);
    const key = getKey(operationKeys.current, signature);
    void runMutation(async () => {
      const result = await actOnManualReservation(reservation.id, action, actionReason.trim(), key);
      operationKeys.current.delete(signature);
      return result;
    }, action === 'cancel' ? 'Reserva cancelada; porciones liberadas.' : result => `Reserva entregada como pedido manual ${result.order_id}.`);
  };
  const statusFor = (row) => row.available === 0 ? 'Agotado' : row.available <= 2 ? 'Stock bajo' : 'Disponible';
  const statusStyle = { Disponible: 'bg-emerald-50 text-emerald-800', 'Stock bajo': 'bg-amber-50 text-amber-800', Agotado: 'bg-red-50 text-red-800' };
  const badge = (row) => <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle[statusFor(row)]}`}>{statusFor(row)}</span>;
  const movementLabel = (movement) => movement.movement_type === 'Venta' && !movement.order_id
    ? movement.reservation_id ? 'Venta de reserva histórica · sin pedido' : 'Venta manual histórica · sin pedido'
    : movement.movement_type;

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] px-4 py-3 text-xs text-stone-700">Inventario operativo desde PostgreSQL. Las existencias históricas de `localStorage` se conservan aparte y no se importaron. Merma/desperdicio permanece como movimiento trazable y se incluye en la conciliación.</div>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><h2 className="text-xl font-bold text-[#3D0808] sm:text-2xl">Inventario del Día</h2><p className="mt-1 text-sm text-stone-600">Control de porciones del menú autorizado</p></div>
        <label className="text-xs font-bold text-[#3D0808]">Fecha de jornada<input type="date" value={date} onChange={event => { setDate(event.target.value); setHistoricalEditEnabled(false); }} className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm sm:w-auto" /></label>
      </header>
      {loading && <div className="rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">Cargando inventario de PostgreSQL…</div>}
      {error && <div role="alert" className="flex flex-col gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between"><span>{error}</span><button type="button" onClick={load} className="min-h-10 rounded-lg border border-red-300 px-3 py-2 text-xs font-bold">Reintentar</button></div>}
      {!loading && daily && <>
        <div className="rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] px-4 py-3 text-sm text-[#4E0D0D]"><strong>{daily.menu.title}</strong> · Versión {daily.menu.version} · {formatDateReadable(date)}</div>
        {isHistorical && <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-amber-900">Jornada histórica. {historicalEditEnabled ? 'La corrección está habilitada.' : 'Los controles están bloqueados.'}</p><button type="button" onClick={() => setHistoricalEditEnabled(value => !value)} className="min-h-10 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900">{historicalEditEnabled ? 'Bloquear edición' : 'Habilitar corrección histórica'}</button></div>}
        <section aria-label="Resumen de cantidades del día" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          {[["Preparadas", totals.prepared], ["Disponibles", totals.available], ["Reservadas", totals.reserved], ["Vendidas", totals.sold]].map(([label, value]) => <div key={label} className="rounded-xl border border-stone-200 bg-white px-3 py-3 sm:px-4"><p className="text-[11px] font-semibold text-stone-500 sm:text-xs">{label}</p><p className="mt-1 text-xl font-bold text-[#3D0808] sm:text-2xl">{value}</p></div>)}
        </section>
        <div className="flex items-center justify-between rounded-xl border border-[#C9A461]/50 bg-[#FDF9F2] px-3 py-2.5 text-xs"><span>Merma/desperdicio: <strong className="text-[#6D4815]">{totals.waste}</strong></span><span className="text-stone-600">Compromisos por preparar: <strong>{totals.pending_manual}</strong></span></div>
        <p role="status" className={`rounded-lg px-3 py-2 text-xs ${reconciled ? 'bg-emerald-50 text-emerald-800' : 'border border-amber-200 bg-amber-50 text-amber-900'}`}>{reconciled ? 'Inventario conciliado: preparadas = disponibles + reservadas + vendidas + merma.' : `Diferencia de ${Math.abs(reconciliationDelta)} porción(es); verifica movimientos.`}</p>
        {rows.length ? <>
          <div className="hidden overflow-x-auto rounded-2xl border border-stone-200 bg-white lg:block"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="border-b border-stone-200 bg-[#FDF9F2] text-xs uppercase text-stone-600"><tr>{['Plato', 'Preparadas', 'Disponibles', 'Reservadas', 'Vendidas', 'Estado'].map(label => <th key={label} className="px-3 py-3 text-center first:text-left">{label}</th>)}</tr></thead><tbody className="divide-y divide-stone-100">{rows.map(row => <tr key={row.dish_id}><td className="px-4 py-3"><div className="flex items-center gap-3"><img src={row.dish.image || getDishImage(row.dish)} alt={row.dish.name} className="h-11 w-11 rounded-lg object-cover" /><span className="font-semibold text-[#3D0808]">{row.dish.name}</span></div><p className="ml-14 flex flex-wrap items-center gap-x-2 text-[10px] text-stone-500">Merma {row.waste} · Pedidos {row.order_reserved} reservadas · Compromisos por preparar {row.pending_manual}<button disabled={controlsDisabled || row.available < 1} onClick={() => openAction('waste', row)} className="min-h-7 rounded border border-[#C9A461] px-2 text-[10px] font-semibold text-[#4E0D0D] disabled:opacity-50">Registrar merma</button></p></td><td className="px-3 py-3 text-center"><strong>{row.prepared}</strong><button disabled={controlsDisabled} onClick={() => openAction('prepared', row)} className="ml-2 rounded-lg border border-stone-300 px-2 py-1 text-[11px] font-semibold disabled:opacity-50">Ajustar</button></td><td className="px-3 py-3 text-center"><strong>{row.available}</strong><button disabled={controlsDisabled} onClick={() => openAction('available', row)} className="ml-2 rounded-lg border border-stone-300 px-2 py-1 text-[11px] font-semibold disabled:opacity-50">Ajustar</button></td><td className="px-3 py-3 text-center"><strong>{row.reserved}</strong><p className="text-[10px] text-stone-500">Pedidos {row.order_reserved} · Manuales {row.manual_reserved}</p><button disabled={controlsDisabled} onClick={() => openAction('reserve', row)} className="mt-1 rounded-lg border border-[#C9A461] px-2 py-1 text-[11px] font-semibold text-[#4E0D0D] disabled:opacity-50">Reservar</button></td><td className="px-3 py-3 text-center"><strong>{row.sold}</strong><p className="text-[10px] text-stone-500">Pedidos {row.order_sold} · Manuales {row.manual_sold}</p><button disabled={controlsDisabled || row.available < 1} onClick={() => openAction('sold', row)} className="mt-1 rounded-lg border border-stone-300 px-2 py-1 text-[11px] font-semibold disabled:opacity-50">Registrar venta</button></td><td className="px-3 py-3 text-center">{badge(row)}</td></tr>)}</tbody></table></div>
          <div className="space-y-3 lg:hidden">{rows.map(row => <article key={row.dish_id} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-3.5"><div className="flex items-center gap-3"><img src={row.dish.image || getDishImage(row.dish)} alt={row.dish.name} className="h-14 w-14 rounded-xl object-cover" /><div className="min-w-0 flex-1"><h3 className="truncate font-bold text-[#3D0808]">{row.dish.name}</h3><div className="mt-1">{badge(row)}</div></div><div className="text-right"><p className="text-[10px] uppercase text-stone-500">Disponibles</p><p className="text-xl font-bold text-[#3D0808]">{row.available}</p></div></div><div className="grid grid-cols-2 gap-2 border-t border-stone-100 pt-3 text-xs"><div className="rounded-lg bg-[#FDF9F2] p-2"><span className="block text-stone-500">Preparadas</span><strong>{row.prepared}</strong><button disabled={controlsDisabled} onClick={() => openAction('prepared', row)} className="ml-2 min-h-8 rounded border border-stone-300 px-2 text-[10px] font-semibold disabled:opacity-50">Ajustar</button></div><div className="rounded-lg bg-[#FDF9F2] p-2"><span className="block text-stone-500">Reservadas</span><strong>{row.reserved}</strong><button disabled={controlsDisabled} onClick={() => openAction('reserve', row)} className="ml-2 min-h-8 rounded border border-[#C9A461] px-2 text-[10px] font-semibold disabled:opacity-50">Reservar</button></div><div className="rounded-lg bg-[#FDF9F2] p-2"><span className="block text-stone-500">Vendidas</span><strong>{row.sold}</strong><button disabled={controlsDisabled || row.available < 1} onClick={() => openAction('sold', row)} className="ml-2 min-h-8 rounded border border-stone-300 px-2 text-[10px] font-semibold disabled:opacity-50">Registrar</button></div><div className="rounded-lg bg-[#FDF9F2] p-2"><span className="block text-stone-500">Merma</span><strong>{row.waste}</strong><button disabled={controlsDisabled || row.available < 1} onClick={() => openAction('waste', row)} className="ml-2 min-h-8 rounded border border-[#C9A461] px-2 text-[10px] font-semibold disabled:opacity-50">Registrar</button></div></div><button disabled={controlsDisabled} onClick={() => openAction('available', row)} className="min-h-10 w-full rounded-lg border border-stone-300 text-xs font-semibold disabled:opacity-50">Ajustar disponibles</button><p className="text-[10px] text-stone-500">Reservas: pedidos {row.order_reserved}, manuales {row.manual_reserved}, por preparar {row.pending_manual}.</p></article>)}</div>
        </> : <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600">El menú autorizado no contiene platos disponibles para inventario.</div>}
        <details className="rounded-2xl border border-stone-200 bg-white"><summary className="cursor-pointer px-4 py-3 text-sm font-bold text-[#3D0808]">Reservas manuales · {daily.reservations.length}</summary><div className="space-y-2 border-t border-stone-100 p-3 sm:p-4">{daily.reservations.length ? daily.reservations.map(reservation => <article key={reservation.id} className="flex flex-col gap-2 rounded-xl bg-[#FDF9F2] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="font-bold text-[#3D0808]">{reservation.customer_reference} · {reservation.quantity} × {reservation.dish_name}</p><p className="text-stone-600">{reservation.status} · {reservation.allocated_quantity} asignadas · {reservation.quantity - reservation.allocated_quantity} por preparar{reservation.notes ? ` · ${reservation.notes}` : ''}</p></div>{reservation.status === 'Activa' && <div className="flex gap-2"><button disabled={controlsDisabled || reservation.allocated_quantity !== reservation.quantity} onClick={() => reservationAction(reservation, 'complete')} className="min-h-9 rounded-lg border border-emerald-300 px-3 py-1.5 font-semibold text-emerald-800 disabled:opacity-40">Entregar</button><button disabled={controlsDisabled} onClick={() => reservationAction(reservation, 'cancel')} className="min-h-9 rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-red-800 disabled:opacity-40">Cancelar</button></div>}</article>) : <p className="text-xs text-stone-500">Sin reservas manuales en esta jornada.</p>}</div></details>
        <details className="rounded-2xl border border-stone-200 bg-white"><summary className="cursor-pointer px-4 py-3 text-sm font-bold text-[#3D0808]">Movimientos · {daily.movements.length}{daily.movements.length === 200 ? '+' : ''}</summary><div className="space-y-2 border-t border-stone-100 p-3 sm:p-4">{daily.movements.length ? daily.movements.map(movement => <article key={movement.id} className="grid grid-cols-2 gap-2 rounded-xl bg-[#FDF9F2] p-3 text-xs sm:grid-cols-[1.2fr_1fr_0.5fr_1fr_1.5fr] sm:items-center"><span className="col-span-2 font-semibold text-[#3D0808] sm:col-span-1">{movementLabel(movement)}</span><span>{movement.dish_name}</span><span className="font-bold">{movement.quantity}</span><span>{new Date(movement.created_at).toLocaleString('es-CO')}</span><span className="col-span-2 break-words text-stone-600 sm:col-span-1">{movement.reason || 'Sin observación'}{movement.order_id ? ` · ${movement.order_id}` : ''}{movement.user ? ` · ${movement.user}` : ''}</span></article>) : <p className="text-xs text-stone-500">Sin movimientos registrados.</p>}</div></details>
      </>}

      {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"><section role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#C9A461]/50 bg-[#FBF6EC] shadow-2xl"><header className="flex items-center justify-between rounded-t-2xl bg-[#4E0D0D] px-5 py-4 text-[#F8F0E1]"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4AF37]">Inventario del día · {formatDateReadable(date)}</p><h3 className="mt-1 font-serif text-xl">{dialog.type === 'reserve' ? 'Reserva manual' : dialog.type === 'sold' ? 'Registrar venta' : dialog.type === 'waste' ? 'Registrar desperdicio' : `Ajustar ${dialog.type === 'prepared' ? 'preparadas' : 'disponibles'}`}</h3></div><button type="button" onClick={closeDialog} className="rounded-lg p-2 text-[#E5C787]">Cerrar</button></header>
        {dialog.type === 'reserve' ? <div className="space-y-4 p-5"><p className="text-sm text-stone-700">Plato: <strong>{dialog.row.dish.name}</strong> · Disponibles: <strong>{dialog.row.available}</strong></p><label className="block text-xs font-bold text-[#3D0808]">Cliente o referencia<input value={customerReference} onChange={event => setCustomerReference(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-normal" required /></label><label className="block text-xs font-bold text-[#3D0808]">Porciones<input type="number" min="1" step="1" value={quantity} onChange={event => setQuantity(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-normal" required /></label><label className="block text-xs font-bold text-[#3D0808]">Observaciones<textarea value={reservationNotes} onChange={event => setReservationNotes(event.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal" /></label><div className="flex justify-end gap-2"><button onClick={closeDialog} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm">Volver</button><button disabled={saving} onClick={confirmManualReservation} className="min-h-11 rounded-xl bg-[#4E0D0D] px-4 text-sm font-bold text-[#E5C787] disabled:opacity-50">{saving ? 'Guardando…' : 'Registrar reserva'}</button></div></div> : !review ? <form onSubmit={event => { event.preventDefault(); setError(''); setReview(true); }} className="space-y-4 p-5"><p className="text-sm text-stone-700">Plato: <strong>{dialog.row.dish.name}</strong> · Fecha: <strong>{formatDateReadable(date)}</strong></p><label className="block text-xs font-bold text-[#3D0808]">{dialog.type === 'prepared' ? 'Porciones preparadas' : dialog.type === 'available' ? 'Disponibles deseadas' : 'Porciones a registrar'}<input type="number" min={dialog.type === 'prepared' || dialog.type === 'available' ? '0' : '1'} step="1" inputMode="numeric" value={quantity} onChange={event => setQuantity(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-normal" required /></label>{dialog.type === 'sold' && <label className="block text-xs font-bold text-[#3D0808]">Referencia de cliente (opcional)<input value={customerReference} onChange={event => setCustomerReference(event.target.value)} maxLength={120} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-normal" /></label>}{dialog.type === 'available' && <p className="text-xs text-stone-500">El sistema ajusta preparadas para llegar a esta disponibilidad y mantener las porciones ya reservadas, vendidas y perdidas.</p>}{dialog.type === 'sold' && <p className="text-xs text-stone-600">Se guardará como pedido manual entregado y aparecerá en pedidos y reportes.</p>}<label className="block text-xs font-bold text-[#3D0808]">Observación obligatoria<textarea value={reason} onChange={event => setReason(event.target.value)} rows={3} maxLength={500} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal" required /></label>{error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}<div className="flex justify-end gap-2"><button type="button" onClick={closeDialog} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm">Cancelar</button><button type="submit" className="min-h-11 rounded-xl bg-[#4E0D0D] px-4 text-sm font-bold text-[#E5C787]">Revisar movimiento</button></div></form> : <div className="space-y-4 p-5"><p className="text-sm text-stone-700">Revisa el movimiento antes de guardarlo en el historial de PostgreSQL.</p><div className="rounded-xl border border-[#C9A461]/40 bg-white p-4 text-sm"><p><strong>{dialog.row.dish.name}</strong></p><p className="mt-1">{dialog.type === 'prepared' ? 'Preparadas' : dialog.type === 'available' ? 'Disponibles' : dialog.type === 'sold' ? 'Venta manual · pedido Entregado' : 'Desperdicio'}: {quantity}</p>{dialog.type === 'sold' && customerReference.trim() && <p className="mt-1">Referencia: {customerReference.trim()}</p>}<p className="mt-1 break-words text-stone-600">{reason}</p></div>{error && <p role="alert" className="text-xs text-red-800">{error}</p>}<div className="flex justify-end gap-2"><button onClick={() => setReview(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm">Volver</button><button disabled={saving} onClick={confirmAdjustment} className="min-h-11 rounded-xl bg-[#4E0D0D] px-4 text-sm font-bold text-[#E5C787] disabled:opacity-50">{saving ? 'Guardando…' : dialog.type === 'sold' ? 'Registrar venta' : 'Confirmar movimiento'}</button></div></div>}
      </section></div>}
    </div>
  );
}

function AdminReports({ settings, showToast }) {
  const initialRange = getPeriodBounds('mes');
  const [period, setPeriod] = useState('semana');
  const [customStart, setCustomStart] = useState(initialRange.start);
  const [customEnd, setCustomEnd] = useState(initialRange.end);
  const [exporting, setExporting] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const bounds = useMemo(() => getPeriodBounds(period, customStart, customEnd), [period, customStart, customEnd]);
  const validRange = Boolean(bounds.start && bounds.end && bounds.start <= bounds.end);
  useEffect(() => {
    let active = true;
    if (!validRange) { setReport(null); setLoadError('La fecha inicial debe ser igual o anterior a la fecha final.'); return () => { active = false; }; }
    setLoading(true);
    setLoadError('');
    fetchSalesReport(bounds.start, bounds.end)
      .then(data => { if (active) setReport(data); })
      .catch(error => { if (active) { setReport(null); setLoadError(error.message || 'No fue posible cargar el reporte.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [bounds.start, bounds.end, validRange]);
  const periodButtons = [
    { id: 'dia', label: 'Día' },
    { id: 'semana', label: 'Semana' },
    { id: 'mes', label: 'Mes' },
    { id: 'personalizado', label: 'Rango personalizado' }
  ];

  const handleExport = async (format) => {
    if (!report?.validRange) {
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
          profitCOP: report.profit,
          inventory: report.inventory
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

  const selectedPeriodLabel = validRange ? formatPeriodLabel(bounds) : 'Rango inválido';

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#C9A461]/40 bg-[#FDF9F2] px-4 py-3 text-xs text-[#3D0808]">
        Fuente: <strong>PostgreSQL</strong>. Los ingresos y las ventas se calculan exclusivamente con pedidos entregados vigentes; los datos locales y de demostración permanecen separados.
      </div>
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
            <p className="text-xs text-stone-500 mt-0.5">El servidor calcula la vista y las exportaciones con las mismas fechas en America/Bogota.</p>
          </div>
          {loading && <span role="status" className="text-xs text-stone-500">Consultando pedidos entregados…</span>}
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
          <button disabled={!report?.validRange || loading || Boolean(exporting)} onClick={() => handleExport('pdf')} className="px-4 py-2.5 rounded-xl bg-[#4E0D0D] hover:bg-[#3D0808] disabled:opacity-50 text-[#E5C787] text-xs font-bold flex items-center justify-center gap-2">
            <FileText className="w-4 h-4" /> {exporting === 'pdf' ? 'Generando PDF…' : 'Descargar PDF'}
          </button>
          <button disabled={!report?.validRange || loading || Boolean(exporting)} onClick={() => handleExport('excel')} className="px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2">
            <FileSpreadsheet className="w-4 h-4" /> {exporting === 'excel' ? 'Generando Excel…' : 'Descargar Excel (.xlsx)'}
          </button>
          <button disabled={!report?.validRange || loading || Boolean(exporting)} onClick={() => handleExport('json')} className="px-4 py-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-50 text-stone-700 text-xs font-semibold flex items-center justify-center gap-2">
            <Download className="w-4 h-4" /> {exporting === 'json' ? 'Generando JSON…' : 'JSON técnico'}
          </button>
        </div>
      </div>

      {!validRange && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-800" role="alert">
          La fecha inicial debe ser igual o anterior a la fecha final.
        </div>
      )}
      {loading && <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600" role="status">Cargando indicadores desde PostgreSQL…</div>}

      {loadError && <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800" role="alert">{loadError}</div>}

      {!loading && !loadError && report && <>
      <div className="border border-[#C9A461]/40 rounded-xl bg-[#FDF9F2] p-3.5 text-xs text-[#3D0808]">
        <strong>Pedidos operativos de PostgreSQL.</strong> Solo las entregas vigentes generan ingresos; entregas corregidas y canceladas quedan excluidas. Costos y gastos no están disponibles, por lo que no se calcula utilidad.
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
      {report.inventory && <section className="rounded-2xl border border-[#C9A461]/40 bg-[#FDF9F2] p-4 sm:p-5">
        <h3 className="font-bold text-[#3D0808]">Resumen de inventario del período</h3>
        <p className="mt-1 text-xs text-stone-600">Suma de jornadas con balances registrados; los costos y gastos no están disponibles en el sistema.</p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">{[
          ['Preparadas', report.inventory.prepared], ['Disponibles', report.inventory.available],
          ['Reservadas', report.inventory.reserved], ['Vendidas', report.inventory.sold], ['Merma', report.inventory.waste],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-stone-200 bg-white px-3 py-2"><p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">{label}</p><p className="mt-1 text-lg font-bold text-[#3D0808]">{value}</p></div>)}</div>
      </section>}
      </>}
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
