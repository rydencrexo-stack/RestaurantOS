import { jsPDF } from 'jspdf';
import type { EmployeeRole, Invoice, Restaurant } from '@/src/types';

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

export function downloadInvoicePdf(invoice: Invoice, restaurant: Restaurant) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const sym = restaurant.currencySymbol || '₹';
  let y = 50;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text(restaurant.name || 'Restaurant', 40, y);
  y += 18;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  if (restaurant.address) {
    pdf.text(restaurant.address, 40, y);
    y += 14;
  }
  if (restaurant.phone || restaurant.gstNumber) {
    pdf.text(
      [restaurant.phone ? `Tel: ${restaurant.phone}` : '', restaurant.gstNumber ? `GSTIN: ${restaurant.gstNumber}` : '']
        .filter(Boolean)
        .join('  |  '),
      40,
      y
    );
    y += 16;
  }

  pdf.setDrawColor(200);
  pdf.line(40, y, 555, y);
  y += 22;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(`TAX INVOICE: ${invoice.invoiceNumber}`, 40, y);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(`Date: ${formatDateTime(invoice.createdAt)}`, 400, y);
  y += 18;

  pdf.text(`Table: ${invoice.tableNumber}`, 40, y);
  pdf.text(`Customer: ${invoice.customerName}`, 180, y);
  pdf.text(`Mobile: ${invoice.customerPhone}`, 380, y);
  y += 22;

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
    drawTotalRow(`GST (${invoice.gstRate}%)`, invoice.gstAmount);
  }
  if (invoice.serviceChargeAmount > 0) {
    drawTotalRow(`Service Charge (${invoice.serviceChargeRate}%)`, invoice.serviceChargeAmount);
  }
  drawTotalRow('Total Payable', invoice.totalAmount, true);

  if (invoice.paidAmount > 0) {
    drawTotalRow('Amount Paid', invoice.paidAmount);
  }

  if (restaurant.billingNotes) {
    y += 14;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(restaurant.billingNotes, 40, y, { maxWidth: 500 });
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

export function canAccess(role: EmployeeRole | undefined, allowed: EmployeeRole[]): boolean {
  if (!role) return false;
  return allowed.includes(role);
}
