import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/ThemeProvider';
import { SyncProvider } from '@/components/SyncProvider';
import { TimerProvider } from '@/components/TimerProvider';
import { PinGuard } from '@/components/PinGuard';
import { AppShell } from '@/components/AppShell';
import { PwaRegistrar } from '@/components/PwaRegistrar';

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
    icon: '/icon.svg',
    apple: '/icon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FAF9F6' },
    { media: '(prefers-color-scheme: dark)', color: '#111111' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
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
              <PinGuard>
                <AppShell>{children}</AppShell>
              </PinGuard>
            </TimerProvider>
          </SyncProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
