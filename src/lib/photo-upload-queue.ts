'use client';

import type { TripPhoto } from './trip-utils';

export const PHOTO_QUEUE_DB = 'bebetter-photo-queue-v1';
export const PHOTO_QUEUE_STORE = 'photos';
export const PHOTO_SYNC_TAG = 'bebetter-photo-uploads';

export type PhotoUploadStage =
  | 'queued'
  | 'uploading'
  | 'saving_drive'
  | 'done'
  | 'error';

export interface StoredPhotoJob {
  id: string;
  tripId: string;
  token: string;
  folderId: string;
  uploadedBy: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  createdAt: number;
}

export interface PhotoUploadItemState {
  id: string;
  tripId: string;
  fileName: string;
  sizeBytes: number;
  loadedBytes: number;
  progressPct: number; // 0-100
  stage: PhotoUploadStage;
  error?: string;
  previewUrl?: string;
  uploadedPhoto?: TripPhoto;
}

export interface PhotoBatchSnapshot {
  items: PhotoUploadItemState[];
  totalBytes: number;
  loadedBytes: number;
  overallPct: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  activeCount: number;
  doneCount: number;
  errorCount: number;
  backgroundSyncSupported: boolean;
}

type Listener = (snapshot: PhotoBatchSnapshot) => void;
type PhotoCompleteListener = (tripId: string, photo: TripPhoto) => void;

const CONCURRENCY = 2; // Optimal for multi-user simultaneous uploads without tripping Google Drive rate limits
const MAX_AUTO_RETRIES = 2;
const FAST_MAX_DIMENSION = 2048;
const FAST_QUALITY = 0.84;
const SKIP_OPTIMIZE_UNDER_BYTES = 350 * 1024; // Already tiny (<350KB)

export type PhotoQualityMode = 'fast' | 'original';

function safeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ph-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function decodeImageSource(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void } | null> {
  // Fast path: createImageBitmap (respects EXIF orientation in modern Chrome/Safari)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to HTMLImageElement fallback (older iOS Safari / WebViews)
    }
  }

  // Fallback: HTMLImageElement via object URL
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Fast client-side image optimization (2048px max side, JPEG ~84% quality).
 * Reduces typical 4–10 MB phone photos to ~250–500 KB in ~80ms, making Google Drive
 * uploads 5–10x faster while preserving crisp visual quality.
 * Gracefully falls back to the original file if decoding isn't supported.
 */
async function optimizeImageForFastUpload(
  file: File
): Promise<{ blob: Blob; fileName: string; mimeType: string }> {
  const origName = file.name || `photo-${Date.now()}.jpg`;
  const origType = file.type || 'image/jpeg';

  if (
    typeof window === 'undefined' ||
    file.size <= SKIP_OPTIMIZE_UNDER_BYTES ||
    origType === 'image/gif' ||
    origType === 'image/svg+xml'
  ) {
    return { blob: file, fileName: origName, mimeType: origType };
  }

  try {
    const decoded = await decodeImageSource(file);
    if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
      return { blob: file, fileName: origName, mimeType: origType };
    }

    const maxSide = Math.max(decoded.width, decoded.height);
    const scale = maxSide > FAST_MAX_DIMENSION ? FAST_MAX_DIMENSION / maxSide : 1;
    const targetW = Math.max(1, Math.round(decoded.width * scale));
    const targetH = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      decoded.cleanup();
      return { blob: file, fileName: origName, mimeType: origType };
    }

    decoded.draw(ctx, targetW, targetH);
    decoded.cleanup();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', FAST_QUALITY)
    );

    if (!blob || blob.size >= file.size * 0.92) {
      return { blob: file, fileName: origName, mimeType: origType };
    }

    const baseName = origName.replace(/\.(png|heic|heif|webp|bmp|tiff?)$/i, '');
    const finalName = /\.jpe?g$/i.test(baseName) ? baseName : `${baseName}.jpg`;
    return { blob, fileName: finalName, mimeType: 'image/jpeg' };
  } catch {
    return { blob: file, fileName: origName, mimeType: origType };
  }
}

// Raw IndexedDB helpers (matching public/sw.js 1-to-1 so SW can resume uploads in background)
function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PHOTO_QUEUE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTO_QUEUE_STORE)) {
        db.createObjectStore(PHOTO_QUEUE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutJob(job: StoredPhotoJob): Promise<void> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_QUEUE_STORE, 'readwrite');
    tx.objectStore(PHOTO_QUEUE_STORE).put(job);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDeleteJob(id: string): Promise<void> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_QUEUE_STORE, 'readwrite');
    tx.objectStore(PHOTO_QUEUE_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetAllJobs(): Promise<StoredPhotoJob[]> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_QUEUE_STORE, 'readonly');
    const req = tx.objectStore(PHOTO_QUEUE_STORE).getAll();
    req.onsuccess = () => resolve((req.result as StoredPhotoJob[]) || []);
    req.onerror = () => reject(req.error);
  });
}

