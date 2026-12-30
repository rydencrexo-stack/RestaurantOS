import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CheckCircle2,
  CloudUpload,
  Minus,
  Plus,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import {
  enqueueOfflineOrder,
  getQueuedOfflineOrders,
  removeQueuedOfflineOrder,
  type OfflineOrderQueueEntry,
} from '@/src/lib/offlineQueue';
import {
  buildMenuCategories,
  formatCurrency,
  formatDateTime,
  generateId,
  isValidName,
  isValidPhone,
  matchesDietaryFilter,
  normalizeCategoryKey,
  sanitizeName,
  sanitizePhone,
} from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, PageHeader, StatusText, Textarea } from '@/src/components/ui/Primitives';
import type { DiningTable, MenuItem, Order, OrderItem, TableSession } from '@/src/types';

function cartItemKey(menuItemId: string, portion: 'half' | 'full' | 'regular') {
  return `${menuItemId}__${portion}`;
}

export function WaiterOrderPage() {
  const { tableId } = useParams();
  const navigate = useNavigate();
  const { restaurant, user, profile, isOnline, refreshOfflineCount, writeAuditLog } = useAuth();
  const sym = restaurant?.currencySymbol || '₹';

  const [tables, setTables] = useState<DiningTable[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [activeSession, setActiveSession] = useState<TableSession | null>(null);
  const [sessionOrders, setSessionOrders] = useState<Order[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineOrderQueueEntry[]>([]);

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [dietaryFilter, setDietaryFilter] = useState<'all' | 'veg' | 'non_veg'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [portionChoices, setPortionChoices] = useState<Record<string, 'half' | 'full'>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const prevQtyRef = useRef(0);
  const [qtyDirection, setQtyDirection] = useState<'up' | 'down'>('up');
  const [cartPopKey, setCartPopKey] = useState(0);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [orderNotes, setOrderNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warn' | 'error'; message: string } | null>(null);

  const selectedTable = tables.find((t) => t.id === tableId) || null;

  useEffect(() => {
    getQueuedOfflineOrders().then(setOfflineQueue).catch(() => {});
  }, []);

  // Load tables & menu
  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const unsubTables = onSnapshot(
      query(collection(db, 'restaurants', rid, 'tables'), limit(100)),
      (snap) => {
        setTables(
          snap.docs
            .map((d) => d.data() as DiningTable)
            .sort((a, b) => a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/tables`)
    );
    const unsubMenu = onSnapshot(
      query(collection(db, 'restaurants', rid, 'menuItems'), limit(300)),
      (snap) => setMenuItems(snap.docs.map((d) => d.data() as MenuItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/menuItems`)
    );
    return () => {
      unsubTables();
      unsubMenu();
    };
  }, [restaurant?.id]);

  // Detect active session automatically
  useEffect(() => {
    setActiveSession(null);
    setSessionOrders([]);
    setFeedback(null);
    if (!restaurant?.id || !tableId) return;
    const rid = restaurant.id;
    const sessionQ = query(
      collection(db, 'restaurants', rid, 'tableSessions'),
      where('tableId', '==', tableId),
      limit(20)
    );
    const unsub = onSnapshot(
      sessionQ,
      (snap) => {
        const openDoc = snap.docs
          .map((d) => d.data() as TableSession)
          .find((s) => s.status === 'active' || s.status === 'ordering_closed');
        setActiveSession(openDoc || null);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/tableSessions`)
    );
    return unsub;
  }, [restaurant?.id, tableId]);

  // Load orders linked to active session
  useEffect(() => {
    if (!restaurant?.id || !activeSession?.id) {
      setSessionOrders([]);
      return;
    }
    const rid = restaurant.id;
    const ordersQ = query(
      collection(db, 'restaurants', rid, 'orders'),
      where('sessionId', '==', activeSession.id),
      limit(50)
    );
    const unsub = onSnapshot(
      ordersQ,
      (snap) => setSessionOrders(snap.docs.map((d) => d.data() as Order)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/orders`)
    );
    return unsub;
  }, [restaurant?.id, activeSession?.id]);

  const categories = useMemo(
    () => buildMenuCategories(menuItems.map((m) => m.categoryName)),
    [menuItems]
  );

  // Instant letter-by-letter live search + Veg/Non-Veg + Category filters
  const visibleMenu = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    const targetCatKey = selectedCategory === 'All' ? '' : normalizeCategoryKey(selectedCategory);
    return menuItems.filter((item) => {
      if (!item.isAvailable) return false;
      if (!matchesDietaryFilter(item.dietary, dietaryFilter)) return false;
      const matchesCat =
        selectedCategory === 'All' || normalizeCategoryKey(item.categoryName) === targetCatKey;
      const matchesSearch =
        !needle ||
        item.name.toLowerCase().includes(needle) ||
        (item.categoryName || '').toLowerCase().includes(needle) ||
        (item.description || '').toLowerCase().includes(needle);
      return matchesCat && matchesSearch;
    });
  }, [menuItems, selectedCategory, dietaryFilter, searchTerm]);

  const getPortionPrice = (item: MenuItem, portion: 'half' | 'full' | 'regular') => {
    if (item.hasHalfFull) {
      if (portion === 'half') return Number(item.halfPrice ?? item.price);
      return Number(item.fullPrice ?? item.price);
    }
    return Number(item.price);
  };

  const addToCart = (item: MenuItem) => {
    const portion: 'half' | 'full' | 'regular' = item.hasHalfFull
      ? portionChoices[item.id] || 'full'
      : 'regular';
    const unitPrice = getPortionPrice(item, portion);
    const displayName = item.hasHalfFull
      ? `${item.name} (${portion === 'half' ? 'Half' : 'Full'})`
      : item.name;
    const key = cartItemKey(item.id, portion);

    setCart((prev) => {
      const idx = prev.findIndex((c) => cartItemKey(c.menuItemId, c.portion || 'regular') === key);
      if (idx >= 0) {
        return prev.map((c, i) =>
          i === idx
            ? { ...c, quantity: c.quantity + 1, lineTotal: (c.quantity + 1) * c.unitPrice }
            : c
        );
      }
      return [
        ...prev,
        {
          menuItemId: item.id,
          name: displayName,
          portion,
          unitPrice,
          quantity: 1,
          lineTotal: unitPrice,
          kitchenStatus: 'new',
          specialInstructions: '',
        },
      ];
    });
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (cartItemKey(c.menuItemId, c.portion || 'regular') !== key) return c;
          const next = c.quantity + delta;
          return next <= 0 ? null : { ...c, quantity: next, lineTotal: next * c.unitPrice };
        })
        .filter(Boolean) as OrderItem[]
    );
  };

  const updateCartInstruction = (key: string, val: string) => {
    setCart((prev) =>
      prev.map((c) =>
        cartItemKey(c.menuItemId, c.portion || 'regular') === key
          ? { ...c, specialInstructions: val }
          : c
      )
    );
  };

  const totalQty = cart.reduce((sum, i) => sum + i.quantity, 0);
  const cartSubtotal = cart.reduce((sum, i) => sum + i.lineTotal, 0);

  useEffect(() => {
    if (totalQty !== prevQtyRef.current) {
      setQtyDirection(totalQty > prevQtyRef.current ? 'up' : 'down');
      if (totalQty > 0) setCartPopKey((k) => k + 1);
      prevQtyRef.current = totalQty;
    }
  }, [totalQty]);

  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  const handleSubmitOrder = async () => {
    if (!restaurant?.id || !user || !selectedTable) return;
    if (cart.length === 0) {
      setFeedback({ type: 'error', message: 'Add at least one dish to your cart.' });
      return;
    }
    if (activeSession?.status === 'ordering_closed') {
      setFeedback({ type: 'error', message: 'Ordering is closed for this table session.' });
      return;
    }

    const effName = activeSession ? activeSession.customerName : customerName.trim();
    const effPhone = activeSession ? activeSession.customerPhone : customerPhone.trim();

    if (!activeSession) {
      if (!isValidName(effName)) {
        setFeedback({ type: 'error', message: 'Customer name must contain letters only (max 30 characters).' });
        return;
      }
      if (!isValidPhone(effPhone)) {
        setFeedback({ type: 'error', message: 'Mobile number must be exactly 10 digits.' });
        return;
      }
    }

    const syncId = generateId('sync');

    if (!isOnline) {
      const entry: OfflineOrderQueueEntry = {
        clientSyncId: syncId,
        restaurantId: restaurant.id,
        tableId: selectedTable.id,
        tableNumber: selectedTable.tableNumber,
        sessionId: activeSession?.id,
        customerName: effName,
        customerPhone: effPhone,
        items: cart,
        notes: orderNotes.trim(),
        subtotal: cartSubtotal,
        createdAtIso: new Date().toISOString(),
        syncStatus: 'pending',
      };
      await enqueueOfflineOrder(entry);
      const updated = await getQueuedOfflineOrders();
      setOfflineQueue(updated);
      await refreshOfflineCount();
      setCart([]);
      setOrderNotes('');
      setCartOpen(false);
      setFeedback({
        type: 'warn',
        message: 'Offline: order saved locally in IndexedDB until connectivity returns.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      let sessionId = activeSession?.id;

      if (!sessionId) {
        const dupSnap = await getDocs(
          query(
            collection(db, 'restaurants', restaurant.id, 'tableSessions'),
            where('tableId', '==', selectedTable.id),
            limit(20)
          )
        );
        const existingOpen = dupSnap.docs.find((d) => {
          const st = (d.data() as TableSession).status;
          return st === 'active' || st === 'ordering_closed';
        });
        if (existingOpen) {
          sessionId = existingOpen.id;
        } else {
          sessionId = generateId('sess');
          await setDoc(doc(db, 'restaurants', restaurant.id, 'tableSessions', sessionId), {
            id: sessionId,
            restaurantId: restaurant.id,
            tableId: selectedTable.id,
            tableNumber: selectedTable.tableNumber,
            customerName: effName,
            customerPhone: effPhone,
            status: 'active',
            openedBy: user.uid,
            orderCount: 0,
            runningSubtotal: 0,
            openedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', selectedTable.id), {
            status: 'occupied',
            activeSessionId: sessionId,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const orderId = generateId('ord');
      const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
      await setDoc(doc(db, 'restaurants', restaurant.id, 'orders', orderId), {
        id: orderId,
        orderNumber,
        restaurantId: restaurant.id,
        sessionId,
        tableId: selectedTable.id,
        tableNumber: selectedTable.tableNumber,
        customerName: effName,
        customerPhone: effPhone,
        status: 'new',
        items: cart,
        subtotal: cartSubtotal,
        notes: orderNotes.trim(),
        createdBy: user.uid,
        createdByName: profile?.displayName || user.displayName || 'Waiter',
        clientSyncId: syncId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'restaurants', restaurant.id, 'tableSessions', sessionId), {
        orderCount: increment(1),
        runningSubtotal: increment(cartSubtotal),
        updatedAt: serverTimestamp(),
      });

      await writeAuditLog(
        'order.submitted',
        'order',
        `Order ${orderNumber} submitted for Table ${selectedTable.tableNumber} (${formatCurrency(cartSubtotal, sym)})`,
        orderId
      );

      setCart([]);
      setOrderNotes('');
      setCustomerName('');
      setCustomerPhone('');
      setCartOpen(false);
      setFeedback({ type: 'success', message: `Order ${orderNumber} sent to kitchen!` });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/orders`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseOrdering = async () => {
    if (!restaurant?.id || !activeSession?.id) return;
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'tableSessions', activeSession.id), {
        status: 'ordering_closed',
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        'session.ordering_closed',
        'table_session',
        `Closed ordering for Table ${activeSession.tableNumber}.`,
        activeSession.id
      );
      setFeedback({ type: 'success', message: 'Ordering closed for this table. Ready for counter billing.' });
      setCartOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/tableSessions/${activeSession.id}`);
    }
  };

  const syncPendingOfflineOrders = async () => {
    if (!isOnline || !restaurant?.id || !user || offlineQueue.length === 0) return;
    for (const entry of offlineQueue) {
      try {
        let sessionId = entry.sessionId;
        if (!sessionId) {
          sessionId = generateId('sess');
          await setDoc(doc(db, 'restaurants', restaurant.id, 'tableSessions', sessionId), {
            id: sessionId,
            restaurantId: restaurant.id,
            tableId: entry.tableId,
            tableNumber: entry.tableNumber,
            customerName: entry.customerName,
            customerPhone: entry.customerPhone,
            status: 'active',
            openedBy: user.uid,
            orderCount: 0,
            runningSubtotal: 0,
            openedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', entry.tableId), {
            status: 'occupied',
            activeSessionId: sessionId,
            updatedAt: serverTimestamp(),
          });
        }
        const orderId = generateId('ord');
        await setDoc(doc(db, 'restaurants', restaurant.id, 'orders', orderId), {
          id: orderId,
          orderNumber: `ORD-${Date.now().toString().slice(-6)}`,
          restaurantId: restaurant.id,
          sessionId,
          tableId: entry.tableId,
          tableNumber: entry.tableNumber,
          customerName: entry.customerName,
          customerPhone: entry.customerPhone,
          status: 'new',
          items: entry.items,
          subtotal: entry.subtotal,
          notes: entry.notes,
          createdBy: user.uid,
          createdByName: profile?.displayName || 'Waiter',
          clientSyncId: entry.clientSyncId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'restaurants', restaurant.id, 'tableSessions', sessionId), {
          orderCount: increment(1),
          runningSubtotal: increment(entry.subtotal),
          updatedAt: serverTimestamp(),
        });
        await removeQueuedOfflineOrder(entry.clientSyncId);
      } catch (err) {
        console.error('Offline sync failed:', err);
      }
    }
    setOfflineQueue(await getQueuedOfflineOrders());
    await refreshOfflineCount();
  };

  // Table Selector View
  if (!tableId) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Order Store"
          subtitle="Pick a table to browse the menu like an e-commerce store and send items via Cart."
          actions={
            offlineQueue.length > 0 && isOnline ? (
              <Button size="sm" onClick={syncPendingOfflineOrders}>
                <CloudUpload className="w-4 h-4" />
                Sync {offlineQueue.length} Offline
              </Button>
            ) : undefined
          }
        />

        {tables.length === 0 ? (
          <EmptyState
            title="No tables configured"
            description="Create tables in Tables & QR first."
            action={<Button onClick={() => navigate('/tables')}>Go to Tables</Button>}
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {tables.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => navigate(`/waiter/${t.id}`)}
                className="glass-card glass-card-hover p-6 text-left cursor-pointer space-y-2 animate-fade-up active:scale-[0.97]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl font-bold tabular-nums text-[#241710] dark:text-white">
                    T-{t.tableNumber}
                  </span>
                  <StatusText
                    label={t.status}
                    tone={t.status === 'occupied' ? 'amber' : t.status === 'empty' ? 'emerald' : 'slate'}
                  />
                </div>
                <p className="text-xs text-[#6b5344] dark:text-stone-400">
                  {t.capacity} seats · {t.section || 'Main Hall'}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-16">
      {/* Compact Single-Row Floating Store Navbar */}
      <div className="glass-card px-3 py-2.5 flex items-center justify-between gap-2 animate-fade-up sticky top-3 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/waiter')}
            aria-label="Back to tables"
            className="glass-control inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer hover:bg-[#e5d5c1]/80 dark:hover:bg-white/[0.1] active:scale-95 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Tables</span>
          </button>
          <div className="min-w-0 flex items-baseline gap-2">
            <h1 className="text-sm sm:text-base font-bold text-[#241710] dark:text-white tabular-nums truncate">
              Table {selectedTable?.tableNumber || tableId}
            </h1>
            {activeSession && (
              <span className="hidden sm:inline text-xs text-[#6b5344] dark:text-stone-400 truncate">
                {activeSession.customerName}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Expandable Search Icon */}
          {searchOpen ? (
            <div className="relative flex items-center w-44 sm:w-64 animate-pop-in">
              <Search className="w-3.5 h-3.5 absolute left-3 text-[#6b5344] dark:text-stone-400 pointer-events-none" />
              <input
                ref={searchInputRef}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchTerm('');
                    setSearchOpen(false);
                  }
                }}
                placeholder="Search dishes..."
                className="glass-control w-full pl-8 pr-7 py-2 text-xs rounded-xl placeholder:text-[#8b7362] dark:placeholder:text-stone-500 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Close search"
                onClick={() => {
                  setSearchTerm('');
                  setSearchOpen(false);
                }}
                className="absolute right-2 text-[#6b5344] dark:text-stone-400 hover:text-[#e8452e] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search dishes"
              className="glass-control w-10 h-10 rounded-2xl flex items-center justify-center cursor-pointer hover:bg-[#e5d5c1]/80 dark:hover:bg-white/[0.1] active:scale-95 transition-all"
            >
              <Search className="w-4 h-4" />
            </button>
          )}

          {/* Icon-Only Cart Button with Rolling Number Badge on Top */}
          <button
            key={cartPopKey}
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={`Open cart (${totalQty} items)`}
            className={`relative w-10 h-10 rounded-2xl bg-[#e8452e] text-white flex items-center justify-center shadow-[0_8px_20px_-6px_rgba(232,69,46,0.75)] hover:bg-[#d13721] active:scale-95 transition-all cursor-pointer ${
              cartPopKey > 0 ? 'animate-cart-pop' : ''
            }`}
          >
            <ShoppingCart className="w-[18px] h-[18px]" strokeWidth={2.2} />
            <span className="absolute -top-2 -right-2 min-w-[21px] h-[21px] px-1 rounded-full bg-[#241710] dark:bg-white text-white dark:text-[#050505] border-2 border-[#EEE5D4] dark:border-[#050505] text-[11px] font-extrabold font-mono tabular-nums flex items-center justify-center overflow-hidden shadow-md">
              <span
                key={totalQty}
                className={
                  qtyDirection === 'up' ? 'inline-block animate-roll-in-up' : 'inline-block animate-roll-in-down'
                }
              >
                {totalQty}
              </span>
            </span>
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="glass-card p-3 border-amber-500/40 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Offline mode: orders will queue locally in IndexedDB until connected.</span>
        </div>
      )}

      {feedback && (
        <div
          className={`glass-card p-3 text-sm flex items-center justify-between gap-2 animate-pop-in ${
            feedback.type === 'success'
              ? 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40'
              : feedback.type === 'warn'
              ? 'text-amber-700 dark:text-amber-400 border-amber-500/40'
              : 'text-[#d93822] dark:text-[#ff7c69] border-[#e8452e]/40'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{feedback.message}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Dietary (Veg / Non-Veg) & Category Filter Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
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
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-2xl whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer active:scale-95 ${
                active ? activeClass : 'glass-control hover:-translate-y-0.5'
              }`}
            >
              {'dot' in opt && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-white' : opt.dot}`}
                />
              )}
              {opt.label}
            </button>
          );
        })}

        <span className="w-px h-5 bg-[#cbb79e]/50 dark:bg-white/[0.14] mx-1 shrink-0" aria-hidden="true" />

        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-2xl whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer active:scale-95 ${
              selectedCategory === cat
                ? 'bg-[#e8452e] text-white shadow-[0_8px_18px_-6px_rgba(232,69,46,0.7)]'
                : 'glass-control hover:-translate-y-0.5'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* E-Commerce Menu Product Grid */}
      {visibleMenu.length === 0 ? (
        <EmptyState
          title="No matching dishes"
          description="Try a different search letter or add dishes from the Menu section."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {visibleMenu.map((item) => {
            const chosenPortion = item.hasHalfFull ? portionChoices[item.id] || 'full' : 'regular';
            const activePrice = getPortionPrice(item, chosenPortion);
            const activeKey = cartItemKey(item.id, chosenPortion);
            const portionQty = cart.find((c) => cartItemKey(c.menuItemId, c.portion || 'regular') === activeKey)?.quantity || 0;
            const totalItemQty = cart
              .filter((c) => c.menuItemId === item.id)
              .reduce((sum, c) => sum + c.quantity, 0);
            const orderingClosed = activeSession?.status === 'ordering_closed';

            return (
              <Card key={item.id} hover className="p-5 flex flex-col justify-between gap-4 animate-fade-up">
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-bold text-[#241710] dark:text-white leading-snug">
                      {item.name}
                    </h3>
                    <span
                      className={`text-[10px] font-bold uppercase shrink-0 ${
                        item.dietary === 'veg' || item.dietary === 'vegan'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : item.dietary === 'non_veg'
                          ? 'text-[#e8452e]'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {item.dietary.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#6b5344] dark:text-stone-400">{item.categoryName}</p>
                    {item.hasHalfFull && totalItemQty > 0 && (
                      <span className="text-[11px] font-semibold text-[#3f9bc9] dark:text-[#89cff0] tabular-nums">
                        {totalItemQty} in cart
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <p className="text-xs text-[#7c6252] dark:text-stone-400 line-clamp-2">{item.description}</p>
                  )}
                </div>

                {/* Half / Full Portion Toggle */}
                {item.hasHalfFull && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPortionChoices((prev) => ({ ...prev, [item.id]: 'half' }))}
                      className={`py-1.5 px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
                        chosenPortion === 'half'
                          ? 'bg-[#e8452e] text-white'
                          : 'glass-control'
                      }`}
                    >
                      Half · {formatCurrency(Number(item.halfPrice ?? item.price), sym)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPortionChoices((prev) => ({ ...prev, [item.id]: 'full' }))}
                      className={`py-1.5 px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
                        chosenPortion === 'full'
                          ? 'bg-[#e8452e] text-white'
                          : 'glass-control'
                      }`}
                    >
                      Full · {formatCurrency(Number(item.fullPrice ?? item.price), sym)}
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-[#cbb79e]/35 dark:border-white/[0.08]">
                  <span className="text-lg font-bold font-mono tabular-nums text-[#241710] dark:text-white">
                    {formatCurrency(activePrice, sym)}
                  </span>
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateCartQty(activeKey, -1)}
                      disabled={orderingClosed || portionQty === 0}
                      aria-label={`Remove one ${item.name}`}
                      className="w-9 h-9 rounded-xl bg-[#89cff0] text-[#0c2d42] hover:bg-[#6ec2ec] shadow-[0_6px_16px_-6px_rgba(137,207,240,0.85)] flex items-center justify-center transition-all duration-150 cursor-pointer active:scale-90 disabled:opacity-35 disabled:cursor-not-allowed disabled:shadow-none"
                    >
                      <Minus className="w-4 h-4" strokeWidth={2.6} />
                    </button>
                    <span className="w-7 text-center text-sm font-bold font-mono tabular-nums text-[#241710] dark:text-white">
                      {portionQty}
                    </span>
                    <button
                      type="button"
                      onClick={() => addToCart(item)}
                      disabled={orderingClosed}
                      aria-label={`Add one ${item.name}`}
                      className="w-9 h-9 rounded-xl bg-[#89cff0] text-[#0c2d42] hover:bg-[#6ec2ec] shadow-[0_6px_16px_-6px_rgba(137,207,240,0.85)] flex items-center justify-center transition-all duration-150 cursor-pointer active:scale-90 disabled:opacity-35 disabled:cursor-not-allowed disabled:shadow-none"
                    >
                      <Plus className="w-4 h-4" strokeWidth={2.6} />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Slide-Over Curved Glass Cart Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-md"
          onClick={() => setCartOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-dropdown animate-slide-right w-full max-w-md h-full flex flex-col border-l border-[#cbb79e]/40 dark:border-white/[0.12] rounded-l-3xl overflow-hidden"
          >
            {/* Drawer Header */}
            <div className="px-6 py-5 border-b border-[#cbb79e]/40 dark:border-white/[0.1] flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#241710] dark:text-white">
                  Cart · Table {selectedTable?.tableNumber}
                </h2>
                <p className="text-xs text-[#6b5344] dark:text-stone-400">
                  {totalQty} item{totalQty === 1 ? '' : 's'} selected
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-2 rounded-xl glass-control cursor-pointer"
                aria-label="Close cart"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {!activeSession ? (
                <div className="space-y-3 pb-4 border-b border-[#cbb79e]/35 dark:border-white/[0.08]">
                  <p className="text-xs font-semibold text-[#e8452e]">
                    First order — enter customer details once for this table session.
                  </p>
                  <Field label="Customer Name" hint="Letters only, max 30 characters">
                    <Input
                      value={customerName}
                      onChange={(e) => setCustomerName(sanitizeName(e.target.value))}
                      maxLength={30}
                      placeholder="Guest name"
                      required
                    />
                  </Field>
                  <Field label="Mobile Number" hint="10 digits integer only">
                    <Input
                      type="tel"
                      inputMode="numeric"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(sanitizePhone(e.target.value))}
                      maxLength={10}
                      placeholder="9876543210"
                      required
                    />
                  </Field>
                </div>
              ) : (
                <div className="glass-card p-3.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-[#241710] dark:text-white">{activeSession.customerName}</p>
                    <p className="font-mono text-[#6b5344] dark:text-stone-400">{activeSession.customerPhone}</p>
                  </div>
                  <StatusText
                    label={activeSession.status.replace('_', ' ')}
                    tone={activeSession.status === 'active' ? 'emerald' : 'amber'}
                  />
                </div>
              )}

              {cart.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <ShoppingCart className="w-8 h-8 mx-auto opacity-30" />
                  <p className="text-sm text-[#6b5344] dark:text-stone-400">Your cart is empty.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {cart.map((item) => {
                    const key = cartItemKey(item.menuItemId, item.portion || 'regular');
                    return (
                      <div key={key} className="glass-card p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-[#241710] dark:text-white">{item.name}</p>
                            <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400">
                              {formatCurrency(item.unitPrice, sym)} each
                            </p>
                          </div>
                          <span className="text-sm font-mono font-bold tabular-nums">
                            {formatCurrency(item.lineTotal, sym)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateCartQty(key, -1)}
                              className="w-8 h-8 rounded-xl glass-control flex items-center justify-center cursor-pointer active:scale-90"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-6 text-center text-sm font-bold tabular-nums">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(key, 1)}
                              className="w-8 h-8 rounded-xl glass-control flex items-center justify-center cursor-pointer active:scale-90"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateCartQty(key, -item.quantity)}
                            className="p-1.5 text-[#6b5344] hover:text-[#e8452e] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <Input
                          value={item.specialInstructions || ''}
                          onChange={(e) => updateCartInstruction(key, e.target.value)}
                          placeholder="Note (e.g., less spicy, extra crispy)"
                          className="text-xs py-2"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <Field label="Kitchen Notes">
                <Textarea
                  rows={2}
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Optional table note..."
                />
              </Field>

              {sessionOrders.length > 0 && (
                <div className="pt-4 border-t border-[#cbb79e]/35 dark:border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#6b5344] dark:text-stone-400">
                    <span>Earlier Session Orders ({sessionOrders.length})</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(activeSession?.runningSubtotal || 0, sym)}
                    </span>
                  </div>
                  {sessionOrders.map((ord) => (
                    <div key={ord.id} className="glass-card p-3 space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono">{ord.orderNumber} · {formatDateTime(ord.createdAt)}</span>
                        <StatusText label={ord.status} tone={ord.status === 'ready' ? 'emerald' : 'amber'} />
                      </div>
                      <p className="text-[#6b5344] dark:text-stone-400">
                        {(ord.items || []).map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="p-6 border-t border-[#cbb79e]/40 dark:border-white/[0.1] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[#6b5344] dark:text-stone-400">Cart Subtotal</span>
                <span className="text-2xl font-bold font-mono tabular-nums text-[#241710] dark:text-white">
                  {formatCurrency(cartSubtotal, sym)}
                </span>
              </div>
              <Button
                className="w-full"
                size="lg"
                onClick={handleSubmitOrder}
                disabled={submitting || cart.length === 0 || activeSession?.status === 'ordering_closed'}
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Submitting...' : !isOnline ? 'Queue Offline' : 'Submit Order'}
              </Button>
              {activeSession?.status === 'active' && (
                <Button variant="secondary" size="sm" className="w-full" onClick={handleCloseOrdering}>
                  Close Ordering for Table
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
