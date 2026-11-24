import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/ThemeProvider';
import { SyncProvider } from '@/components/SyncProvider';
import { TimerProvider } from '@/components/TimerProvider';
import { PinGuard } from '@/components/PinGuard';
import { AppShell } from '@/components/AppShell';
import { PwaRegistrar } from '@/components/PwaRegistrar';
import { SuccessFeedbackProvider } from '@/components/ui/ApplePayFeedback';

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'BEbetter — Personal Life OS',
  description: 'Gallery-minimalist personal operating system powered by Cloudflare D1 and offline-first IndexedDB.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'BEbetter',
  },
  icons: {
    icon: [
      { url: '/favicon.png', sizes: '64x64', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    shortcut: '/favicon.png',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FAF9F6' },
    { media: '(prefers-color-scheme: dark)', color: '#0D0D0E' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

const themeInitScript = `
(function() {
  try {
    var saved = localStorage.getItem('bebetter-theme');
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (saved === 'dark' || (!saved && prefersDark)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}

  // Auto-recover once from stale Next.js ChunkLoadError after a fresh deploy
  function recoverFromStaleChunk() {
    try {
      var key = 'bebetter_chunk_reload_ts';
      var last = Number(sessionStorage.getItem(key) || '0');
      if (Date.now() - last < 15000) return;
      sessionStorage.setItem(key, String(Date.now()));
      if ('caches' in window) {
        caches.keys().then(function(keys) {
          return Promise.all(keys.map(function(k) { return caches.delete(k); }));
        }).finally(function() {
          window.location.reload();
        });
      } else {
        window.location.reload();
      }
    } catch (e) {}
  }

  window.addEventListener('error', function(ev) {
    var msg = (ev && ev.message) || '';
    var target = ev && ev.target;
    var src = target && (target.src || target.href) || '';
    if (msg.indexOf('ChunkLoadError') !== -1 || msg.indexOf('Loading chunk') !== -1 || src.indexOf('/_next/static/') !== -1) {
      recoverFromStaleChunk();
    }
  }, true);

  window.addEventListener('unhandledrejection', function(ev) {
    var reason = ev && ev.reason;
    var msg = (reason && (reason.message || String(reason))) || '';
    if (msg.indexOf('ChunkLoadError') !== -1 || msg.indexOf('Loading chunk') !== -1) {
      recoverFromStaleChunk();
    }
  });
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" suppressHydrationWarning className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-dvh bg-canvas font-sans text-ink antialiased selection:bg-accent/20">
        <PwaRegistrar />
        <ThemeProvider>
          <SyncProvider>
            <TimerProvider>
              <SuccessFeedbackProvider>
                <PinGuard>
                  <AppShell>{children}</AppShell>
                </PinGuard>
              </SuccessFeedbackProvider>
            </TimerProvider>
          </SyncProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
