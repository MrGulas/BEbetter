import { getCloudflareContext } from '@opennextjs/cloudflare';

export function getCloudflareContextSafe() {
  try {
    return getCloudflareContext();
  } catch {
    return null;
  }
}

export function getD1Database(): D1Database | null {
  const cf = getCloudflareContextSafe();
  const env = cf?.env as Partial<CloudflareEnv> | undefined;
  return env?.DB ?? null;
}

export function getServerEnv(key: keyof CloudflareEnv): string | undefined {
  const cf = getCloudflareContextSafe();
  const env = cf?.env as Partial<CloudflareEnv> | undefined;
  const fromCf = env?.[key];
  if (typeof fromCf === 'string' && fromCf.length > 0) {
    return fromCf;
  }
  const fromProcess = process.env[key];
  return fromProcess && fromProcess.length > 0 ? fromProcess : undefined;
}

/**
 * Schedules a non-blocking background task using Cloudflare's ctx.waitUntil.
 * Falls back cleanly outside Cloudflare runtime.
 */
export function runBackground(promise: Promise<unknown>): void {
  const cf = getCloudflareContextSafe();
  if (cf?.ctx && typeof cf.ctx.waitUntil === 'function') {
    cf.ctx.waitUntil(
      promise.catch((err) => {
        console.error('[background] waitUntil task failed:', err);
      })
    );
    return;
  }
  promise.catch((err) => {
    console.error('[background] fallback task failed:', err);
  });
}
