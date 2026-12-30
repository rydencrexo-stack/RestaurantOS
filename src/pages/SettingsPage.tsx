import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, ReceiptText, SlidersHorizontal } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import {
  calculateInvoiceTotals,
  formatCurrency,
  formatDateTime,
  isValidPhone,
  resolveInvoiceConfig,
  sanitizeName,
  sanitizePhone,
} from '@/src/lib/utils';
import { Button, Card, Field, Input, PageHeader, Select, StatusText, Textarea } from '@/src/components/ui/Primitives';
import type { AuditLog, PaymentMethod } from '@/src/types';

export function SettingsPage() {
  const { restaurant, refreshRestaurant, writeAuditLog } = useAuth();
  const initialCfg = resolveInvoiceConfig(restaurant);

  const [section, setSection] = useState<'general' | 'invoice'>('general');

  // General & Policies state
  const [form, setForm] = useState({
    name: restaurant?.name || '',
    address: restaurant?.address || '',
    phone: restaurant?.phone || '',
    email: restaurant?.email || '',
    cancellationPolicy: restaurant?.cancellationPolicy || '',
    refundPolicy: restaurant?.refundPolicy || '',
    reservationPolicy: restaurant?.reservationPolicy || '',
  });

  // Configure Invoice state
  const [invForm, setInvForm] = useState({
    currencySymbol: restaurant?.currencySymbol || '₹',
    invoicePrefix: initialCfg.invoicePrefix,
    headerTitle: initialCfg.headerTitle,
    gstNumber: restaurant?.gstNumber || '',
    enableTax: initialCfg.enableTax,
    taxLabel: initialCfg.taxLabel,
    gstRate: String(restaurant?.gstRate ?? 5),
    enableServiceCharge: initialCfg.enableServiceCharge,
    serviceChargeLabel: initialCfg.serviceChargeLabel,
    serviceChargeRate: String(restaurant?.serviceChargeRate ?? 0),
    enableCustomCharge: initialCfg.enableCustomCharge,
    customChargeLabel: initialCfg.customChargeLabel,
    customChargeType: initialCfg.customChargeType as 'percent' | 'flat',
    customChargeValue: String(initialCfg.customChargeValue ?? 0),
    taxAfterDiscount: initialCfg.taxAfterDiscount,
    roundOffTotal: initialCfg.roundOffTotal,
    showAddress: initialCfg.showAddress,
    showGstNumber: initialCfg.showGstNumber,
    showCustomerDetails: initialCfg.showCustomerDetails,
    showTableNumber: initialCfg.showTableNumber,
    billingNotes: restaurant?.billingNotes || 'Thank you for dining with us.',
    paymentMethods: (restaurant?.paymentMethods || ['cash', 'upi', 'card']) as PaymentMethod[],
  });

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [integrations, setIntegrations] = useState<{ geminiConfigured: boolean; whatsappConfigured: boolean } | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    fetch('/api/integrations/status')
      .then((r) => r.json())
      .then((data) => setIntegrations(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!restaurant?.id) return;
    getDocs(query(collection(db, 'restaurants', restaurant.id, 'auditLogs'), orderBy('createdAt', 'desc'), limit(40)))
      .then((snap) => setLogs(snap.docs.map((d) => d.data() as AuditLog)))
      .catch(() => {});
  }, [restaurant?.id]);

  const togglePaymentMethod = (method: PaymentMethod) => {
    setInvForm((prev) => {
      const exists = prev.paymentMethods.includes(method);
      const next = exists
        ? prev.paymentMethods.filter((m) => m !== method)
        : [...prev.paymentMethods, method];
      return { ...prev, paymentMethods: next.length > 0 ? next : ['cash'] };
    });
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id) return;
    if (form.phone && !isValidPhone(form.phone)) {
      setPhoneError('Enter exactly 10 digits.');
      return;
    }
    setPhoneError(null);
    setSaving(true);
    setSavedMsg(null);
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id), {
        name: form.name.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        cancellationPolicy: form.cancellationPolicy.trim(),
        refundPolicy: form.refundPolicy.trim(),
        reservationPolicy: form.reservationPolicy.trim(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('settings.updated', 'restaurant', 'Updated restaurant profile and policies', restaurant.id);
      await refreshRestaurant();
      setSavedMsg('General settings saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInvoiceConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id) return;
    setSaving(true);
    setSavedMsg(null);
    const clampedGst = Math.min(Math.max(Number(invForm.gstRate) || 0, 0), 50);
    const clampedService = Math.min(Math.max(Number(invForm.serviceChargeRate) || 0, 0), 30);
    const clampedCustom = Math.max(Number(invForm.customChargeValue) || 0, 0);

    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id), {
        currencySymbol: invForm.currencySymbol || '₹',
        gstNumber: invForm.gstNumber.trim(),
        gstRate: clampedGst,
        serviceChargeRate: clampedService,
        billingNotes: invForm.billingNotes.trim(),
        paymentMethods: invForm.paymentMethods,
        invoiceConfig: {
          invoicePrefix: invForm.invoicePrefix.trim() || 'INV-',
          headerTitle: invForm.headerTitle.trim() || 'TAX INVOICE',
          enableTax: invForm.enableTax,
          taxLabel: invForm.taxLabel.trim() || 'GST',
          enableServiceCharge: invForm.enableServiceCharge,
          serviceChargeLabel: invForm.serviceChargeLabel.trim() || 'Service Charge',
          enableCustomCharge: invForm.enableCustomCharge,
          customChargeLabel: invForm.customChargeLabel.trim() || 'Packaging Fee',
          customChargeType: invForm.customChargeType,
          customChargeValue: clampedCustom,
          taxAfterDiscount: invForm.taxAfterDiscount,
          roundOffTotal: invForm.roundOffTotal,
          showAddress: invForm.showAddress,
          showGstNumber: invForm.showGstNumber,
          showCustomerDetails: invForm.showCustomerDetails,
          showTableNumber: invForm.showTableNumber,
        },
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('settings.invoice_configured', 'restaurant', 'Updated Configure Invoice settings', restaurant.id);
      await refreshRestaurant();
      setSavedMsg('Invoice configuration saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}`);
    } finally {
      setSaving(false);
    }
  };

  // Live Sample Preview calculations
  const preview = useMemo(() => {
    const subtotal = 1000;
    const totals = calculateInvoiceTotals({
      subtotal,
      discountPercent: 10,
      gstRate: Number(invForm.gstRate) || 0,
      serviceChargeRate: Number(invForm.serviceChargeRate) || 0,
      config: {
        invoicePrefix: invForm.invoicePrefix || 'INV-',
        headerTitle: invForm.headerTitle || 'TAX INVOICE',
        enableTax: invForm.enableTax,
        taxLabel: invForm.taxLabel || 'GST',
        enableServiceCharge: invForm.enableServiceCharge,
        serviceChargeLabel: invForm.serviceChargeLabel || 'Service Charge',
        enableCustomCharge: invForm.enableCustomCharge,
        customChargeLabel: invForm.customChargeLabel || 'Packaging Fee',
        customChargeType: invForm.customChargeType,
        customChargeValue: Number(invForm.customChargeValue) || 0,
        taxAfterDiscount: invForm.taxAfterDiscount,
        roundOffTotal: invForm.roundOffTotal,
        showAddress: invForm.showAddress,
        showGstNumber: invForm.showGstNumber,
        showCustomerDetails: invForm.showCustomerDetails,
        showTableNumber: invForm.showTableNumber,
      },
    });
    return totals;
  }, [invForm]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Manage restaurant profile, policies, and customize tax & bill calculations inside Configure Invoice."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSection('general');
                setSavedMsg(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-2xl transition-all cursor-pointer active:scale-95 ${
                section === 'general'
                  ? 'bg-[#e8452e] text-white shadow-[0_8px_20px_-8px_rgba(232,69,46,0.7)]'
                  : 'glass-control hover:-translate-y-0.5'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              General &amp; Policies
            </button>
            <button
              type="button"
              onClick={() => {
                setSection('invoice');
                setSavedMsg(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-2xl transition-all cursor-pointer active:scale-95 ${
                section === 'invoice'
                  ? 'bg-[#e8452e] text-white shadow-[0_8px_20px_-8px_rgba(232,69,46,0.7)]'
                  : 'glass-control hover:-translate-y-0.5'
              }`}
            >
              <ReceiptText className="w-3.5 h-3.5" />
              Configure Invoice
            </button>
          </div>
        }
      />

      {section === 'general' ? (
        <div className="grid lg:grid-cols-3 gap-6 items-start">
          <Card className="p-6 lg:col-span-2 animate-fade-up">
            <form onSubmit={handleSaveGeneral} className="space-y-5">
              <h2 className="text-base font-bold">Restaurant Profile &amp; Policies</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Restaurant Name" hint="Letters only, max 30 characters">
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: sanitizeName(e.target.value) })}
                    maxLength={30}
                    required
                  />
                </Field>
                <Field label="Phone" error={phoneError || undefined} hint="10 digits integer only">
                  <Input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: sanitizePhone(e.target.value) })}
                  />
                </Field>
                <Field label="Email">
                  <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </Field>
              </div>
              <Field label="Address">
                <Textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Cancellation Policy">
                  <Textarea rows={2} value={form.cancellationPolicy} onChange={(e) => setForm({ ...form, cancellationPolicy: e.target.value })} />
                </Field>
                <Field label="Refund Policy">
                  <Textarea rows={2} value={form.refundPolicy} onChange={(e) => setForm({ ...form, refundPolicy: e.target.value })} />
                </Field>
              </div>
              <Field label="Reservation Policy">
                <Textarea rows={2} value={form.reservationPolicy} onChange={(e) => setForm({ ...form, reservationPolicy: e.target.value })} />
              </Field>
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={saving}>
                  {saving ? 'Saving...' : 'Save General Settings'}
                </Button>
                {savedMsg && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <Check className="w-3.5 h-3.5" /> {savedMsg}
                  </span>
                )}
              </div>
            </form>
          </Card>

          <div className="space-y-6">
            <Card className="p-5 space-y-3 animate-fade-up">
              <h2 className="text-sm font-bold">Server Integrations</h2>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between py-2 border-b border-[#cbb79e]/30 dark:border-white/[0.06]">
                  <span>AI Menu Scanner</span>
                  <StatusText
                    label={integrations?.geminiConfigured ? 'Configured' : 'Missing Key'}
                    tone={integrations?.geminiConfigured ? 'emerald' : 'amber'}
                  />
                </div>
                <div className="flex items-center justify-between py-2">
                  <span>WhatsApp API</span>
                  <StatusText
                    label={integrations?.whatsappConfigured ? 'Configured' : 'Not Configured'}
                    tone={integrations?.whatsappConfigured ? 'emerald' : 'slate'}
                  />
                </div>
              </div>
            </Card>

            <Card className="p-5 space-y-3 animate-fade-up">
              <h2 className="text-sm font-bold">Recent Audit Logs</h2>
              {logs.length === 0 ? (
                <p className="text-xs text-[#6b5344] dark:text-stone-400">No activity recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#cbb79e]/30 dark:divide-white/[0.06] text-xs max-h-80 overflow-y-auto">
                  {logs.map((l) => (
                    <div key={l.id} className="py-2 space-y-0.5">
                      <p className="font-semibold">{l.summary}</p>
                      <p className="text-[#6b5344] dark:text-stone-400">{l.actorName} · {formatDateTime(l.createdAt)}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid xl:grid-cols-5 gap-6 items-start">
          {/* Customization Form */}
          <Card className="p-6 xl:col-span-3 animate-fade-up">
            <form onSubmit={handleSaveInvoiceConfig} className="space-y-6">
              <div>
                <h2 className="text-base font-bold">Configure Invoice</h2>
                <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-0.5">
                  Customize tax rules, additional charges, rounding, bill header/footer, and visible invoice fields. Changes apply to new bills and PDFs.
                </p>
              </div>

              {/* Header & Numbering */}
              <div className="grid sm:grid-cols-3 gap-4">
                <Field label="Invoice Header Title">
                  <Input
                    value={invForm.headerTitle}
                    onChange={(e) => setInvForm({ ...invForm, headerTitle: e.target.value })}
                    placeholder="TAX INVOICE"
                  />
                </Field>
                <Field label="Invoice Prefix">
                  <Input
                    value={invForm.invoicePrefix}
                    onChange={(e) => setInvForm({ ...invForm, invoicePrefix: e.target.value })}
                    placeholder="INV-"
                  />
                </Field>
                <Field label="Currency Symbol">
                  <Select
                    value={invForm.currencySymbol}
                    onChange={(e) => setInvForm({ ...invForm, currencySymbol: e.target.value })}
                  >
                    <option value="₹">INR (₹)</option>
                    <option value="$">USD ($)</option>
                    <option value="€">EUR (€)</option>
                    <option value="£">GBP (£)</option>
                    <option value="AED ">AED</option>
                  </Select>
                </Field>
              </div>

              {/* Tax / GST Block */}
              <div className="p-4 rounded-2xl border border-[#cbb79e]/40 dark:border-white/[0.09] bg-[#e5d5c1]/25 dark:bg-white/[0.02] space-y-4">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <p className="text-sm font-bold text-[#241710] dark:text-white">Enable Tax (GST / VAT)</p>
                    <p className="text-xs text-[#6b5344] dark:text-stone-400">Apply percentage tax automatically on every bill.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={invForm.enableTax}
                    onChange={(e) => setInvForm({ ...invForm, enableTax: e.target.checked })}
                    className="w-4 h-4 accent-[#e8452e]"
                  />
                </label>
                <div className="grid sm:grid-cols-3 gap-4">
                  <Field label="Tax Label">
                    <Input
                      value={invForm.taxLabel}
                      onChange={(e) => setInvForm({ ...invForm, taxLabel: e.target.value })}
                      placeholder="GST / VAT"
                      disabled={!invForm.enableTax}
                    />
                  </Field>
                  <Field label="Tax Rate (%)">
                    <Input
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      className="tabular-nums"
                      value={invForm.gstRate}
                      onChange={(e) => setInvForm({ ...invForm, gstRate: e.target.value })}
                      disabled={!invForm.enableTax}
                    />
                  </Field>
                  <Field label="Tax / GST ID Number">
                    <Input
                      value={invForm.gstNumber}
                      onChange={(e) => setInvForm({ ...invForm, gstNumber: e.target.value })}
                      placeholder="Optional"
                    />
                  </Field>
                </div>
              </div>

              {/* Service Charge Block */}
              <div className="p-4 rounded-2xl border border-[#cbb79e]/40 dark:border-white/[0.09] bg-[#e5d5c1]/25 dark:bg-white/[0.02] space-y-4">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <p className="text-sm font-bold text-[#241710] dark:text-white">Enable Service Charge</p>
                    <p className="text-xs text-[#6b5344] dark:text-stone-400">Optional percentage charge on dining bills.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={invForm.enableServiceCharge}
                    onChange={(e) => setInvForm({ ...invForm, enableServiceCharge: e.target.checked })}
                    className="w-4 h-4 accent-[#e8452e]"
                  />
                </label>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Service Charge Label">
                    <Input
                      value={invForm.serviceChargeLabel}
                      onChange={(e) => setInvForm({ ...invForm, serviceChargeLabel: e.target.value })}
                      disabled={!invForm.enableServiceCharge}
                    />
                  </Field>
                  <Field label="Service Charge (%)">
                    <Input
                      type="number"
                      min="0"
                      max="30"
                      step="0.5"
                      className="tabular-nums"
                      value={invForm.serviceChargeRate}
                      onChange={(e) => setInvForm({ ...invForm, serviceChargeRate: e.target.value })}
                      disabled={!invForm.enableServiceCharge}
                    />
                  </Field>
                </div>
              </div>

              {/* Custom Extra Charge Block */}
              <div className="p-4 rounded-2xl border border-[#cbb79e]/40 dark:border-white/[0.09] bg-[#e5d5c1]/25 dark:bg-white/[0.02] space-y-4">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <p className="text-sm font-bold text-[#241710] dark:text-white">Additional Custom Charge</p>
                    <p className="text-xs text-[#6b5344] dark:text-stone-400">Add a flat or percentage fee (e.g., Packaging Fee, Cess).</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={invForm.enableCustomCharge}
                    onChange={(e) => setInvForm({ ...invForm, enableCustomCharge: e.target.checked })}
                    className="w-4 h-4 accent-[#e8452e]"
                  />
                </label>
                <div className="grid sm:grid-cols-3 gap-4">
                  <Field label="Charge Label">
                    <Input
                      value={invForm.customChargeLabel}
                      onChange={(e) => setInvForm({ ...invForm, customChargeLabel: e.target.value })}
                      disabled={!invForm.enableCustomCharge}
                    />
                  </Field>
                  <Field label="Calculation Type">
                    <Select
                      value={invForm.customChargeType}
                      disabled={!invForm.enableCustomCharge}
                      onChange={(e) =>
                        setInvForm({ ...invForm, customChargeType: e.target.value as 'percent' | 'flat' })
                      }
                    >
                      <option value="flat">Flat Amount ({invForm.currencySymbol})</option>
                      <option value="percent">Percentage (%)</option>
                    </Select>
                  </Field>
                  <Field label={invForm.customChargeType === 'percent' ? 'Rate (%)' : `Amount (${invForm.currencySymbol})`}>
                    <Input
                      type="number"
                      min="0"
                      step="0.5"
                      className="tabular-nums"
                      value={invForm.customChargeValue}
                      onChange={(e) => setInvForm({ ...invForm, customChargeValue: e.target.value })}
                      disabled={!invForm.enableCustomCharge}
                    />
                  </Field>
                </div>
              </div>

              {/* Calculation Rules & Display Fields */}
              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                <label className="glass-control px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invForm.taxAfterDiscount}
                    onChange={(e) => setInvForm({ ...invForm, taxAfterDiscount: e.target.checked })}
                    className="accent-[#e8452e] w-4 h-4"
                  />
                  <span>Calculate tax after discount</span>
                </label>
                <label className="glass-control px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invForm.roundOffTotal}
                    onChange={(e) => setInvForm({ ...invForm, roundOffTotal: e.target.checked })}
                    className="accent-[#e8452e] w-4 h-4"
                  />
                  <span>Round off final total</span>
                </label>
                <label className="glass-control px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invForm.showAddress}
                    onChange={(e) => setInvForm({ ...invForm, showAddress: e.target.checked })}
                    className="accent-[#e8452e] w-4 h-4"
                  />
                  <span>Show restaurant address</span>
                </label>
                <label className="glass-control px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invForm.showGstNumber}
                    onChange={(e) => setInvForm({ ...invForm, showGstNumber: e.target.checked })}
                    className="accent-[#e8452e] w-4 h-4"
                  />
                  <span>Show Tax / GST ID</span>
                </label>
                <label className="glass-control px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invForm.showCustomerDetails}
                    onChange={(e) => setInvForm({ ...invForm, showCustomerDetails: e.target.checked })}
                    className="accent-[#e8452e] w-4 h-4"
                  />
                  <span>Show customer name &amp; phone</span>
                </label>
                <label className="glass-control px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invForm.showTableNumber}
                    onChange={(e) => setInvForm({ ...invForm, showTableNumber: e.target.checked })}
                    className="accent-[#e8452e] w-4 h-4"
                  />
                  <span>Show table number</span>
                </label>
              </div>

              {/* Payment Methods */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-300">Accepted Payment Methods</span>
                <div className="flex flex-wrap gap-2.5">
                  {(['cash', 'upi', 'card', 'other'] as PaymentMethod[]).map((m) => (
                    <label key={m} className="glass-control px-3.5 py-2 rounded-2xl inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={invForm.paymentMethods.includes(m)}
                        onChange={() => togglePaymentMethod(m)}
                        className="accent-[#e8452e]"
                      />
                      <span className="uppercase">{m}</span>
                    </label>
                  ))}
                </div>
              </div>

              <Field label="Invoice Footer Note">
                <Textarea
                  rows={2}
                  value={invForm.billingNotes}
                  onChange={(e) => setInvForm({ ...invForm, billingNotes: e.target.value })}
                  placeholder="Thank you for dining with us!"
                />
              </Field>

              <div className="flex items-center gap-3">
                <Button type="submit" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Invoice Settings'}
                </Button>
                {savedMsg && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <Check className="w-3.5 h-3.5" /> {savedMsg}
                  </span>
                )}
              </div>
            </form>
          </Card>

          {/* Live Bill Layout Preview */}
          <Card className="p-6 xl:col-span-2 sticky top-24 space-y-4 animate-fade-up">
            <div className="flex items-center justify-between border-b border-[#cbb79e]/40 dark:border-white/[0.08] pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#d93822] dark:text-[#ff7864]">
                Sample Bill Preview
              </span>
              <span className="text-xs font-mono text-[#6b5344] dark:text-stone-400">
                {invForm.invoicePrefix || 'INV-'}102489
              </span>
            </div>

            <div className="space-y-1 text-center pb-3 border-b border-dashed border-[#cbb79e]/60 dark:border-white/[0.15]">
              <p className="text-lg font-bold text-[#241710] dark:text-white">
                {restaurant?.name || 'Your Restaurant'}
              </p>
              {invForm.showAddress && (
                <p className="text-xs text-[#6b5344] dark:text-stone-400">
                  {restaurant?.address || 'Restaurant Address'}
                </p>
              )}
              {invForm.showGstNumber && (invForm.gstNumber || restaurant?.gstNumber) && (
                <p className="text-[11px] font-mono text-[#6b5344] dark:text-stone-400">
                  {invForm.taxLabel || 'GST'} ID: {invForm.gstNumber || restaurant?.gstNumber}
                </p>
              )}
              <p className="text-[11px] font-bold tracking-widest uppercase pt-2 text-[#241710] dark:text-stone-200">
                {invForm.headerTitle || 'TAX INVOICE'}
              </p>
            </div>

            {(invForm.showTableNumber || invForm.showCustomerDetails) && (
              <div className="flex justify-between text-xs text-[#6b5344] dark:text-stone-400">
                <span>{invForm.showTableNumber ? 'Table 04' : ''}</span>
                <span>{invForm.showCustomerDetails ? 'Sample Guest · 9876543210' : ''}</span>
              </div>
            )}

            <div className="space-y-1.5 text-xs py-2 border-y border-dashed border-[#cbb79e]/60 dark:border-white/[0.15]">
              <div className="flex justify-between">
                <span>2× Sample Dish</span>
                <span className="font-mono tabular-nums">{formatCurrency(1000, invForm.currencySymbol)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Discount (10%)</span>
                <span className="font-mono tabular-nums">-{formatCurrency(preview.discountAmount, invForm.currencySymbol)}</span>
              </div>
              {preview.gstAmount > 0 && (
                <div className="flex justify-between text-[#6b5344] dark:text-stone-400">
                  <span>{invForm.taxLabel || 'GST'} ({preview.gstRate}%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(preview.gstAmount, invForm.currencySymbol)}</span>
                </div>
              )}
              {preview.serviceChargeAmount > 0 && (
                <div className="flex justify-between text-[#6b5344] dark:text-stone-400">
                  <span>{invForm.serviceChargeLabel || 'Service Charge'} ({preview.serviceChargeRate}%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(preview.serviceChargeAmount, invForm.currencySymbol)}</span>
                </div>
              )}
              {preview.customChargeAmount > 0 && (
                <div className="flex justify-between text-[#6b5344] dark:text-stone-400">
                  <span>{invForm.customChargeLabel || 'Custom Charge'}</span>
                  <span className="font-mono tabular-nums">{formatCurrency(preview.customChargeAmount, invForm.currencySymbol)}</span>
                </div>
              )}
              {Math.abs(preview.roundOffAmount) >= 0.005 && (
                <div className="flex justify-between text-[#6b5344] dark:text-stone-400">
                  <span>Round Off</span>
                  <span className="font-mono tabular-nums">{formatCurrency(preview.roundOffAmount, invForm.currencySymbol)}</span>
                </div>
              )}
            </div>

            <div className="flex justify-between text-base font-bold text-[#241710] dark:text-white">
              <span>Total Payable</span>
              <span className="font-mono tabular-nums">{formatCurrency(preview.grandTotal, invForm.currencySymbol)}</span>
            </div>

            {invForm.billingNotes && (
              <p className="text-center text-xs text-[#6b5344] dark:text-stone-400 pt-2 border-t border-dashed border-[#cbb79e]/60 dark:border-white/[0.15]">
                {invForm.billingNotes}
              </p>
            )}

            <p className="text-[11px] text-[#7c6252] dark:text-stone-500 text-center">
              Payments: {invForm.paymentMethods.map((m) => m.toUpperCase()).join(' · ')}
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
