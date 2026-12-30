import { openDB, type IDBPDatabase } from 'idb';
import type { OrderItem } from '@/src/types';

export interface OfflineOrderQueueEntry {
  clientSyncId: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  sessionId?: string;
  customerName: string;
  customerPhone: string;
  items: OrderItem[];
  notes: string;
  subtotal: number;
  createdAtIso: string;
  syncStatus: 'pending' | 'syncing' | 'failed';
  lastError?: string;
}

const DB_NAME = 'mise_offline_store';
const DB_VERSION = 1;
const STORE_NAME = 'queued_orders';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getOfflineDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'clientSyncId' });
        }
      },
    });
  }
  return dbPromise;
}

export async function enqueueOfflineOrder(entry: OfflineOrderQueueEntry): Promise<void> {
  const db = await getOfflineDb();
  await db.put(STORE_NAME, entry);
}

export async function getQueuedOfflineOrders(): Promise<OfflineOrderQueueEntry[]> {
  const db = await getOfflineDb();
  return (await db.getAll(STORE_NAME)) as OfflineOrderQueueEntry[];
}

export async function removeQueuedOfflineOrder(clientSyncId: string): Promise<void> {
  const db = await getOfflineDb();
  await db.delete(STORE_NAME, clientSyncId);
}

export async function updateQueuedOrderStatus(
  clientSyncId: string,
  syncStatus: OfflineOrderQueueEntry['syncStatus'],
  lastError?: string
): Promise<void> {
  const db = await getOfflineDb();
  const existing = (await db.get(STORE_NAME, clientSyncId)) as OfflineOrderQueueEntry | undefined;
  if (existing) {
    await db.put(STORE_NAME, { ...existing, syncStatus, lastError });
  }
}
