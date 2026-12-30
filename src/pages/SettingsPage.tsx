import { useEffect, useState } from 'react';
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { formatDateTime, isValidPhone, sanitizeName, sanitizePhone } from '@/src/lib/utils';
import { Button, Card, Field, Input, PageHeader, StatusText, Textarea } from '@/src/components/ui/Primitives';
import type { AuditLog } from '@/src/types';

export function SettingsPage() {
  const { restaurant, refreshRestaurant, writeAuditLog } = useAuth();
  const [form, setForm] = useState({
    name: restaurant?.name || '',
    address: restaurant?.address || '',
    phone: restaurant?.phone || '',
    email: restaurant?.email || '',
    gstRate: String(restaurant?.gstRate ?? 5),
    gstNumber: restaurant?.gstNumber || '',
    serviceChargeRate: String(restaurant?.serviceChargeRate ?? 0),
    cancellationPolicy: restaurant?.cancellationPolicy || '',
    refundPolicy: restaurant?.refundPolicy || '',
    reservationPolicy: restaurant?.reservationPolicy || '',
    billingNotes: restaurant?.billingNotes || '',
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id) return;
    if (form.phone && !isValidPhone(form.phone)) {
      setPhoneError('Enter exactly 10 digits.');
      return;
    }
    setPhoneError(null);
    setSaving(true);
    setSaved(false);
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id), {
        name: form.name.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        gstRate: Number(form.gstRate) || 0,
        gstNumber: form.gstNumber.trim(),
        serviceChargeRate: Number(form.serviceChargeRate) || 0,
        cancellationPolicy: form.cancellationPolicy.trim(),
        refundPolicy: form.refundPolicy.trim(),
        reservationPolicy: form.reservationPolicy.trim(),
        billingNotes: form.billingNotes.trim(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('settings.updated', 'restaurant', 'Updated restaurant profile and policies', restaurant.id);
      await refreshRestaurant();
      setSaved(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Update restaurant details, tax rules, integrations, and view audit logs."
      />

      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <Card className="p-6 lg:col-span-2 animate-fade-up">
          <form onSubmit={handleSave} className="space-y-5">
            <h2 className="text-base font-bold">Restaurant Profile & Policies</h2>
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
              <Field label="GST / Tax ID">
                <Input value={form.gstNumber} onChange={(e) => setForm({ ...form, gstNumber: e.target.value })} />
              </Field>
              <Field label="GST Rate (%)">
                <Input type="number" step="0.5" min="0" max="50" value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: e.target.value })} />
              </Field>
              <Field label="Service Charge (%)">
                <Input type="number" step="0.5" min="0" max="30" value={form.serviceChargeRate} onChange={(e) => setForm({ ...form, serviceChargeRate: e.target.value })} />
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
            <Field label="Invoice Footer Note">
              <Input value={form.billingNotes} onChange={(e) => setForm({ ...form, billingNotes: e.target.value })} />
            </Field>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : 'Save Settings'}
              </Button>
              {saved && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <Check className="w-3.5 h-3.5" /> Saved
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
    </div>
  );
}
