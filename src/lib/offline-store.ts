'use client';

import { createStore, get, set } from 'idb-keyval';
import {
  OWNER_USER_ID,
  TABLE_NAMES,
  TABLE_SCHEMAS,
  type TableName,
  type TableRowMap,
} from './schema';

export interface QueuedMutation {
  queueId: string;
  table: TableName;
  method: 'POST' | 'DELETE';
  pkValue: string;
  payload?: Record<string, unknown>;
  createdAt: number;
}

const SYNC_QUEUE_KEY = 'sync_queue';
const tableKey = (table: TableName) => `table:${table}`;

let kvStore: ReturnType<typeof createStore> | null = null;
function getStore() {
  if (typeof window === 'undefined') return null;
  if (!kvStore) {
    kvStore = createStore('bebetter-offline-v1', 'kv');
  }
  return kvStore;
}

type TableListener = (rows: Record<string, unknown>[]) => void;
type QueueListener = (queue: QueuedMutation[]) => void;

const tableListeners = new Map<TableName, Set<TableListener>>();
const queueListeners = new Set<QueueListener>();

// In-memory hot cache for true 0ms synchronous reads on subsequent mounts
const memoryCache = new Map<TableName, Record<string, unknown>[]>();

export function getMemoryTable<T extends TableName>(table: T): TableRowMap[T][] | null {
  return (memoryCache.get(table) as TableRowMap[T][] | undefined) ?? null;
}

function notifyTable(table: TableName, rows: Record<string, unknown>[]) {
  memoryCache.set(table, rows);
  const listeners = tableListeners.get(table);
  if (!listeners) return;
  listeners.forEach((cb) => cb(rows));
}

function notifyQueue(queue: QueuedMutation[]) {
  queueListeners.forEach((cb) => cb(queue));
}

export function subscribeTable<T extends TableName>(
  table: T,
  listener: (rows: TableRowMap[T][]) => void
): () => void {
  let setForTable = tableListeners.get(table);
  if (!setForTable) {
    setForTable = new Set();
    tableListeners.set(table, setForTable);
  }
  const wrapped = listener as unknown as TableListener;
  setForTable.add(wrapped);
  return () => {
    setForTable?.delete(wrapped);
  };
}

export function subscribeQueue(listener: QueueListener): () => void {
  queueListeners.add(listener);
  return () => {
    queueListeners.delete(listener);
  };
}

export async function readCachedTable<T extends TableName>(table: T): Promise<TableRowMap[T][]> {
  const store = getStore();
  if (!store) return [];
  try {
    const cached = await get<TableRowMap[T][]>(tableKey(table), store);
    const list = Array.isArray(cached) ? cached : [];
    memoryCache.set(table, list as unknown as Record<string, unknown>[]);
    return list;
  } catch {
    return [];
  }
}

export async function writeCachedTable<T extends TableName>(
  table: T,
  rows: TableRowMap[T][]
): Promise<void> {
  notifyTable(table, rows as unknown as Record<string, unknown>[]);
  const store = getStore();
  if (!store) return;
  try {
    await set(tableKey(table), rows, store);
  } catch (err) {
    console.warn(`[offline-store] Failed to persist cache for ${table}:`, err);
  }
}

export async function readSyncQueue(): Promise<QueuedMutation[]> {
  const store = getStore();
  if (!store) return [];
  try {
    const queue = await get<QueuedMutation[]>(SYNC_QUEUE_KEY, store);
    return Array.isArray(queue) ? queue : [];
  } catch {
    return [];
  }
}

async function writeSyncQueue(queue: QueuedMutation[]): Promise<void> {
  notifyQueue(queue);
  const store = getStore();
  if (!store) return;
  try {
    await set(SYNC_QUEUE_KEY, queue, store);
  } catch (err) {
    console.warn('[offline-store] Failed to persist sync queue:', err);
  }
}

function applyPendingQueueToRows<T extends TableName>(
  table: T,
  serverRows: Record<string, unknown>[],
  queue: QueuedMutation[]
): TableRowMap[T][] {
  const pkCol = TABLE_SCHEMAS[table].primaryKey;
  const map = new Map<string, Record<string, unknown>>();
  for (const row of serverRows) {
    const pk = String(row[pkCol] ?? '');
    if (pk) map.set(pk, row);
  }

  for (const item of queue) {
    if (item.table !== table) continue;
    if (item.method === 'DELETE') {
      map.delete(item.pkValue);
    } else if (item.method === 'POST' && item.payload) {
      const existing = map.get(item.pkValue) ?? {};
      map.set(item.pkValue, { ...existing, ...item.payload });
    }
  }

  return Array.from(map.values()) as unknown as TableRowMap[T][];
}