// Module-level singleton state (survives tab switching inside the app & works even if IndexedDB is blocked in Private Safari / Telegram WebView!)
const memoryJobMap = new Map<string, StoredPhotoJob>();
const retryCountMap = new Map<string, number>();
const itemMap = new Map<string, PhotoUploadItemState>();
const inFlightIds = new Set<string>();
const listeners = new Set<Listener>();
const completeListeners = new Set<PhotoCompleteListener>();

let speedSamples: Array<{ ts: number; bytes: number }> = [];
let lastTotalLoaded = 0;
let initialized = false;
let pumpScheduled = false;

function isBackgroundSyncSupported(): boolean {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
  return 'SyncManager' in window;
}

async function registerBackgroundSync(): Promise<void> {
  if (!isBackgroundSyncSupported()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const syncReg = reg as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    if (syncReg.sync) {
      await syncReg.sync.register(PHOTO_SYNC_TAG);
    }
  } catch {
    // Ignore if browser restricts background sync
  }
}

function buildSnapshot(tripIdFilter?: string): PhotoBatchSnapshot {
  const all = Array.from(itemMap.values());
  const items = tripIdFilter ? all.filter((i) => i.tripId === tripIdFilter) : all;

  let totalBytes = 0;
  let loadedBytes = 0;
  let activeCount = 0;
  let doneCount = 0;
  let errorCount = 0;

  for (const item of items) {
    totalBytes += item.sizeBytes;
    loadedBytes += Math.min(item.sizeBytes, item.loadedBytes);
    if (item.stage === 'queued' || item.stage === 'uploading' || item.stage === 'saving_drive') {
      activeCount += 1;
    } else if (item.stage === 'done') {
      doneCount += 1;
    } else if (item.stage === 'error') {
      errorCount += 1;
    }
  }

  // Rolling 4-second speed window
  const now = Date.now();
  const deltaBytes = Math.max(0, loadedBytes - lastTotalLoaded);
  if (deltaBytes > 0) {
    speedSamples.push({ ts: now, bytes: deltaBytes });
  }
  lastTotalLoaded = loadedBytes;
  speedSamples = speedSamples.filter((s) => now - s.ts <= 4000);

  let speedBytesPerSec = 0;
  if (speedSamples.length > 0 && activeCount > 0) {
    const sumBytes = speedSamples.reduce((acc, s) => acc + s.bytes, 0);
    const windowMs = Math.max(600, now - speedSamples[0].ts);
    speedBytesPerSec = Math.round((sumBytes / windowMs) * 1000);
  }

  const remainingBytes = Math.max(0, totalBytes - loadedBytes);
  const etaSeconds =
    speedBytesPerSec > 10_000 && activeCount > 0
      ? Math.max(1, Math.round(remainingBytes / speedBytesPerSec))
      : null;

  const overallPct =
    totalBytes > 0
      ? Math.min(
          100,
          Math.round(
            items.reduce((acc, i) => acc + i.progressPct * i.sizeBytes, 0) / totalBytes
          )
        )
      : 0;

  return {
    items,
    totalBytes,
    loadedBytes,
    overallPct,
    speedBytesPerSec,
    etaSeconds,
    activeCount,
    doneCount,
    errorCount,
    backgroundSyncSupported: isBackgroundSyncSupported(),
  };
}

function emit() {
  const snap = buildSnapshot();
  listeners.forEach((cb) => cb(snap));
}

