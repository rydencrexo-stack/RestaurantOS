import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { CheckCircle2, Download, MessageSquare, Printer, Receipt, RotateCcw } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import {
  calculateInvoiceTotals,
  canAccess,
  downloadInvoicePdf,
  formatCurrency,
  formatDateTime,
  generateId,
  resolveInvoiceConfig,
} from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, StatusText } from '@/src/components/ui/Primitives';
import type { Invoice, Order, PaymentMethod, PaymentRecord, TableSession } from '@/src/types';

export function BillingPage() {
  const { restaurant, user, profile, role, writeAuditLog } = useAuth();
  const sym = restaurant?.currencySymbol || '₹';
  const canSendWhatsapp = canAccess(role || 'owner', ['owner', 'manager']);

  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [sessions, setSessions] = useState<TableSession[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);

  const invCfg = resolveInvoiceConfig(restaurant);
  const [activeBillSession, setActiveBillSession] = useState<TableSession | null>(null);
  const [sessionOrders, setSessionOrders] = useState<Order[]>([]);
  const [discountPercent, setDiscountPercent] = useState('0');
  const [gstRateInput, setGstRateInput] = useState(String(restaurant?.gstRate ?? 0));
  const [serviceRateInput, setServiceRateInput] = useState(String(restaurant?.serviceChargeRate ?? 0));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [paymentAmountInput, setPaymentAmountInput] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [creatingBill, setCreatingBill] = useState(false);

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [invoicePayments, setInvoicePayments] = useState<PaymentRecord[]>([]);
  const [addPayAmount, setAddPayAmount] = useState('');
  const [addPayMethod, setAddPayMethod] = useState<PaymentMethod>('cash');
  const [addPayRef, setAddPayRef] = useState('');

  const [waConfirmInvoice, setWaConfirmInvoice] = useState<Invoice | null>(null);
  const [waSending, setWaSending] = useState(false);
  const [waFeedback, setWaFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [refundInvoice, setRefundInvoice] = useState<Invoice | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const unsubSess = onSnapshot(
      query(
        collection(db, 'restaurants', rid, 'tableSessions'),
        where('status', 'in', ['active', 'ordering_closed']),
        limit(100)
      ),
      (snap) => setSessions(snap.docs.map((d) => d.data() as TableSession)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/tableSessions`)
    );
    const unsubInv = onSnapshot(
      query(collection(db, 'restaurants', rid, 'invoices'), orderBy('createdAt', 'desc'), limit(150)),
      (snap) => setInvoices(snap.docs.map((d) => d.data() as Invoice)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/invoices`)
    );
    return () => {
      unsubSess();
      unsubInv();
    };
  }, [restaurant?.id]);

  const openSessionBilling = async (sess: TableSession) => {
    if (!restaurant?.id) return;
    setActiveBillSession(sess);
    setDiscountPercent('0');
    setGstRateInput(String(restaurant?.gstRate ?? 0));
    setServiceRateInput(String(restaurant?.serviceChargeRate ?? 0));
    setPaymentRef('');
    setWaFeedback(null);
    const ordSnap = await getDocs(
      query(collection(db, 'restaurants', restaurant.id, 'orders'), where('sessionId', '==', sess.id))
    );
    const list = ordSnap.docs.map((d) => d.data() as Order).filter((o) => o.status !== 'cancelled');
    setSessionOrders(list);
    setPaymentAmountInput('');
  };

  const consolidatedItems = (() => {
    const map = new Map<string, { name: string; quantity: number; unitPrice: number; lineTotal: number }>();
    sessionOrders.forEach((o) => {
      (o.items || []).forEach((it) => {
        const key = `${it.name}_${it.unitPrice}`;
        const prev = map.get(key) || { name: it.name, quantity: 0, unitPrice: it.unitPrice, lineTotal: 0 };
        prev.quantity += it.quantity;
        prev.lineTotal += it.lineTotal;
        map.set(key, prev);
      });
    });
    return Array.from(map.values());
  })();

  const subtotal = consolidatedItems.reduce((sum, i) => sum + i.lineTotal, 0);
  const calc = calculateInvoiceTotals({
    subtotal,
    discountPercent: Number(discountPercent) || 0,
    gstRate: Number(gstRateInput) || 0,
    serviceChargeRate: Number(serviceRateInput) || 0,
    config: invCfg,
  });
  const {
    discountPercent: discPct,
    discountAmount,
    gstRate,
    gstAmount,
    serviceChargeRate: serviceRate,
    serviceChargeAmount,
    customChargeAmount,
    roundOffAmount,
    grandTotal,
  } = calc;

  const handleFinalizeAndCloseTable = async () => {
    if (!restaurant?.id || !user || !activeBillSession) return;
    setCreatingBill(true);
    try {
      const rid = restaurant.id;
      const invoiceId = generateId('inv');
      const invoiceNumber = `${invCfg.invoicePrefix}${Date.now().toString().slice(-6)}`;
      const paidVal =
        paymentAmountInput.trim() === '' ? grandTotal : Math.max(0, Math.min(Number(paymentAmountInput) || 0, grandTotal));
      const paymentStatus = paidVal >= grandTotal - 0.01 ? 'paid' : paidVal > 0 ? 'partial' : 'pending';

      const invData: Omit<Invoice, 'createdAt' | 'updatedAt'> = {
        id: invoiceId,
        invoiceNumber,
        restaurantId: rid,
        sessionId: activeBillSession.id,
        tableId: activeBillSession.tableId,
        tableNumber: activeBillSession.tableNumber,
        customerName: activeBillSession.customerName,
        customerPhone: activeBillSession.customerPhone,
        items: consolidatedItems,
        subtotal,
        discountPercent: discPct,
        discountAmount,
        gstRate,
        gstAmount,
        taxLabel: invCfg.taxLabel,
        serviceChargeRate: serviceRate,
        serviceChargeAmount,
        serviceChargeLabel: invCfg.serviceChargeLabel,
        ...(invCfg.enableCustomCharge && customChargeAmount > 0
          ? { customChargeLabel: invCfg.customChargeLabel, customChargeAmount }
          : {}),
        ...(Math.abs(roundOffAmount) >= 0.005 ? { roundOffAmount } : {}),
        headerTitle: invCfg.headerTitle,
        footerNote: restaurant.billingNotes || '',
        totalAmount: grandTotal,
        paidAmount: paidVal,
        refundedAmount: 0,
        paymentStatus,
        whatsappStatus: 'not_sent',
        createdBy: user.uid,
      };

      await setDoc(doc(db, 'restaurants', rid, 'invoices', invoiceId), {
        ...invData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (paidVal > 0) {
        const payId = generateId('pay');
        await setDoc(doc(db, 'restaurants', rid, 'payments', payId), {
          id: payId,
          invoiceId,
          restaurantId: rid,
          amount: paidVal,
          method: paymentMethod,
          reference: paymentRef.trim(),
          isRefund: false,
          recordedBy: user.uid,
          recordedByName: profile?.displayName || 'Cashier',
          createdAt: serverTimestamp(),
        });
      }

      // Close session & mark orders completed & set table to cleaning
      await updateDoc(doc(db, 'restaurants', rid, 'tableSessions', activeBillSession.id), {
        status: 'closed',
        closedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'restaurants', rid, 'tables', activeBillSession.tableId), {
        status: 'cleaning',
        activeSessionId: '',
        updatedAt: serverTimestamp(),
      });
      for (const ord of sessionOrders) {
        await updateDoc(doc(db, 'restaurants', rid, 'orders', ord.id), {
          status: 'completed',
          updatedAt: serverTimestamp(),
        });
      }

      await writeAuditLog(
        'invoice.finalized',
        'invoice',
        `Finalized ${invoiceNumber} for Table ${activeBillSession.tableNumber} (${formatCurrency(grandTotal, sym)})`,
        invoiceId
      );

      setActiveBillSession(null);
      setTab('history');
      setSelectedInvoice({ ...invData, createdAt: new Date() });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/invoices`);
    } finally {
      setCreatingBill(false);
    }
  };

  const openInvoiceDetail = async (inv: Invoice) => {
    setSelectedInvoice(inv);
    setWaFeedback(null);
    setAddPayAmount('');
    setAddPayRef('');
    if (!restaurant?.id) return;
    const paySnap = await getDocs(
      query(collection(db, 'restaurants', restaurant.id, 'payments'), where('invoiceId', '==', inv.id))
    );
    setInvoicePayments(paySnap.docs.map((d) => d.data() as PaymentRecord));
  };

  const handleRecordSplitPayment = async () => {
    if (!restaurant?.id || !user || !selectedInvoice) return;
    const amt = Number(addPayAmount);
    if (!amt || amt <= 0) return;
    const payId = generateId('pay');
    try {
      await setDoc(doc(db, 'restaurants', restaurant.id, 'payments', payId), {
        id: payId,
        invoiceId: selectedInvoice.id,
        restaurantId: restaurant.id,
        amount: amt,
        method: addPayMethod,
        reference: addPayRef.trim(),
        isRefund: false,
        recordedBy: user.uid,
        recordedByName: profile?.displayName || 'Cashier',
        createdAt: serverTimestamp(),
      });
      const newPaid = (selectedInvoice.paidAmount || 0) + amt;
      const newStatus = newPaid >= selectedInvoice.totalAmount - 0.01 ? 'paid' : 'partial';
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'invoices', selectedInvoice.id), {
        paidAmount: increment(amt),
        paymentStatus: newStatus,
        updatedAt: serverTimestamp(),
      });
      setSelectedInvoice({ ...selectedInvoice, paidAmount: newPaid, paymentStatus: newStatus });
      setAddPayAmount('');
      setAddPayRef('');
      await openInvoiceDetail({ ...selectedInvoice, paidAmount: newPaid, paymentStatus: newStatus });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/payments`);
    }
  };

  const handleConfirmSendWhatsApp = async () => {
    if (!waConfirmInvoice || !restaurant) return;
    setWaSending(true);
    setWaFeedback(null);
    try {
      const itemsSummary = waConfirmInvoice.items
        .map((i) => `${i.quantity}× ${i.name} — ${sym}${i.lineTotal.toFixed(2)}`)
        .join('\n');
      const resp = await fetch('/api/whatsapp/send-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toPhone: waConfirmInvoice.customerPhone,
          restaurantName: restaurant.name,
          invoiceNumber: waConfirmInvoice.invoiceNumber,
          customerName: waConfirmInvoice.customerName,
          tableNumber: waConfirmInvoice.tableNumber,
          totalAmount: waConfirmInvoice.totalAmount,
          currencySymbol: sym,
          itemsSummary,
        }),
      });
      const json = (await resp.json()) as { sent?: boolean; configured?: boolean; error?: string };
      if (!resp.ok || !json.sent) {
        await updateDoc(doc(db, 'restaurants', restaurant.id, 'invoices', waConfirmInvoice.id), {
          whatsappStatus: 'failed',
          whatsappMessage: json.error || 'Failed to send invoice.',
          updatedAt: serverTimestamp(),
        });
        setWaFeedback({
          type: 'error',
          message: json.error || 'WhatsApp delivery failed.',
        });
      } else {
        await updateDoc(doc(db, 'restaurants', restaurant.id, 'invoices', waConfirmInvoice.id), {
          whatsappStatus: 'sent',
          whatsappSentAt: new Date().toISOString(),
          whatsappMessage: 'Delivered via WhatsApp Business Platform API.',
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'invoice.whatsapp_sent',
          'invoice',
          `Sent ${waConfirmInvoice.invoiceNumber} to ${waConfirmInvoice.customerPhone} via WhatsApp`,
          waConfirmInvoice.id
        );
        setWaFeedback({
          type: 'success',
          message: `Invoice sent to ${waConfirmInvoice.customerPhone} via WhatsApp Business API.`,
        });
      }
      setWaConfirmInvoice(null);
    } catch (err) {
      setWaFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to reach WhatsApp service.',
      });
      setWaConfirmInvoice(null);
    } finally {
      setWaSending(false);
    }
  };

  const handleRecordRefund = async () => {
    if (!restaurant?.id || !user || !refundInvoice) return;
    const amt = Number(refundAmount);
    if (!amt || amt <= 0 || !refundReason.trim()) return;
    try {
      const payId = generateId('ref');
      await setDoc(doc(db, 'restaurants', restaurant.id, 'payments', payId), {
        id: payId,
        invoiceId: refundInvoice.id,
        restaurantId: restaurant.id,
        amount: amt,
        method: 'other',
        isRefund: true,
        refundReason: refundReason.trim(),
        recordedBy: user.uid,
        recordedByName: profile?.displayName || 'Manager',
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'invoices', refundInvoice.id), {
        refundedAmount: increment(amt),
        paymentStatus: 'refunded',
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        'invoice.refunded',
        'invoice',
        `Refunded ${formatCurrency(amt, sym)} on ${refundInvoice.invoiceNumber}: ${refundReason.trim()}`,
        refundInvoice.id
      );
      setRefundInvoice(null);
      setRefundAmount('');
      setRefundReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/payments`);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Invoices"
        subtitle="Finalize active table sessions, record split payments, download PDFs, and send WhatsApp invoices."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`px-4 py-2 text-xs font-semibold rounded-2xl transition-all duration-200 cursor-pointer ${
                tab === 'active'
                  ? 'bg-[#e8452e] text-white shadow-[0_8px_20px_-8px_rgba(232,69,46,0.7)]'
                  : 'glass-control text-[#5e4637] dark:text-stone-300 hover:bg-[#e5d5c1]/80 dark:hover:bg-white/[0.1]'
              }`}
            >
              Active Tables ({sessions.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-4 py-2 text-xs font-semibold rounded-2xl transition-all duration-200 cursor-pointer ${
                tab === 'history'
                  ? 'bg-[#e8452e] text-white shadow-[0_8px_20px_-8px_rgba(232,69,46,0.7)]'
                  : 'glass-control text-[#5e4637] dark:text-stone-300 hover:bg-[#e5d5c1]/80 dark:hover:bg-white/[0.1]'
              }`}
            >
              Invoice History ({invoices.length})
            </button>
          </div>
        }
      />

      {waFeedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm flex items-center gap-2 ${
            waFeedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
          }`}
        >
          {waFeedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{waFeedback.message}</span>
        </div>
      )}

      {tab === 'active' ? (
        sessions.length === 0 ? (
          <EmptyState
            title="No active table sessions"
            description="When waiters open a table session and submit orders, it appears here ready for counter billing."
          />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {sessions.map((s) => (
              <Card key={s.id} hover className="p-5 space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-bold tabular-nums text-[#241710] dark:text-white">
                      Table {s.tableNumber}
                    </h3>
                    <p className="text-xs text-[#6b5344] dark:text-stone-400">
                      {s.customerName} · {s.customerPhone}
                    </p>
                  </div>
                  <StatusText
                    label={s.status.replace('_', ' ')}
                    tone={s.status === 'ordering_closed' ? 'amber' : 'emerald'}
                  />
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-[#cbb79e]/35 dark:border-white/[0.08]">
                  <div>
                    <p className="text-xs text-[#6b5344] dark:text-stone-400">{s.orderCount} order round{s.orderCount === 1 ? '' : 's'}</p>
                    <p className="text-base font-mono font-bold tabular-nums text-[#241710] dark:text-white">
                      {formatCurrency(s.runningSubtotal, sym)}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => openSessionBilling(s)}>
                    <Receipt className="w-3.5 h-3.5" />
                    Prepare Bill
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : invoices.length === 0 ? (
        <EmptyState
          title="No finalized invoices yet"
          description="Close an active table session to generate its GST tax invoice."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                <tr>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">WhatsApp</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#e5d5c1]/30 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3 font-mono text-xs">{inv.invoiceNumber}</td>
                    <td className="px-4 py-3 tabular-nums">Table {inv.tableNumber}</td>
                    <td className="px-4 py-3">
                      <p className="text-[#241710] dark:text-stone-100">{inv.customerName}</p>
                      <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400">{inv.customerPhone}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#6b5344] dark:text-stone-400 tabular-nums whitespace-nowrap">
                      {formatDateTime(inv.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={inv.paymentStatus}
                        tone={inv.paymentStatus === 'paid' ? 'emerald' : inv.paymentStatus === 'partial' ? 'amber' : inv.paymentStatus === 'refunded' ? 'rose' : 'slate'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={inv.whatsappStatus.replace('_', ' ')}
                        tone={inv.whatsappStatus === 'sent' ? 'emerald' : inv.whatsappStatus === 'failed' ? 'rose' : 'slate'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                      {formatCurrency(inv.totalAmount, sym)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="secondary" onClick={() => openInvoiceDetail(inv)}>
                          View
                        </Button>
                        {restaurant && (
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Download PDF"
                            onClick={() => downloadInvoicePdf(inv, restaurant)}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {canSendWhatsapp && (
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Send Invoice on WhatsApp"
                            onClick={() => setWaConfirmInvoice(inv)}
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-[#d93822] dark:text-[#ff7864]" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Active Session Billing Modal */}
      <Modal
        open={Boolean(activeBillSession)}
        title={`Finalize Bill — Table ${activeBillSession?.tableNumber}`}
        description={
          activeBillSession
            ? `${activeBillSession.customerName} · ${activeBillSession.customerPhone}`
            : undefined
        }
        size="lg"
        onClose={() => setActiveBillSession(null)}
      >
        <div className="space-y-5">
          <div className="border border-[#cbb79e]/40 dark:border-white/[0.08] rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                <tr>
                  <th className="px-4 py-2">Item</th>
                  <th className="px-4 py-2 text-right">Qty</th>
                  <th className="px-4 py-2 text-right">Rate</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                {consolidatedItems.map((it) => (
                  <tr key={`${it.name}-${it.unitPrice}`}>
                    <td className="px-4 py-2">{it.name}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{it.quantity}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{formatCurrency(it.unitPrice, sym)}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{formatCurrency(it.lineTotal, sym)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Field label="Discount (%)">
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    className="tabular-nums"
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                  />
                </Field>
                <Field label={`${invCfg.taxLabel} (%)`}>
                  <Input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    className="tabular-nums"
                    value={gstRateInput}
                    disabled={!invCfg.enableTax}
                    onChange={(e) => setGstRateInput(e.target.value)}
                  />
                </Field>
                <Field label="Service (%)">
                  <Input
                    type="number"
                    min="0"
                    max="30"
                    step="0.5"
                    className="tabular-nums"
                    value={serviceRateInput}
                    disabled={!invCfg.enableServiceCharge}
                    onChange={(e) => setServiceRateInput(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Payment Method">
                <Select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                >
                  {(restaurant?.paymentMethods || ['upi', 'cash', 'card', 'other']).map((m) => (
                    <option key={m} value={m}>
                      {m.toUpperCase()}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={`Amount Received Now (${sym})`}
                hint="Leave blank for full payment, or enter less for partial/split bill."
              >
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  className="tabular-nums"
                  placeholder={grandTotal.toFixed(2)}
                  value={paymentAmountInput}
                  onChange={(e) => setPaymentAmountInput(e.target.value)}
                />
              </Field>
              <Field label="Reference / Note (Optional)">
                <Input
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="UPI ref or card last 4"
                />
              </Field>
            </div>

            <div className="p-4 rounded-2xl bg-[#e5d5c1]/40 dark:bg-white/[0.04] border border-[#cbb79e]/35 dark:border-white/[0.08] space-y-2 text-sm h-fit">
              <div className="flex justify-between">
                <span className="text-[#6b5344] dark:text-stone-400">Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrency(subtotal, sym)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Discount ({discPct}%)</span>
                  <span className="font-mono tabular-nums">-{formatCurrency(discountAmount, sym)}</span>
                </div>
              )}
              {invCfg.enableTax && (
                <div className="flex justify-between">
                  <span className="text-[#6b5344] dark:text-stone-400">{invCfg.taxLabel} ({gstRate}%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(gstAmount, sym)}</span>
                </div>
              )}
              {invCfg.enableServiceCharge && (
                <div className="flex justify-between">
                  <span className="text-[#6b5344] dark:text-stone-400">{invCfg.serviceChargeLabel} ({serviceRate}%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(serviceChargeAmount, sym)}</span>
                </div>
              )}
              {customChargeAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#6b5344] dark:text-stone-400">{invCfg.customChargeLabel}</span>
                  <span className="font-mono tabular-nums">{formatCurrency(customChargeAmount, sym)}</span>
                </div>
              )}
              {Math.abs(roundOffAmount) >= 0.005 && (
                <div className="flex justify-between text-xs">
                  <span className="text-[#6b5344] dark:text-stone-400">Round Off</span>
                  <span className="font-mono tabular-nums">{formatCurrency(roundOffAmount, sym)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-[#cbb79e]/45 dark:border-white/[0.1] flex justify-between text-base font-bold">
                <span>Total Payable</span>
                <span className="font-mono tabular-nums">{formatCurrency(grandTotal, sym)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setActiveBillSession(null)}>
              Cancel
            </Button>
            <Button onClick={handleFinalizeAndCloseTable} disabled={creatingBill || consolidatedItems.length === 0}>
              {creatingBill ? 'Finalizing...' : 'Close Table & Generate Invoice'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Invoice Detail / Split Payment / Print / WhatsApp Modal */}
      <Modal
        open={Boolean(selectedInvoice)}
        title={`Invoice ${selectedInvoice?.invoiceNumber || ''}`}
        onClose={() => setSelectedInvoice(null)}
        size="lg"
      >
        {selectedInvoice && restaurant && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#cbb79e]/40 dark:border-white/[0.08] text-sm">
              <div>
                <p className="font-bold text-base text-[#241710] dark:text-white">{restaurant.name}</p>
                {restaurant.address && <p className="text-xs text-[#6b5344] dark:text-stone-400">{restaurant.address}</p>}
                {restaurant.gstNumber && <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400">GSTIN: {restaurant.gstNumber}</p>}
              </div>
              <div className="text-right text-xs text-[#6b5344] dark:text-stone-400">
                <p className="font-semibold text-[#241710] dark:text-stone-100">Table {selectedInvoice.tableNumber}</p>
                <p>{selectedInvoice.customerName} · {selectedInvoice.customerPhone}</p>
                <p>{formatDateTime(selectedInvoice.createdAt)}</p>
              </div>
            </div>

            <div className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07] text-sm">
              {selectedInvoice.items.map((it, idx) => (
                <div key={idx} className="py-2 flex justify-between">
                  <span>
                    <span className="font-mono mr-2 tabular-nums">{it.quantity}×</span>
                    {it.name}
                  </span>
                  <span className="font-mono tabular-nums">{formatCurrency(it.lineTotal, sym)}</span>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-2xl bg-[#e5d5c1]/40 dark:bg-white/[0.04] border border-[#cbb79e]/35 dark:border-white/[0.08] space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[#6b5344] dark:text-stone-400">Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.subtotal, sym)}</span>
              </div>
              {selectedInvoice.discountAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#6b5344] dark:text-stone-400">Discount</span>
                  <span className="font-mono tabular-nums">-{formatCurrency(selectedInvoice.discountAmount, sym)}</span>
                </div>
              )}
              {selectedInvoice.gstAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#6b5344] dark:text-stone-400">
                    {selectedInvoice.taxLabel || invCfg.taxLabel} ({selectedInvoice.gstRate}%)
                  </span>
                  <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.gstAmount, sym)}</span>
                </div>
              )}
              {selectedInvoice.serviceChargeAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#6b5344] dark:text-stone-400">
                    {selectedInvoice.serviceChargeLabel || invCfg.serviceChargeLabel} ({selectedInvoice.serviceChargeRate}%)
                  </span>
                  <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.serviceChargeAmount, sym)}</span>
                </div>
              )}
              {selectedInvoice.customChargeAmount && selectedInvoice.customChargeAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#6b5344] dark:text-stone-400">
                    {selectedInvoice.customChargeLabel || invCfg.customChargeLabel}
                  </span>
                  <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.customChargeAmount, sym)}</span>
                </div>
              )}
              {selectedInvoice.roundOffAmount && Math.abs(selectedInvoice.roundOffAmount) >= 0.005 && (
                <div className="flex justify-between text-xs">
                  <span className="text-[#6b5344] dark:text-stone-400">Round Off</span>
                  <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.roundOffAmount, sym)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-base pt-2 border-t border-[#cbb79e]/45 dark:border-white/[0.1]">
                <span>Total Payable</span>
                <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.totalAmount, sym)}</span>
              </div>
              <div className="flex justify-between text-xs text-[#6b5344] dark:text-stone-400">
                <span>Paid</span>
                <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.paidAmount, sym)}</span>
              </div>
              {selectedInvoice.refundedAmount > 0 && (
                <div className="flex justify-between text-xs text-[#d93822] dark:text-[#ff7864]">
                  <span>Refunded</span>
                  <span className="font-mono tabular-nums">{formatCurrency(selectedInvoice.refundedAmount, sym)}</span>
                </div>
              )}
            </div>

            {selectedInvoice.paymentStatus !== 'paid' && selectedInvoice.paymentStatus !== 'refunded' && (
              <div className="p-4 border border-[#cbb79e]/40 dark:border-white/[0.08] rounded-2xl space-y-3">
                <p className="text-xs font-semibold text-[#5e4637] dark:text-stone-300">Record Additional / Split Payment</p>
                <div className="grid sm:grid-cols-4 gap-2">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Amount"
                    value={addPayAmount}
                    onChange={(e) => setAddPayAmount(e.target.value)}
                  />
                  <Select value={addPayMethod} onChange={(e) => setAddPayMethod(e.target.value as PaymentMethod)}>
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="other">Other</option>
                  </Select>
                  <Input
                    placeholder="Ref / note"
                    value={addPayRef}
                    onChange={(e) => setAddPayRef(e.target.value)}
                  />
                  <Button size="sm" onClick={handleRecordSplitPayment}>
                    Record
                  </Button>
                </div>
              </div>
            )}

            {invoicePayments.length > 0 && (
              <div className="text-xs space-y-1">
                <p className="font-semibold text-[#6b5344] dark:text-stone-400">Payment Ledger</p>
                {invoicePayments.map((p) => (
                  <div key={p.id} className="flex justify-between py-1 border-b border-[#cbb79e]/30 dark:border-white/[0.07]">
                    <span>
                      {p.isRefund ? `Refund (${p.refundReason})` : p.method.toUpperCase()} {p.reference ? `· ${p.reference}` : ''}
                    </span>
                    <span className="font-mono tabular-nums">
                      {p.isRefund ? '-' : ''}{formatCurrency(p.amount, sym)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#cbb79e]/40 dark:border-white/[0.08]">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => window.print()}>
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => downloadInvoicePdf(selectedInvoice, restaurant)}
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </Button>
                {canSendWhatsapp && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setRefundInvoice(selectedInvoice);
                      setRefundAmount('');
                      setRefundReason('');
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Refund
                  </Button>
                )}
              </div>
              {canSendWhatsapp && (
                <Button size="sm" onClick={() => setWaConfirmInvoice(selectedInvoice)}>
                  <MessageSquare className="w-3.5 h-3.5" />
                  Send Invoice on WhatsApp
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Mandatory WhatsApp Confirmation Dialog */}
      <Modal
        open={Boolean(waConfirmInvoice)}
        title="Send invoice on WhatsApp?"
        description="Only authorized owners and managers can send finalized invoices via the configured WhatsApp Business Platform API."
        onClose={() => setWaConfirmInvoice(null)}
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-[#e5d5c1]/40 dark:bg-white/[0.04] border border-[#cbb79e]/35 dark:border-white/[0.08] text-sm space-y-1">
            <p className="font-semibold text-[#241710] dark:text-white">
              {waConfirmInvoice?.invoiceNumber} · {formatCurrency(waConfirmInvoice?.totalAmount || 0, sym)}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 font-mono">
              Recipient: {waConfirmInvoice?.customerName} ({waConfirmInvoice?.customerPhone})
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setWaConfirmInvoice(null)} disabled={waSending}>
              Cancel
            </Button>
            <Button onClick={handleConfirmSendWhatsApp} disabled={waSending}>
              {waSending ? 'Sending...' : 'Yes, Send Invoice'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Refund Record Modal */}
      <Modal
        open={Boolean(refundInvoice)}
        title={`Record Refund — ${refundInvoice?.invoiceNumber || ''}`}
        onClose={() => setRefundInvoice(null)}
      >
        <div className="space-y-4">
          <Field label={`Refund Amount (${sym})`}>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
            />
          </Field>
          <Field label="Reason">
            <Input
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Authorized refund reason"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRefundInvoice(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleRecordRefund}>
              Record Refund
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
