import { jsPDF } from 'jspdf';
import type { DietaryType, EmployeeRole, Invoice, InvoiceConfig, Restaurant } from '@/src/types';

export function formatCurrency(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function sanitizePhone(value: string): string {
  return value.replace(/\D/g, '').slice(0, 10);
}

export function isValidPhone(value: string): boolean {
  return /^\d{10}$/.test(value.trim());
}

export function sanitizeName(value: string): string {
  return value.replace(/[^a-zA-Z\s]/g, '').slice(0, 30);
}

export function isValidName(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= 30 && /^[a-zA-Z\s]+$/.test(trimmed);
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function slugifyId(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'item';
}

export function toDateInputValue(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function parseTimestamp(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const ts = value as { toDate?: () => Date };
    if (typeof ts.toDate === 'function') return ts.toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function formatDateTime(value: unknown): string {
  const d = parseTimestamp(value);
  if (!d) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeOnly(value: unknown): string {
  const d = parseTimestamp(value);
  if (!d) return '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function resolveInvoiceConfig(restaurant?: Partial<Restaurant> | null): Required<InvoiceConfig> {
  const cfg = restaurant?.invoiceConfig || {};
  return {
    invoicePrefix: cfg.invoicePrefix?.trim() || 'INV-',
    headerTitle: cfg.headerTitle?.trim() || 'TAX INVOICE',
    enableTax: cfg.enableTax ?? true,
    taxLabel: cfg.taxLabel?.trim() || 'GST',
    enableServiceCharge: cfg.enableServiceCharge ?? true,
    serviceChargeLabel: cfg.serviceChargeLabel?.trim() || 'Service Charge',
    enableCustomCharge: cfg.enableCustomCharge ?? false,
    customChargeLabel: cfg.customChargeLabel?.trim() || 'Packaging Fee',
    customChargeType: cfg.customChargeType || 'flat',
    customChargeValue: Number(cfg.customChargeValue) || 0,
    taxAfterDiscount: cfg.taxAfterDiscount ?? true,
    roundOffTotal: cfg.roundOffTotal ?? false,
    showAddress: cfg.showAddress ?? true,
    showGstNumber: cfg.showGstNumber ?? true,
    showCustomerDetails: cfg.showCustomerDetails ?? true,
    showTableNumber: cfg.showTableNumber ?? true,
  };
}

export function calculateInvoiceTotals(params: {
  subtotal: number;
  discountPercent: number;
  gstRate: number;
  serviceChargeRate: number;
  config: Required<InvoiceConfig>;
}) {
  const subtotal = Math.max(0, Number(params.subtotal) || 0);
  const discPct = Math.min(Math.max(Number(params.discountPercent) || 0, 0), 100);
  const discountAmount = (subtotal * discPct) / 100;
  const baseForTax = params.config.taxAfterDiscount ? Math.max(0, subtotal - discountAmount) : subtotal;

  const effectiveGstRate = params.config.enableTax ? Math.max(0, Number(params.gstRate) || 0) : 0;
  const effectiveServiceRate = params.config.enableServiceCharge
    ? Math.max(0, Number(params.serviceChargeRate) || 0)
    : 0;

  const gstAmount = (baseForTax * effectiveGstRate) / 100;
  const serviceChargeAmount = (baseForTax * effectiveServiceRate) / 100;

  const customChargeAmount = params.config.enableCustomCharge
    ? params.config.customChargeType === 'percent'
      ? (baseForTax * Math.max(0, params.config.customChargeValue)) / 100
      : Math.max(0, params.config.customChargeValue)
    : 0;

  const rawTotal = Math.max(0, subtotal - discountAmount) + gstAmount + serviceChargeAmount + customChargeAmount;
  const grandTotal = params.config.roundOffTotal ? Math.round(rawTotal) : rawTotal;
  const roundOffAmount = grandTotal - rawTotal;

  return {
    subtotal,
    discountPercent: discPct,
    discountAmount,
    gstRate: effectiveGstRate,
    gstAmount,
    serviceChargeRate: effectiveServiceRate,
    serviceChargeAmount,
    customChargeAmount,
    roundOffAmount,
    grandTotal,
  };
}

export function downloadInvoicePdf(invoice: Invoice, restaurant: Restaurant) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const sym = restaurant.currencySymbol || '₹';
  const cfg = resolveInvoiceConfig(restaurant);
  let y = 50;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text(restaurant.name || 'Restaurant', 40, y);
  y += 18;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  if (cfg.showAddress && restaurant.address) {
    pdf.text(restaurant.address, 40, y);
    y += 14;
  }
  const metaParts = [
    restaurant.phone ? `Tel: ${restaurant.phone}` : '',
    cfg.showGstNumber && restaurant.gstNumber ? `${invoice.taxLabel || cfg.taxLabel} ID: ${restaurant.gstNumber}` : '',
  ].filter(Boolean);
  if (metaParts.length > 0) {
    pdf.text(metaParts.join('  |  '), 40, y);
    y += 16;
  }

  pdf.setDrawColor(200);
  pdf.line(40, y, 555, y);
  y += 22;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(`${invoice.headerTitle || cfg.headerTitle}: ${invoice.invoiceNumber}`, 40, y);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(`Date: ${formatDateTime(invoice.createdAt)}`, 400, y);
  y += 18;

  const lineParts: string[] = [];
  if (cfg.showTableNumber) lineParts.push(`Table: ${invoice.tableNumber}`);
  if (cfg.showCustomerDetails) {
    lineParts.push(`Customer: ${invoice.customerName}`);
    lineParts.push(`Mobile: ${invoice.customerPhone}`);
  }
  if (lineParts.length > 0) {
    pdf.text(lineParts.join('    '), 40, y);
    y += 22;
  } else {
    y += 8;
  }

  pdf.setDrawColor(220);
  pdf.line(40, y, 555, y);
  y += 18;

  pdf.setFont('helvetica', 'bold');
  pdf.text('Item', 40, y);
  pdf.text('Qty', 340, y, { align: 'right' });
  pdf.text('Rate', 430, y, { align: 'right' });
  pdf.text('Amount', 550, y, { align: 'right' });
  y += 12;
  pdf.line(40, y, 555, y);
  y += 18;

  pdf.setFont('helvetica', 'normal');
  for (const item of invoice.items) {
    if (y > 740) {
      pdf.addPage();
      y = 50;
    }
    pdf.text(item.name.slice(0, 48), 40, y);
    pdf.text(String(item.quantity), 340, y, { align: 'right' });
    pdf.text(`${sym}${item.unitPrice.toFixed(2)}`, 430, y, { align: 'right' });
    pdf.text(`${sym}${item.lineTotal.toFixed(2)}`, 550, y, { align: 'right' });
    y += 18;
  }

  y += 8;
  pdf.line(320, y, 555, y);
  y += 18;

  const drawTotalRow = (label: string, val: number, bold = false) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(bold ? 12 : 10);
    pdf.text(label, 380, y);
    pdf.text(`${sym}${val.toFixed(2)}`, 550, y, { align: 'right' });
    y += bold ? 22 : 16;
  };

  drawTotalRow('Subtotal', invoice.subtotal);
  if (invoice.discountAmount > 0) {
    drawTotalRow(`Discount (${invoice.discountPercent}%)`, -invoice.discountAmount);
  }
  if (invoice.gstAmount > 0) {
    drawTotalRow(`${invoice.taxLabel || cfg.taxLabel} (${invoice.gstRate}%)`, invoice.gstAmount);
  }
  if (invoice.serviceChargeAmount > 0) {
    drawTotalRow(`${invoice.serviceChargeLabel || cfg.serviceChargeLabel} (${invoice.serviceChargeRate}%)`, invoice.serviceChargeAmount);
  }
  if (invoice.customChargeAmount && invoice.customChargeAmount > 0) {
    drawTotalRow(invoice.customChargeLabel || cfg.customChargeLabel, invoice.customChargeAmount);
  }
  if (invoice.roundOffAmount && Math.abs(invoice.roundOffAmount) >= 0.005) {
    drawTotalRow('Round Off', invoice.roundOffAmount);
  }
  drawTotalRow('Total Payable', invoice.totalAmount, true);

  if (invoice.paidAmount > 0) {
    drawTotalRow('Amount Paid', invoice.paidAmount);
  }

  const footer = invoice.footerNote ?? restaurant.billingNotes;
  if (footer) {
    y += 14;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(footer, 40, y, { maxWidth: 500 });
  }

  pdf.save(`${invoice.invoiceNumber || 'invoice'}.pdf`);
}

export const ROLE_LABELS: Record<EmployeeRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  waiter: 'Waiter',
  cashier: 'Cashier',
  kitchen: 'Kitchen Staff',
};

export const PERMISSION_OPTIONS: Array<{
  key: import('@/src/types').PermissionKey;
  label: string;
  description: string;
}> = [
  { key: 'dashboard', label: 'Dashboard', description: 'Waiters see their own order count & sales' },
  { key: 'waiterOrders', label: 'Order Store', description: 'Take table orders & add food for customers' },
  { key: 'attendance', label: 'Attendance', description: 'Staff check-in & check-out tracking' },
  { key: 'tables', label: 'Tables & QR', description: 'View floor plan and table QR codes' },
  { key: 'orders', label: 'Orders List', description: 'View live and completed restaurant orders' },
  { key: 'kitchen', label: 'Kitchen Display', description: 'Kitchen preparation & ready tickets' },
  { key: 'billing', label: 'Billing & Invoices', description: 'Generate bills and record payments' },
  { key: 'menu', label: 'Menu', description: 'Add, edit, or toggle dish availability' },
  { key: 'reservations', label: 'Bookings', description: 'Manage table reservations' },
  { key: 'inventory', label: 'Inventory', description: 'Track ingredients and stock movements' },
  { key: 'employees', label: 'Staff', description: 'Add staff and manage access permissions' },
  { key: 'analytics', label: 'Analytics', description: 'Revenue charts and reports' },
  { key: 'settings', label: 'Settings', description: 'Restaurant profile and Configure Invoice' },
];

export const DEFAULT_PERMISSIONS_BY_ROLE: Record<EmployeeRole, import('@/src/types').StaffPermissions> = {
  owner: {
    dashboard: true,
    waiterOrders: true,
    attendance: true,
    tables: true,
    orders: true,
    kitchen: true,
    billing: true,
    menu: true,
    reservations: true,
    inventory: true,
    employees: true,
    analytics: true,
    settings: true,
  },
  manager: {
    dashboard: true,
    waiterOrders: true,
    attendance: true,
    tables: true,
    orders: true,
    kitchen: true,
    billing: true,
    menu: true,
    reservations: true,
    inventory: true,
    employees: true,
    analytics: true,
    settings: true,
  },
  waiter: {
    dashboard: true,
    waiterOrders: true,
    attendance: true,
    tables: true,
    orders: true,
    kitchen: false,
    billing: false,
    menu: false,
    reservations: true,
    inventory: false,
    employees: false,
    analytics: false,
    settings: false,
  },
  cashier: {
    dashboard: true,
    waiterOrders: false,
    attendance: true,
    tables: true,
    orders: true,
    kitchen: false,
    billing: true,
    menu: false,
    reservations: true,
    inventory: false,
    employees: false,
    analytics: false,
    settings: false,
  },
  kitchen: {
    dashboard: false,
    waiterOrders: false,
    attendance: true,
    tables: false,
    orders: true,
    kitchen: true,
    billing: false,
    menu: false,
    reservations: false,
    inventory: true,
    employees: false,
    analytics: false,
    settings: false,
  },
};

export function resolvePermissions(
  role: EmployeeRole | undefined,
  custom?: Partial<import('@/src/types').StaffPermissions> | null
): import('@/src/types').StaffPermissions {
  const base = role ? { ...DEFAULT_PERMISSIONS_BY_ROLE[role] } : { ...DEFAULT_PERMISSIONS_BY_ROLE.waiter };
  if (role === 'owner') return DEFAULT_PERMISSIONS_BY_ROLE.owner;
  if (!custom) return base;
  (Object.keys(base) as Array<import('@/src/types').PermissionKey>).forEach((k) => {
    if (typeof custom[k] === 'boolean') {
      base[k] = custom[k] as boolean;
    }
  });
  return base;
}

export function canAccess(role: EmployeeRole | undefined, allowed: EmployeeRole[]): boolean {
  if (!role) return false;
  return allowed.includes(role);
}

export function canAccessPermission(
  role: EmployeeRole | undefined,
  permissions: Partial<import('@/src/types').StaffPermissions> | null | undefined,
  key: import('@/src/types').PermissionKey
): boolean {
  if (!role) return false;
  if (role === 'owner') return true;
  if (permissions && typeof permissions[key] === 'boolean') {
    return permissions[key] as boolean;
  }
  return DEFAULT_PERMISSIONS_BY_ROLE[role][key];
}

export function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'MS-';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export const STANDARD_MENU_CATEGORIES = [
  'Main Course',
  'Desserts',
  'Soups',
  'Beverages',
  'Salads & Onions',
] as const;

export function normalizeCategoryKey(cat: string): string {
  const cleaned = (cat || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === 'dessert' || cleaned === 'desserts' || cleaned === 'sweet' || cleaned === 'sweets') {
    return 'desserts';
  }
  if (cleaned === 'soup' || cleaned === 'soups') return 'soups';
  if (cleaned === 'beverage' || cleaned === 'beverages' || cleaned === 'drink' || cleaned === 'drinks') {
    return 'beverages';
  }
  if (
    cleaned === 'salads and onions' ||
    cleaned === 'salad and onion' ||
    cleaned === 'salad and onions' ||
    cleaned === 'salads and onion' ||
    cleaned === 'salad' ||
    cleaned === 'salads'
  ) {
    return 'salads and onions';
  }
  if (cleaned === 'main course' || cleaned === 'mains' || cleaned === 'main') return 'main course';
  return cleaned;
}

export function buildMenuCategories(existingNames: string[]): string[] {
  const map = new Map<string, string>();
  STANDARD_MENU_CATEGORIES.forEach((cat) => {
    map.set(normalizeCategoryKey(cat), cat);
  });
  existingNames.forEach((raw) => {
    const label = (raw || '').trim() || 'General';
    const key = normalizeCategoryKey(label);
    if (!map.has(key)) map.set(key, label);
  });
  return ['All', ...Array.from(map.values())];
}

export function matchesDietaryFilter(dietary: DietaryType, filter: 'all' | 'veg' | 'non_veg'): boolean {
  if (filter === 'all') return true;
  if (filter === 'veg') return dietary === 'veg' || dietary === 'vegan';
  return dietary === 'non_veg';
}