function uploadJobWithProgress(job: StoredPhotoJob): Promise<TripPhoto> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/drive/photos', true);

    const formData = new FormData();
    formData.append('file', job.blob, job.fileName);
    formData.append('tripId', job.tripId);
    formData.append('token', job.token);
    formData.append('folderId', job.folderId);
    formData.append('uploadedBy', job.uploadedBy);

    xhr.upload.onprogress = (evt) => {
      const current = itemMap.get(job.id);
      if (!current) return;
      const total = evt.lengthComputable && evt.total > 0 ? evt.total : job.sizeBytes;
      const loaded = Math.min(total, evt.loaded);
      // 0%–78% represents real network transfer; 78%–100% is saving into Google Drive
      const networkPct = total > 0 ? (loaded / total) * 78 : 10;
      const isFinishingTransfer = loaded >= total;

      itemMap.set(job.id, {
        ...current,
        loadedBytes: Math.round(job.sizeBytes * (networkPct / 100)),
        progressPct: Math.round(networkPct),
        stage: isFinishingTransfer ? 'saving_drive' : 'uploading',
      });
      emit();
    };

    xhr.upload.onload = () => {
      const current = itemMap.get(job.id);
      if (!current) return;
      itemMap.set(job.id, {
        ...current,
        loadedBytes: Math.round(job.sizeBytes * 0.8),
        progressPct: 80,
        stage: 'saving_drive',
      });
      emit();
    };

    xhr.onreadystatechange = () => {
      if (xhr.readyState !== 4) return;
      try {
        const json = JSON.parse(xhr.responseText || '{}') as {
          ok?: boolean;
          photo?: TripPhoto;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && json.ok && json.photo) {
          resolve(json.photo);
        } else {
          reject(new Error(json.error || `HTTP ${xhr.status}`));
        }
      } catch {
        reject(new Error(`HTTP ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Потеряно соединение — повторим при появлении сети'));
    xhr.ontimeout = () => reject(new Error('Таймаут загрузки'));
    xhr.timeout = 180_000; // 3 minutes for large original photos on slow cellular

    xhr.send(formData);
  });
}

async function getAllPendingJobs(): Promise<StoredPhotoJob[]> {
  const merged = new Map<string, StoredPhotoJob>(memoryJobMap);
  const fromIdb = await idbGetAllJobs().catch(() => []);
  for (const job of fromIdb) {
    if (!merged.has(job.id)) {
      merged.set(job.id, job);
      memoryJobMap.set(job.id, job);
    }
  }
  return Array.from(merged.values());
}

async function pumpQueue(): Promise<void> {
  if (typeof window === 'undefined' || !navigator.onLine) return;
  if (inFlightIds.size >= CONCURRENCY) return;

  const jobs = await getAllPendingJobs();
  jobs.sort((a, b) => a.createdAt - b.createdAt);

  for (const job of jobs) {
    if (inFlightIds.size >= CONCURRENCY) break;
    if (inFlightIds.has(job.id)) continue;

    // Ensure item is visible in UI state
    if (!itemMap.has(job.id)) {
      itemMap.set(job.id, {
        id: job.id,
        tripId: job.tripId,
        fileName: job.fileName,
        sizeBytes: job.sizeBytes,
        loadedBytes: 0,
        progressPct: 0,
        stage: 'queued',
        previewUrl: URL.createObjectURL(job.blob),
      });
    }

    const existing = itemMap.get(job.id)!;
    if (existing.stage === 'error' || existing.stage === 'done') continue;

    inFlightIds.add(job.id);
    itemMap.set(job.id, { ...existing, stage: 'uploading', error: undefined });
    emit();

    void uploadJobWithProgress(job)
      .then(async (photo) => {
        memoryJobMap.delete(job.id);
        retryCountMap.delete(job.id);
        await idbDeleteJob(job.id).catch(() => {});
        const prev = itemMap.get(job.id);
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        itemMap.set(job.id, {
          ...(prev || existing),
          loadedBytes: job.sizeBytes,
          progressPct: 100,
          stage: 'done',
          previewUrl: undefined,
          uploadedPhoto: photo,
        });
        completeListeners.forEach((cb) => cb(job.tripId, photo));
      })
      .catch((err) => {
        const attempts = (retryCountMap.get(job.id) ?? 0) + 1;
        const msg = err instanceof Error ? err.message : 'Ошибка загрузки';
        const isPermanent = /Максимальный размер|Invalid trip|HTTP 400|HTTP 403/i.test(msg);

        if (!isPermanent && attempts <= MAX_AUTO_RETRIES) {
          // Automatic retry with randomized backoff (prevents thundering herd when multiple people upload at once!)
          retryCountMap.set(job.id, attempts);
          const prev = itemMap.get(job.id);
          itemMap.set(job.id, {
            ...(prev || existing),
            stage: 'queued',
            progressPct: 0,
            loadedBytes: 0,
            error: undefined,
          });
          const delayMs = attempts * 1200 + Math.floor(Math.random() * 700);
          setTimeout(() => schedulePump(), delayMs);
          return;
        }

        const prev = itemMap.get(job.id);
        itemMap.set(job.id, {
          ...(prev || existing),
          stage: 'error',
          error: msg,
        });
      })
      .finally(() => {
        inFlightIds.delete(job.id);
        emit();
        schedulePump();
      });
  }
}

function schedulePump() {
  if (pumpScheduled) return;
  pumpScheduled = true;
  setTimeout(() => {
    pumpScheduled = false;
    void pumpQueue();
  }, 50);
}

export async function initPhotoUploadQueue(): Promise<void> {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  // Listen for Service Worker background completion broadcasts
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data as {
        type?: string;
        jobId?: string;
        tripId?: string;
        photo?: TripPhoto;
      };
      if (msg?.type === 'PHOTO_UPLOADED_BG' && msg.jobId && msg.tripId && msg.photo) {
        const prev = itemMap.get(msg.jobId);
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        if (prev) {
          itemMap.set(msg.jobId, {
            ...prev,
            loadedBytes: prev.sizeBytes,
            progressPct: 100,
            stage: 'done',
            previewUrl: undefined,
            uploadedPhoto: msg.photo,
          });
        }
        completeListeners.forEach((cb) => cb(msg.tripId!, msg.photo!));
        emit();
      }
    });
  }

  window.addEventListener('online', () => {
    void retryFailedUploads();
  });

  // Resume any unfinished photo blobs persisted in IndexedDB from a previous session
  const pending = await idbGetAllJobs().catch(() => []);
  if (pending.length > 0) {
    for (const job of pending) {
      if (!itemMap.has(job.id)) {
        itemMap.set(job.id, {
          id: job.id,
          tripId: job.tripId,
          fileName: job.fileName,
          sizeBytes: job.sizeBytes,
          loadedBytes: 0,
          progressPct: 0,
          stage: 'queued',
          previewUrl: URL.createObjectURL(job.blob),
        });
      }
    }
    emit();
    schedulePump();
  }
}

export async function enqueueTripPhotos(params: {
  files: File[];
  tripId: string;
  token: string;
  folderId: string;
  uploadedBy: string;
  qualityMode?: PhotoQualityMode;
}): Promise<void> {
  await initPhotoUploadQueue();

  const qualityMode = params.qualityMode ?? 'fast';

  // Optimize images in parallel (when in fast HD mode) and persist to memory + best-effort IndexedDB
  const preparedJobs = await Promise.all(
    params.files.map(async (file) => {
      const id = safeUuid();
      const prepared =
        qualityMode === 'fast'
          ? await optimizeImageForFastUpload(file)
          : {
              blob: file as Blob,
              fileName: file.name || `photo-${Date.now()}.jpg`,
              mimeType: file.type || 'image/jpeg',
            };

      const job: StoredPhotoJob = {
        id,
        tripId: params.tripId,
        token: params.token,
        folderId: params.folderId,
        uploadedBy: params.uploadedBy,
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.blob.size,
        blob: prepared.blob,
        createdAt: Date.now(),
      };

      memoryJobMap.set(id, job);
      retryCountMap.delete(id);
      await idbPutJob(job).catch(() => {
        // Private Safari / in-app WebView may block IndexedDB — in-memory queue still works seamlessly!
      });

      itemMap.set(id, {
        id,
        tripId: job.tripId,
        fileName: job.fileName,
        sizeBytes: job.sizeBytes,
        loadedBytes: 0,
        progressPct: 0,
        stage: 'queued',
        previewUrl: URL.createObjectURL(prepared.blob),
      });

      return job;
    })
  );

  if (preparedJobs.length > 0) {
    emit();
    void registerBackgroundSync();
    schedulePump();
  }
}

export async function retryFailedUploads(): Promise<void> {
  for (const [id, item] of itemMap.entries()) {
    if (item.stage === 'error') {
      retryCountMap.delete(id);
      itemMap.set(id, { ...item, stage: 'queued', error: undefined, loadedBytes: 0, progressPct: 0 });
    }
  }
  emit();
  void registerBackgroundSync();
  schedulePump();
}

export function clearFinishedUploads(tripId?: string): void {
  for (const [id, item] of itemMap.entries()) {
    if (tripId && item.tripId !== tripId) continue;
    if (item.stage === 'done') {
      itemMap.delete(id);
    }
  }
  if (itemMap.size === 0) {
    speedSamples = [];
    lastTotalLoaded = 0;
  }
  emit();
}

export async function cancelPhotoJob(id: string): Promise<void> {
  const item = itemMap.get(id);
  if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
  itemMap.delete(id);
  memoryJobMap.delete(id);
  retryCountMap.delete(id);
  await idbDeleteJob(id).catch(() => {});
  emit();
}

export function subscribePhotoUploads(
  tripId: string,
  listener: (snapshot: PhotoBatchSnapshot) => void
): () => void {
  const wrapped: Listener = () => listener(buildSnapshot(tripId));
  listeners.add(wrapped);
  listener(buildSnapshot(tripId));
  return () => {
    listeners.delete(wrapped);
  };
}

export function onPhotoUploaded(listener: PhotoCompleteListener): () => void {
  completeListeners.add(listener);
  return () => {
    completeListeners.delete(listener);
  };
}

export function formatBytes(bytes: number): string {
  const b = Math.max(0, bytes || 0);
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}
