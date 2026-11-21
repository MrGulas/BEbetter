'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  fetchAndCacheTable,
  getMemoryTable,
  optimisticDelete,
  optimisticUpsert,
  readCachedTable,
  subscribeTable,
} from '@/lib/offline-store';
import type { TableName, TableRowMap } from '@/lib/schema';

export function useTable<T extends TableName>(table: T) {
  const [rows, setRows] = useState<TableRowMap[T][]>(() => getMemoryTable(table) ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(() => getMemoryTable(table) === null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchAndCacheTable(table);
    } finally {
      setIsRefreshing(false);
    }
  }, [table]);

  useEffect(() => {
    let active = true;

    const unsubscribe = subscribeTable(table, (updated) => {
      if (active) {
        setRows(updated);
        setIsLoading(false);
      }
    });

    // 1. Instant local read from IndexedDB
    readCachedTable(table).then((cached) => {
      if (!active) return;
      setRows(cached);
      setIsLoading(false);
    });

    // 2. Background revalidation from Cloudflare D1
    fetchAndCacheTable(table).catch(() => {});

    return () => {
      active = false;
      unsubscribe();
    };
  }, [table]);

  const upsert = useCallback(
    async (record: Partial<TableRowMap[T]> & Record<string, unknown>) => {
      return optimisticUpsert(table, record);
    },
    [table]
  );

  const remove = useCallback(
    async (pkValue: string) => {
      return optimisticDelete(table, pkValue);
    },
    [table]
  );

  return {
    rows,
    isLoading,
    isRefreshing,
    upsert,
    remove,
    refresh,
  };
}
