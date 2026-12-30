import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { AlertCircle, ArrowLeft, ArrowRight, Check, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { generateId, sanitizeName, sanitizePhone } from '@/src/lib/utils';
import { Button, Card, Field, Input, Select, StatusText, Textarea } from '@/src/components/ui/Primitives';
import type { DietaryType, PaymentMethod, ScannedMenuItem } from '@/src/types';

const STEPS = [
  { id: 1, title: 'Restaurant Info' },
  { id: 2, title: 'AI Menu Scan' },
  { id: 3, title: 'Policies & Tax' },
  { id: 4, title: 'Launch' },
];

export function OnboardingPage() {
  const { restaurant, refreshRestaurant, writeAuditLog } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Restaurant Info
  const [info, setInfo] = useState({
    name: restaurant?.name || '',
    logoUrl: restaurant?.logoUrl || '',
    address: restaurant?.address || '',
    phone: restaurant?.phone || '',
    email: restaurant?.email || '',
    ownerName: restaurant?.ownerName || '',
    restaurantType: restaurant?.restaurantType || 'Casual Dining',
    openingHours: restaurant?.openingHours || '10:00',
    closingHours: restaurant?.closingHours || '23:00',
    currencySymbol: restaurant?.currencySymbol || '₹',
  });

  // Step 2: AI Menu Scanning
  const [uploadedPages, setUploadedPages] = useState<Array<{ name: string; mimeType: string; data: string }>>([]);
  const [scanning, setScanning] = useState(false);
  const [scannedItems, setScannedItems] = useState<ScannedMenuItem[]>([]);
  const [scanMessage, setScanMessage] = useState<string | null>(null);

  // Step 3: Policies & Tables
  const [policies, setPolicies] = useState({
    gstRate: String(restaurant?.gstRate ?? 5),
    gstNumber: restaurant?.gstNumber || '',
    serviceChargeRate: String(restaurant?.serviceChargeRate ?? 0),
    cancellationPolicy: restaurant?.cancellationPolicy || '',
    refundPolicy: restaurant?.refundPolicy || '',
    reservationPolicy: restaurant?.reservationPolicy || '',
    billingNotes: restaurant?.billingNotes || 'Thank you for dining with us.',
    initialTableCount: '6',
    paymentMethods: (restaurant?.paymentMethods || ['cash', 'upi', 'card']) as PaymentMethod[],
  });

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    setError(null);
    files.forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setUploadedPages((prev) => [
            ...prev.slice(0, 9),
            { name: file.name, mimeType: file.type, data: reader.result as string },
          ]);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const handleScanMenu = async () => {
    if (uploadedPages.length === 0) {
      setError('Upload at least one menu image before scanning.');
      return;
    }
    setScanning(true);
    setError(null);
    setScanMessage(null);
    try {
      const resp = await fetch('/api/scan-menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: uploadedPages }),
      });
      const json = (await resp.json()) as {
        items?: Array<{
          name: string;
          description?: string;
          category?: string;
          price?: number;
          dietary?: DietaryType;
          variants?: Array<{ name: string; price: number }>;
          addOns?: Array<{ name: string; price: number }>;
          notes?: string;
          needsReview?: boolean;
          reviewReason?: string;
        }>;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(json.error || 'Menu scan failed.');
      }
      const mapped: ScannedMenuItem[] = (json.items || []).map((item) => ({
        tempId: generateId('scan'),
        name: item.name || '',
        description: item.description || '',
        category: item.category || 'Main Course',
        price: Number(item.price || 0),
        dietary: item.dietary || 'unknown',
        variants: item.variants || [],
        addOns: item.addOns || [],
        notes: item.notes || '',
        needsReview: Boolean(item.needsReview || !item.price || !item.name),
        reviewReason: item.reviewReason || (!item.price ? 'Price needs confirmation' : ''),
        included: true,
      }));
      setScannedItems(mapped);
      setScanMessage(`Extracted ${mapped.length} dishes. Review uncertain items before confirming.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan menu images.');
    } finally {
      setScanning(false);
    }
  };

  const addManualDish = () => {
    setScannedItems((prev) => [
      ...prev,
      {
        tempId: generateId('scan'),
        name: '',
        description: '',
        category: 'Starters',
        price: 0,
        dietary: 'veg',
        variants: [],
        addOns: [],
        needsReview: false,
        included: true,
      },
    ]);
  };

  const togglePaymentMethod = (method: PaymentMethod) => {
    setPolicies((prev) => {
      const exists = prev.paymentMethods.includes(method);
      const next = exists
        ? prev.paymentMethods.filter((m) => m !== method)
        : [...prev.paymentMethods, method];
      return { ...prev, paymentMethods: next.length > 0 ? next : ['cash'] };
    });
  };

  const handleFinishSetup = async () => {
    if (!restaurant?.id) return;
    if (!info.name.trim()) {
      setError('Restaurant name is required.');
      setStep(1);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const restRef = doc(db, 'restaurants', restaurant.id);
      await updateDoc(restRef, {
        name: info.name.trim(),
        logoUrl: info.logoUrl.trim(),
        address: info.address.trim(),
        phone: info.phone.trim(),
        email: info.email.trim(),
        ownerName: info.ownerName.trim(),
        restaurantType: info.restaurantType,
        openingHours: info.openingHours,
        closingHours: info.closingHours,
        currencySymbol: info.currencySymbol || '₹',
        gstRate: Number(policies.gstRate) || 0,
        gstNumber: policies.gstNumber.trim(),
        serviceChargeRate: Number(policies.serviceChargeRate) || 0,
        cancellationPolicy: policies.cancellationPolicy.trim(),
        refundPolicy: policies.refundPolicy.trim(),
        reservationPolicy: policies.reservationPolicy.trim(),
        billingNotes: policies.billingNotes.trim(),
        paymentMethods: policies.paymentMethods,
        onboardingCompleted: true,
        updatedAt: serverTimestamp(),
      });

      // Save confirmed menu items & categories
      const confirmed = scannedItems.filter((i) => i.included && i.name.trim());
      if (confirmed.length > 0) {
        const categories = Array.from(new Set(confirmed.map((c) => c.category.trim() || 'General')));
        const batch = writeBatch(db);
        const catIdMap = new Map<string, string>();
        categories.forEach((catName, idx) => {
          const catId = generateId('cat');
          catIdMap.set(catName, catId);
          batch.set(doc(db, 'restaurants', restaurant.id, 'menuCategories', catId), {
            id: catId,
            restaurantId: restaurant.id,
            name: catName,
            sortOrder: idx,
            createdAt: serverTimestamp(),
          });
        });
        confirmed.forEach((item) => {
          const itemId = generateId('item');
          const catName = item.category.trim() || 'General';
          batch.set(doc(db, 'restaurants', restaurant.id, 'menuItems', itemId), {
            id: itemId,
            restaurantId: restaurant.id,
            categoryId: catIdMap.get(catName) || '',
            categoryName: catName,
            name: item.name.trim(),
            description: item.description.trim(),
            price: Number(item.price) || 0,
            dietary: item.dietary,
            variants: item.variants || [],
            addOns: item.addOns || [],
            isAvailable: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }

      // Create initial dining tables with unique QR codes
      const tableCount = Math.min(Math.max(parseInt(policies.initialTableCount, 10) || 0, 0), 50);
      for (let i = 1; i <= tableCount; i++) {
        const num = String(i).padStart(2, '0');
        const tableId = `table_${num}`;
        await setDoc(doc(db, 'restaurants', restaurant.id, 'tables', tableId), {
          id: tableId,
          restaurantId: restaurant.id,
          tableNumber: num,
          label: `Table ${num}`,
          capacity: i % 3 === 0 ? 6 : 4,
          section: 'Main Hall',
          qrCodeValue: `${window.location.origin}/waiter/${tableId}`,
          status: 'empty',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await writeAuditLog('onboarding.completed', 'restaurant', `Completed setup for ${info.name.trim()}`, restaurant.id);
      await refreshRestaurant();
      navigate('/');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f1ea] dark:bg-[#050505] py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#d93822] dark:text-[#ff7864]">Restaurant Setup Wizard</p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#241710] dark:text-white mt-1">
              Configure {info.name || 'your restaurant'}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6b5344] dark:text-stone-400">
            {STEPS.map((s, idx) => (
              <div key={s.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={`font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    step === s.id
                      ? 'text-[#d93822] dark:text-[#ff7864]'
                      : step > s.id
                      ? 'text-[#241710] dark:text-stone-200'
                      : 'text-[#8b7362] dark:text-stone-600'
                  }`}
                >
                  {s.id}. {s.title}
                </button>
                {idx < STEPS.length - 1 && <span aria-hidden="true">/</span>}
              </div>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Card className="p-6 sm:p-8">
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#241710] dark:text-stone-100">Restaurant Information</h2>
                <p className="text-sm text-[#6b5344] dark:text-stone-400 mt-0.5">
                  Printed on invoices, QR headers, and WhatsApp receipts.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-5">
                <Field label="Restaurant Name" hint="Letters only, max 30 characters">
                  <Input
                    value={info.name}
                    onChange={(e) => setInfo({ ...info, name: sanitizeName(e.target.value) })}
                    maxLength={30}
                    placeholder="Spice Courtyard"
                  />
                </Field>
                <Field label="Owner Name" hint="Letters only, max 30 characters">
                  <Input
                    value={info.ownerName}
                    onChange={(e) => setInfo({ ...info, ownerName: sanitizeName(e.target.value) })}
                    maxLength={30}
                    placeholder="Full name"
                  />
                </Field>
                <Field label="Contact Number" hint="10 digits integer only">
                  <Input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={info.phone}
                    onChange={(e) => setInfo({ ...info, phone: sanitizePhone(e.target.value) })}
                    placeholder="9876543210"
                  />
                </Field>
                <Field label="Restaurant Email">
                  <Input
                    type="email"
                    value={info.email}
                    onChange={(e) => setInfo({ ...info, email: e.target.value })}
                    placeholder="contact@restaurant.com"
                  />
                </Field>
                <Field label="Restaurant Type">
                  <Select
                    value={info.restaurantType}
                    onChange={(e) => setInfo({ ...info, restaurantType: e.target.value })}
                  >
                    <option value="Casual Dining">Casual Dining</option>
                    <option value="Fine Dining">Fine Dining</option>
                    <option value="Cafe & Bakery">Cafe & Bakery</option>
                    <option value="Quick Service (QSR)">Quick Service (QSR)</option>
                    <option value="Family Restaurant">Family Restaurant</option>
                    <option value="Bar & Kitchen">Bar & Kitchen</option>
                  </Select>
                </Field>
                <Field label="Currency Symbol">
                  <Select
                    value={info.currencySymbol}
                    onChange={(e) => setInfo({ ...info, currencySymbol: e.target.value })}
                  >
                    <option value="₹">INR (₹)</option>
                    <option value="$">USD ($)</option>
                    <option value="€">EUR (€)</option>
                    <option value="£">GBP (£)</option>
                    <option value="AED ">AED</option>
                  </Select>
                </Field>
                <Field label="Opening Time">
                  <Input
                    type="time"
                    value={info.openingHours}
                    onChange={(e) => setInfo({ ...info, openingHours: e.target.value })}
                  />
                </Field>
                <Field label="Closing Time">
                  <Input
                    type="time"
                    value={info.closingHours}
                    onChange={(e) => setInfo({ ...info, closingHours: e.target.value })}
                  />
                </Field>
              </div>
              <Field label="Full Address">
                <Textarea
                  rows={2}
                  value={info.address}
                  onChange={(e) => setInfo({ ...info, address: e.target.value })}
                  placeholder="Street, locality, city, postal code"
                />
              </Field>
              <Field label="Logo Image URL (Optional)" hint="Direct HTTPS link to your restaurant logo for invoices.">
                <Input
                  value={info.logoUrl}
                  onChange={(e) => setInfo({ ...info, logoUrl: e.target.value })}
                  placeholder="https://..."
                />
              </Field>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-[#241710] dark:text-stone-100">AI Menu Scanning</h2>
                  <p className="text-sm text-[#6b5344] dark:text-stone-400 mt-0.5">
                    Upload multiple menu pages. Gemini extracts dishes and marks uncertain entries for your review — nothing is published automatically.
                  </p>
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={addManualDish}>
                  <Plus className="w-3.5 h-3.5" />
                  Add Dish Manually
                </Button>
              </div>

              <div className="border border-dashed border-[#b59d82]/70 dark:border-white/[0.15] rounded-2xl p-6 text-center space-y-4 bg-[#e5d5c1]/25 dark:bg-white/[0.02]">
                <Upload className="w-6 h-6 mx-auto text-[#7c6252] dark:text-stone-400" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#241710] dark:text-stone-200">
                    Upload menu page photos (up to 10 pages)
                  </p>
                  <p className="text-xs text-[#6b5344] dark:text-stone-400">JPG, PNG, or WebP</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <label className="glass-control inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-2xl cursor-pointer hover:bg-[#e5d5c1]/80 dark:hover:bg-white/[0.1] transition-colors">
                    Select Menu Images
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleFileSelect}
                      className="sr-only"
                    />
                  </label>
                  <Button
                    type="button"
                    onClick={handleScanMenu}
                    disabled={scanning || uploadedPages.length === 0}
                  >
                    <Sparkles className="w-4 h-4" />
                    {scanning ? 'Scanning Pages...' : `Scan ${uploadedPages.length || ''} Page${uploadedPages.length === 1 ? '' : 's'}`}
                  </Button>
                </div>
              </div>

              {uploadedPages.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {uploadedPages.map((p, idx) => (
                    <div key={`${p.name}-${idx}`} className="relative rounded-2xl overflow-hidden border border-[#cbb79e]/45 dark:border-white/[0.1]">
                      <img src={p.data} alt={p.name} className="w-full h-28 object-cover" />
                      <button
                        type="button"
                        onClick={() => setUploadedPages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1.5 right-1.5 p-1.5 rounded-xl bg-black/75 text-white hover:bg-[#e8452e] cursor-pointer transition-colors"
                        aria-label="Remove page"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <div className="px-2.5 py-1.5 text-xs truncate text-[#5e4637] dark:text-stone-300">{p.name}</div>
                    </div>
                  ))}
                </div>
              )}

              {scanMessage && (
                <p className="text-sm font-semibold text-[#d93822] dark:text-[#ff7864]">{scanMessage}</p>
              )}

              {scannedItems.length > 0 && (
                <div className="overflow-x-auto border border-[#cbb79e]/40 dark:border-white/[0.09] rounded-2xl">
                  <table className="w-full text-sm">
                    <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                      <tr>
                        <th className="px-3 py-2.5">Keep</th>
                        <th className="px-3 py-2.5">Dish Name</th>
                        <th className="px-3 py-2.5">Category</th>
                        <th className="px-3 py-2.5 text-right">Price</th>
                        <th className="px-3 py-2.5">Dietary</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                      {scannedItems.map((item) => (
                        <tr key={item.tempId} className={item.needsReview ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''}>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={item.included}
                              onChange={(e) =>
                                setScannedItems((prev) =>
                                  prev.map((x) => (x.tempId === item.tempId ? { ...x, included: e.target.checked } : x))
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2 min-w-[180px]">
                            <Input
                              value={item.name}
                              onChange={(e) =>
                                setScannedItems((prev) =>
                                  prev.map((x) => (x.tempId === item.tempId ? { ...x, name: e.target.value, needsReview: false } : x))
                                )
                              }
                              placeholder="Dish name"
                            />
                            {item.reviewReason && (
                              <span className="text-xs text-amber-700 dark:text-amber-400 block mt-0.5">{item.reviewReason}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 min-w-[130px]">
                            <Input
                              value={item.category}
                              onChange={(e) =>
                                setScannedItems((prev) =>
                                  prev.map((x) => (x.tempId === item.tempId ? { ...x, category: e.target.value } : x))
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2 w-28">
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              className="text-right tabular-nums"
                              value={item.price}
                              onChange={(e) =>
                                setScannedItems((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId
                                      ? { ...x, price: Number(e.target.value), needsReview: false }
                                      : x
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2 w-32">
                            <Select
                              value={item.dietary}
                              onChange={(e) =>
                                setScannedItems((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId ? { ...x, dietary: e.target.value as DietaryType } : x
                                  )
                                )
                              }
                            >
                              <option value="veg">Veg</option>
                              <option value="non_veg">Non-Veg</option>
                              <option value="egg">Egg</option>
                              <option value="vegan">Vegan</option>
                              <option value="unknown">Unknown</option>
                            </Select>
                          </td>
                          <td className="px-3 py-2">
                            <StatusText
                              label={item.needsReview ? 'Review' : 'Ready'}
                              tone={item.needsReview ? 'amber' : 'emerald'}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => setScannedItems((prev) => prev.filter((x) => x.tempId !== item.tempId))}
                              className="p-1.5 text-[#7c6252] dark:text-stone-400 hover:text-[#e8452e] cursor-pointer transition-colors"
                              aria-label="Delete dish"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#241710] dark:text-stone-100">Policies, Tax & Initial Tables</h2>
                <p className="text-sm text-[#6b5344] dark:text-stone-400 mt-0.5">
                  All settings remain editable later from Restaurant Settings.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Field label="GST / Tax Rate (%)">
                  <Input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    className="tabular-nums"
                    value={policies.gstRate}
                    onChange={(e) => setPolicies({ ...policies, gstRate: e.target.value })}
                  />
                </Field>
                <Field label="Service Charge (%)">
                  <Input
                    type="number"
                    min="0"
                    max="30"
                    step="0.5"
                    className="tabular-nums"
                    value={policies.serviceChargeRate}
                    onChange={(e) => setPolicies({ ...policies, serviceChargeRate: e.target.value })}
                  />
                </Field>
                <Field label="GST / Tax ID Number">
                  <Input
                    value={policies.gstNumber}
                    onChange={(e) => setPolicies({ ...policies, gstNumber: e.target.value })}
                    placeholder="Optional"
                  />
                </Field>
                <Field label="Initial Tables to Generate">
                  <Input
                    type="number"
                    min="0"
                    max="50"
                    className="tabular-nums"
                    value={policies.initialTableCount}
                    onChange={(e) => setPolicies({ ...policies, initialTableCount: e.target.value })}
                  />
                </Field>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-300">Accepted Payment Methods</span>
                <div className="flex flex-wrap gap-3">
                  {(['cash', 'upi', 'card', 'other'] as PaymentMethod[]).map((m) => (
                    <label key={m} className="inline-flex items-center gap-2 text-sm text-[#4d382c] dark:text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={policies.paymentMethods.includes(m)}
                        onChange={() => togglePaymentMethod(m)}
                      />
                      <span className="uppercase">{m}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Cancellation Policy">
                  <Textarea
                    rows={2}
                    value={policies.cancellationPolicy}
                    onChange={(e) => setPolicies({ ...policies, cancellationPolicy: e.target.value })}
                    placeholder="e.g., Orders cannot be cancelled once preparation starts."
                  />
                </Field>
                <Field label="Refund Policy">
                  <Textarea
                    rows={2}
                    value={policies.refundPolicy}
                    onChange={(e) => setPolicies({ ...policies, refundPolicy: e.target.value })}
                    placeholder="e.g., Manager approval required for refunds."
                  />
                </Field>
                <Field label="Reservation Policy">
                  <Textarea
                    rows={2}
                    value={policies.reservationPolicy}
                    onChange={(e) => setPolicies({ ...policies, reservationPolicy: e.target.value })}
                    placeholder="e.g., Tables held for 15 minutes past reserved time."
                  />
                </Field>
                <Field label="Invoice Footer Note">
                  <Textarea
                    rows={2}
                    value={policies.billingNotes}
                    onChange={(e) => setPolicies({ ...policies, billingNotes: e.target.value })}
                  />
                </Field>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#241710] dark:text-stone-100">Ready to launch</h2>
                <p className="text-sm text-[#6b5344] dark:text-stone-400 mt-0.5">
                  Review your workspace summary before opening the live restaurant dashboard.
                </p>
              </div>
              <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 py-4 border-y border-[#cbb79e]/45 dark:border-white/[0.09]">
                <div>
                  <dt className="text-xs text-[#6b5344] dark:text-stone-400">Restaurant</dt>
                  <dd className="text-sm font-bold text-[#241710] dark:text-stone-100 mt-1">{info.name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6b5344] dark:text-stone-400">Confirmed Dishes</dt>
                  <dd className="text-sm font-bold tabular-nums text-[#241710] dark:text-stone-100 mt-1">
                    {scannedItems.filter((i) => i.included && i.name.trim()).length}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6b5344] dark:text-stone-400">GST / Service Charge</dt>
                  <dd className="text-sm font-bold tabular-nums text-[#241710] dark:text-stone-100 mt-1">
                    {policies.gstRate}% / {policies.serviceChargeRate}%
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6b5344] dark:text-stone-400">Tables to Create</dt>
                  <dd className="text-sm font-bold tabular-nums text-[#241710] dark:text-stone-100 mt-1">
                    {policies.initialTableCount} QR Tables
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-[#6b5344] dark:text-stone-400">
                No fake sales, orders, or demo analytics are created. Every metric on your dashboard will reflect real activity recorded by your team.
              </p>
            </div>
          )}

          {/* Wizard Footer */}
          <div className="mt-8 pt-6 border-t border-[#cbb79e]/45 dark:border-white/[0.09] flex items-center justify-between">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1 || saving}
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>

            {step < 4 ? (
              <Button type="button" onClick={() => setStep((s) => Math.min(4, s + 1))}>
                Continue
                <ArrowRight className="w-4 h-4" />
              </Button>
            ) : (
              <Button type="button" onClick={handleFinishSetup} disabled={saving}>
                <Check className="w-4 h-4" />
                {saving ? 'Launching...' : 'Launch Dashboard'}
              </Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
