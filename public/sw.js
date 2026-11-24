const CACHE_VERSION = 'bebetter-v77';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PHOTO_QUEUE_DB = 'bebetter-photo-queue-v1';
const PHOTO_QUEUE_STORE = 'photos';
const PHOTO_SYNC_TAG = 'bebetter-photo-uploads';

const PRECACHE_URLS = ['/manifest.json', '/logo-mark.png', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(CACHE_VERSION))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API requests: network-first (client uses IndexedDB for 0ms offline reads)
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(JSON.stringify({ offline: true, error: 'Offline mode active' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          })
      )
    );
    return;
  }

  // Next.js static chunks & assets: cache-first for instant loads
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.woff2') ||
    url.pathname === '/manifest.json'
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        });
      })
    );
    return;
  }

  // Navigation, HTML & App Router RSC payloads: NETWORK-FIRST to avoid stale chunk 404s after deploy
  if (
    request.mode === 'navigate' ||
    request.headers.get('accept')?.includes('text/html') ||
    request.headers.get('RSC') === '1'
  ) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok && request.headers.get('RSC') !== '1') {
            const clone = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
    );
  }
});

// Background photo upload continuation when the user closes the tab/app
function openPhotoQueueDb() {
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

function getAllPhotoJobs(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_QUEUE_STORE, 'readonly');
    const req = tx.objectStore(PHOTO_QUEUE_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function deletePhotoJob(db, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_QUEUE_STORE, 'readwrite');
    tx.objectStore(PHOTO_QUEUE_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function processBackgroundPhotoUploads() {
  // If an active window is open, let the foreground XHR uploader handle progress UI cleanly
  const openClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const hasVisibleClient = openClients.some((c) => c.visibilityState === 'visible');
  if (hasVisibleClient) return;

  const db = await openPhotoQueueDb();
  const jobs = await getAllPhotoJobs(db);
  if (!jobs.length) return;

  for (const job of jobs) {
    try {
      const formData = new FormData();
      formData.append('file', job.blob, job.fileName);
      formData.append('tripId', job.tripId);
      formData.append('token', job.token);
      formData.append('folderId', job.folderId);
      formData.append('uploadedBy', job.uploadedBy);

      const res = await fetch('/api/drive/photos', {
        method: 'POST',
        body: formData,
      });

      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        await deletePhotoJob(db, job.id);
        const clientsNow = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of clientsNow) {
          client.postMessage({
            type: 'PHOTO_UPLOADED_BG',
            jobId: job.id,
            tripId: job.tripId,
            photo: json.photo,
          });
        }
      }
    } catch {
      // Throw so browser retries Background Sync when connection stabilizes
      throw new Error('Background photo upload paused due to network error');
    }
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === PHOTO_SYNC_TAG) {
    event.waitUntil(processBackgroundPhotoUploads());
  }
});