export async function fetchAndCacheTable<T extends TableName>(
  table: T
): Promise<TableRowMap[T][] | null> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return null;
  }

  try {
    const res = await fetch(`/api/db/${table}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: Record<string, unknown>[] };
    if (!Array.isArray(json.data)) return null;

    const queue = await readSyncQueue();
    const merged = applyPendingQueueToRows(table, json.data, queue);
    await writeCachedTable(table, merged);
    return merged;
  } catch {
    return null;
  }
}

export async function optimisticUpsert<T extends TableName>(
  table: T,
  input: Partial<TableRowMap[T]> & Record<string, unknown>
): Promise<TableRowMap[T]> {
  const schema = TABLE_SCHEMAS[table];
  const pkCol = schema.primaryKey;

  const existingRows = (memoryCache.get(table) ?? (await readCachedTable(table))) as Record<
    string,
    unknown
  >[];

  const existingPk = input[pkCol] ? String(input[pkCol]) : '';
  const pkValue =
    existingPk ||
    (pkCol === 'date' ? new Date().toISOString().slice(0, 10) : crypto.randomUUID());

  const prevRow = existingRows.find((r) => String(r[pkCol] ?? '') === pkValue) ?? {};

  const record: Record<string, unknown> = {
    ...prevRow,
    ...input,
    [pkCol]: pkValue,
  };
  if (schema.hasUserId) {
    record.user_id = OWNER_USER_ID;
  }

  // 0ms Optimistic local state update
  const idx = existingRows.findIndex((r) => String(r[pkCol] ?? '') === pkValue);
  const nextRows =
    idx >= 0
      ? existingRows.map((r, i) => (i === idx ? record : r))
      : [record, ...existingRows];

  await writeCachedTable(table, nextRows as unknown as TableRowMap[T][]);

  // Enqueue for background sync
  const queue = await readSyncQueue();
  const filtered = queue.filter((q) => !(q.table === table && q.pkValue === pkValue));
  const nextQueue: QueuedMutation[] = [
    ...filtered,
    {
      queueId: crypto.randomUUID(),
      table,
      method: 'POST',
      pkValue,
      payload: record,
      createdAt: Date.now(),
    },
  ];
  await writeSyncQueue(nextQueue);

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    void flushSyncQueue();
  }

  return record as unknown as TableRowMap[T];
}

export async function optimisticDelete<T extends TableName>(
  table: T,
  pkValue: string
): Promise<void> {
  const pkCol = TABLE_SCHEMAS[table].primaryKey;
  const existingRows = (memoryCache.get(table) ?? (await readCachedTable(table))) as Record<
    string,
    unknown
  >[];

  // 0ms Optimistic removal
  const nextRows = existingRows.filter((r) => String(r[pkCol] ?? '') !== pkValue);
  await writeCachedTable(table, nextRows as unknown as TableRowMap[T][]);

  const queue = await readSyncQueue();
  const filtered = queue.filter((q) => !(q.table === table && q.pkValue === pkValue));
  const nextQueue: QueuedMutation[] = [
    ...filtered,
    {
      queueId: crypto.randomUUID(),
      table,
      method: 'DELETE',
      pkValue,
      createdAt: Date.now(),
    },
  ];
  await writeSyncQueue(nextQueue);

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    void flushSyncQueue();
  }
}

let isFlushing = false;

export async function flushSyncQueue(): Promise<{ processed: number; remaining: number }> {
  if (typeof window === 'undefined' || !navigator.onLine || isFlushing) {
    const q = await readSyncQueue();
    return { processed: 0, remaining: q.length };
  }

  isFlushing = true;
  let processed = 0;

  try {
    let queue = await readSyncQueue();
    if (queue.length === 0) {
      return { processed: 0, remaining: 0 };
    }

    const remaining: QueuedMutation[] = [];

    for (const item of queue) {
      try {
        let res: Response;
        if (item.method === 'POST') {
          res = await fetch(`/api/db/${item.table}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item.payload ?? {}),
          });
        } else {
          const pkCol = TABLE_SCHEMAS[item.table].primaryKey;
          res = await fetch(
            `/api/db/${item.table}?${encodeURIComponent(pkCol)}=${encodeURIComponent(item.pkValue)}`,
            { method: 'DELETE' }
          );
        }

        if (res.ok || res.status === 404) {
          processed += 1;
        } else {
          remaining.push(item);
        }
      } catch {
        // Network dropped mid-flush; keep remaining items in queue
        remaining.push(item);
      }
    }

    await writeSyncQueue(remaining);
    return { processed, remaining: remaining.length };
  } finally {
    isFlushing = false;
  }
}

export async function refreshAllActiveTables(): Promise<void> {
  const activeTables = Array.from(tableListeners.keys());
  const tablesToRefresh = activeTables.length > 0 ? activeTables : [...TABLE_NAMES];
  await Promise.allSettled(tablesToRefresh.map((t) => fetchAndCacheTable(t)));
}
