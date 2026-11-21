# BEbetter — Personal Life OS (PWA)

Gallery-minimalist (Dieter Rams inspired) personal operating system built with **Next.js 15 App Router**, **TypeScript**, **Tailwind CSS**, **Framer Motion**, **IndexedDB (`idb-keyval`)**, and **Cloudflare Workers (OpenNext) + Cloudflare D1**.

## Architecture

- **Primary Database**: Cloudflare D1 (`DB` → `life-os-db` in `wrangler.toml`), schema defined in `schema.sql`. All SQL queries are scoped to `user_id = 'owner'` (with `trip_expenses` scoped via parent `trips.user_id = 'owner'`).
- **0ms Optimistic UI & Offline Queue**: Client hooks (`src/hooks/useTable.ts` + `src/lib/offline-store.ts`) read/write IndexedDB immediately and drain pending mutations to `/api/db/[table]` when online.
- **Google Sheets Two-Way Bridge**:
  - **Push (Mirror)**: Every D1 write (`POST`/`PATCH`/`DELETE` on `/api/db/[table]`) mirrors asynchronously to `GOOGLE_SHEETS_WEBHOOK_URL` via `getCloudflareContext().ctx.waitUntil(...)` (`action: 'upsert' | 'delete'`).
  - **Pull (AI Sync)**: `POST /api/sync/pull` (button «Синхронизировать с AI») fetches `?action=pull` from Google Sheets and upserts rows into Cloudflare D1.
- **Access Control**:
  - Private routes protected by PIN (`NEXT_PUBLIC_APP_PIN`, stored in `localStorage`).
  - Public trip sharing route `/trip/[id]?token=...` bypasses PIN and validates `trips.share_token`.

## Scripts

```bash
npm run dev          # Local Next.js dev server with Cloudflare D1 emulation
npm run db:init:local
npm run cf:build     # OpenNext Cloudflare build
npm run preview      # Local Workers preview
npm run deploy       # Build & deploy to Cloudflare Workers
```
