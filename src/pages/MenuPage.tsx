import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Edit2, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import {
  buildMenuCategories,
  formatCurrency,
  generateId,
  matchesDietaryFilter,
  normalizeCategoryKey,
  STANDARD_MENU_CATEGORIES,
} from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, StatusText, Textarea } from '@/src/components/ui/Primitives';
import type { DietaryType, MenuItem } from '@/src/types';

export function MenuPage() {
  const { restaurant, writeAuditLog } = useAuth();
  const sym = restaurant?.currencySymbol || '₹';

  const [items, setItems] = useState<MenuItem[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [dietaryFilter, setDietaryFilter] = useState<'all' | 'veg' | 'non_veg'>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [form, setForm] = useState({
    name: '',
    categoryName: 'Starters',
    price: '',
    hasHalfFull: false,
    halfPrice: '',
    fullPrice: '',
    dietary: 'veg' as DietaryType,
    description: '',
    imageUrl: '',
    isAvailable: true,
  });

  const [scanOpen, setScanOpen] = useState(false);
  const [scanPages, setScanPages] = useState<Array<{ name: string; mimeType: string; data: string }>>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const unsub = onSnapshot(
      query(collection(db, 'restaurants', rid, 'menuItems'), limit(300)),
      (snap) => setItems(snap.docs.map((d) => d.data() as MenuItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/menuItems`)
    );
    return unsub;
  }, [restaurant?.id]);

  const categories = useMemo(
    () => buildMenuCategories(items.map((i) => i.categoryName)),
    [items]
  );

  // Live letter-by-letter search across name, category, and description + dietary & category filters
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const targetCatKey = categoryFilter === 'All' ? '' : normalizeCategoryKey(categoryFilter);
    return items.filter((i) => {
      if (!matchesDietaryFilter(i.dietary, dietaryFilter)) return false;
      if (categoryFilter !== 'All' && normalizeCategoryKey(i.categoryName) !== targetCatKey) return false;
      if (
        needle &&
        !i.name.toLowerCase().includes(needle) &&
        !(i.categoryName || '').toLowerCase().includes(needle) &&
        !(i.description || '').toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [items, categoryFilter, dietaryFilter, search]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      categoryName: 'Starters',
      price: '',
      hasHalfFull: false,
      halfPrice: '',
      fullPrice: '',
      dietary: 'veg',
      description: '',
      imageUrl: '',
      isAvailable: true,
    });
    setFormOpen(true);
  };

  const openEdit = (item: MenuItem) => {
    setEditing(item);
    setForm({
      name: item.name,
      categoryName: item.categoryName,
      price: String(item.price),
      hasHalfFull: Boolean(item.hasHalfFull),
      halfPrice: item.halfPrice !== undefined ? String(item.halfPrice) : '',
      fullPrice: item.fullPrice !== undefined ? String(item.fullPrice) : String(item.price),
      dietary: item.dietary,
      description: item.description || '',
      imageUrl: item.imageUrl || '',
      isAvailable: item.isAvailable,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !form.name.trim()) return;
    const itemId = editing?.id || generateId('item');
    const basePrice = form.hasHalfFull
      ? Math.max(0, Number(form.fullPrice) || Number(form.price) || 0)
      : Math.max(0, Number(form.price) || 0);
    const halfVal = form.hasHalfFull ? Math.max(0, Number(form.halfPrice) || 0) : null;
    const fullVal = form.hasHalfFull ? basePrice : null;

    try {
      await setDoc(
        doc(db, 'restaurants', restaurant.id, 'menuItems', itemId),
        {
          id: itemId,
          restaurantId: restaurant.id,
          name: form.name.trim(),
          categoryName: form.categoryName.trim() || 'General',
          price: basePrice,
          hasHalfFull: form.hasHalfFull,
          ...(form.hasHalfFull ? { halfPrice: halfVal, fullPrice: fullVal } : { halfPrice: null, fullPrice: null }),
          dietary: form.dietary,
          description: form.description.trim(),
          imageUrl: form.imageUrl.trim(),
          isAvailable: form.isAvailable,
          ...(editing ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await writeAuditLog(
        editing ? 'menu.updated' : 'menu.created',
        'menu_item',
        `${form.name.trim()} (${form.hasHalfFull ? `Half ${formatCurrency(halfVal || 0, sym)} / Full ${formatCurrency(basePrice, sym)}` : formatCurrency(basePrice, sym)})`,
        itemId
      );
      setFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/menuItems/${itemId}`);
    }
  };

  const toggleAvailability = async (item: MenuItem) => {
    if (!restaurant?.id) return;
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'menuItems', item.id), {
        isAvailable: !item.isAvailable,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/menuItems/${item.id}`);
    }
  };

  const handleDelete = async (item: MenuItem) => {
    if (!restaurant?.id) return;
    try {
      await deleteDoc(doc(db, 'restaurants', restaurant.id, 'menuItems', item.id));
      await writeAuditLog('menu.deleted', 'menu_item', `Deleted dish ${item.name}`, item.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `restaurants/${restaurant.id}/menuItems/${item.id}`);
    }
  };

  const handleScanFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setScanPages((prev) => [...prev.slice(0, 9), { name: file.name, mimeType: file.type, data: reader.result as string }]);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const runQuickScan = async () => {
    if (!restaurant?.id || scanPages.length === 0) return;
    setScanning(true);
    setScanError(null);
    try {
      const resp = await fetch('/api/scan-menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: scanPages }),
      });
      const json = (await resp.json()) as {
        items?: Array<{ name: string; category?: string; description?: string; price?: number; dietary?: DietaryType }>;
        error?: string;
      };
      if (!resp.ok) throw new Error(json.error || 'Scan failed');
      for (const dish of json.items || []) {
        if (!dish.name) continue;
        const id = generateId('item');
        await setDoc(doc(db, 'restaurants', restaurant.id, 'menuItems', id), {
          id,
          restaurantId: restaurant.id,
          name: dish.name,
          categoryName: dish.category || 'General',
          description: dish.description || '',
          price: Number(dish.price || 0),
          hasHalfFull: false,
          dietary: dish.dietary || 'unknown',
          isAvailable: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setScanOpen(false);
      setScanPages([]);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to scan menu.');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menu"
        subtitle="Manage dishes, Half/Full portion pricing, availability, and AI menu scanning."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setScanOpen(true)}>
              <Sparkles className="w-3.5 h-3.5" />
              AI Scan Pages
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-3.5 h-3.5" />
              Add Dish
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6b5344] dark:text-stone-400 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search menu live..."
            className="pl-10"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6b5344] dark:text-stone-400 hover:text-[#e8452e] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="w-48">
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </Select>
        </div>
        <div className="flex items-center gap-2">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'veg', label: 'Veg', dot: 'bg-emerald-500' },
              { key: 'non_veg', label: 'Non-Veg', dot: 'bg-[#e8452e]' },
            ] as const
          ).map((opt) => {
            const active = dietaryFilter === opt.key;
            const activeClass =
              opt.key === 'veg'
                ? 'bg-emerald-600 text-white shadow-[0_8px_18px_-6px_rgba(16,185,129,0.65)]'
                : 'bg-[#e8452e] text-white shadow-[0_8px_18px_-6px_rgba(232,69,46,0.7)]';
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDietaryFilter(opt.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-2xl whitespace-nowrap transition-all duration-200 cursor-pointer active:scale-95 ${
                  active ? activeClass : 'glass-control hover:-translate-y-0.5'
                }`}
              >
                {'dot' in opt && (
                  <span className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-white' : opt.dot}`} />
                )}
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No dishes found"
          description="Add dishes manually or scan printed menu pages with AI."
          action={<Button onClick={openCreate}>Add First Dish</Button>}
        />
      ) : (
        <Card className="overflow-hidden animate-fade-up">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400 border-b border-[#cbb79e]/35 dark:border-white/[0.08]">
                <tr>
                  <th className="px-5 py-3.5">Dish</th>
                  <th className="px-5 py-3.5">Category</th>
                  <th className="px-5 py-3.5">Dietary</th>
                  <th className="px-5 py-3.5 text-right">Price / Portions</th>
                  <th className="px-5 py-3.5">Availability</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/30 dark:divide-white/[0.06]">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#e5d5c1]/40 dark:hover:bg-white/[0.04] transition-colors">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#241710] dark:text-white">{item.name}</p>
                      {item.description && (
                        <p className="text-xs text-[#6b5344] dark:text-stone-400 truncate max-w-xs">{item.description}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5">{item.categoryName}</td>
                    <td className="px-5 py-3.5 capitalize text-xs text-[#6b5344] dark:text-stone-400">
                      {item.dietary.replace('_', '-')}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-xs font-semibold">
                      {item.hasHalfFull ? (
                        <span>
                          H: {formatCurrency(Number(item.halfPrice || 0), sym)} · F: {formatCurrency(Number(item.fullPrice ?? item.price), sym)}
                        </span>
                      ) : (
                        <span>{formatCurrency(item.price, sym)}</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <button type="button" onClick={() => toggleAvailability(item)} className="cursor-pointer">
                        <StatusText
                          label={item.isAvailable ? 'Available' : 'Unavailable'}
                          tone={item.isAvailable ? 'emerald' : 'rose'}
                        />
                      </button>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openEdit(item)}>
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleDelete(item)}>
                          <Trash2 className="w-3.5 h-3.5 text-[#e8452e]" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={formOpen}
        title={editing ? 'Edit Dish' : 'Add Dish'}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Field label="Dish Name">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Category">
              <Input
                list="mise-category-suggestions"
                value={form.categoryName}
                onChange={(e) => setForm({ ...form, categoryName: e.target.value })}
                placeholder="e.g., Main Course"
                required
              />
              <datalist id="mise-category-suggestions">
                {STANDARD_MENU_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Dietary Type">
              <Select
                value={form.dietary}
                onChange={(e) => setForm({ ...form, dietary: e.target.value as DietaryType })}
              >
                <option value="veg">Veg</option>
                <option value="non_veg">Non-Veg</option>
                <option value="egg">Egg</option>
                <option value="vegan">Vegan</option>
                <option value="unknown">Unknown</option>
              </Select>
            </Field>
          </div>

          <label className="glass-card p-3.5 flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.hasHalfFull}
              onChange={(e) => setForm({ ...form, hasHalfFull: e.target.checked })}
              className="accent-[#e8452e] w-4 h-4"
            />
            <div>
              <p className="text-sm font-semibold text-[#241710] dark:text-white">Offer Half & Full portions</p>
              <p className="text-xs text-[#6b5344] dark:text-stone-400">Waiters can pick Half or Full directly while ordering.</p>
            </div>
          </label>

          {form.hasHalfFull ? (
            <div className="grid grid-cols-2 gap-4">
              <Field label={`Half Price (${sym})`}>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  className="tabular-nums"
                  value={form.halfPrice}
                  onChange={(e) => setForm({ ...form, halfPrice: e.target.value })}
                  required
                />
              </Field>
              <Field label={`Full Price (${sym})`}>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  className="tabular-nums"
                  value={form.fullPrice}
                  onChange={(e) => setForm({ ...form, fullPrice: e.target.value })}
                  required
                />
              </Field>
            </div>
          ) : (
            <Field label={`Price (${sym})`}>
              <Input
                type="number"
                min="0"
                step="0.01"
                className="tabular-nums"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                required
              />
            </Field>
          )}

          <Field label="Description">
            <Textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={form.isAvailable}
              onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })}
              className="accent-[#e8452e] w-4 h-4"
            />
            <span>Available for new orders</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Dish' : 'Create Dish'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={scanOpen} title="AI Scan Menu Pages" onClose={() => setScanOpen(false)}>
        <div className="space-y-4">
          <p className="text-xs text-[#6b5344] dark:text-stone-400">
            Upload printed menu photos to extract dishes via Gemini API and add them to your menu.
          </p>
          <input type="file" accept="image/*" multiple onChange={handleScanFiles} className="text-sm" />
          {scanPages.length > 0 && (
            <p className="text-xs font-semibold">{scanPages.length} page{scanPages.length === 1 ? '' : 's'} selected</p>
          )}
          {scanError && <p className="text-xs text-[#e8452e]">{scanError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setScanOpen(false)}>Cancel</Button>
            <Button onClick={runQuickScan} disabled={scanning || scanPages.length === 0}>
              {scanning ? 'Scanning...' : 'Scan & Import'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
