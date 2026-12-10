import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import 'katex/dist/katex.min.css';
import './globals.css';
import { ThemeProvider } from '@/context/ThemeContext';
import { ToastProvider } from '@/context/ToastContext';
import { ActivityTrackerProvider } from '@/context/ActivityTrackerContext';
import { BackgroundJobsProvider } from '@/context/BackgroundJobsContext';
import { ScheduledTaskProvider } from '@/context/ScheduledTasksContext';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ApnaNil — GATE CSE 2027 (AIR 10 Academy)',
  description:
    '50-Day GATE CSE 2027 (IIT Madras) preparation sprint PWA with AIR 10 Academy AI mentor, parallel mock tests, and official GATE scientific calculator.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'ApnaNil GATE',
  },
  icons: {
    icon: [
      { url: '/favicon.ico?v=4', sizes: 'any' },
      { url: '/favicon-32x32.png?v=4', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png?v=4', sizes: '16x16', type: 'image/png' },
      { url: '/icons/icon-192.png?v=3', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png?v=3', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.ico?v=4',
    apple: [
      { url: '/apple-touch-icon.png?v=4', sizes: '180x180', type: 'image/png' },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: '#EEF5FF',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

const THEME_INIT_SCRIPT = `(function() {
  try {
    var pref = localStorage.getItem('apnanil_theme') || 'light';
    var dark = pref === 'dark' || (pref === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#000000' : '#EEF5FF');
  } catch (e) {}
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={plusJakarta.variable} suppressHydrationWarning>
      <head>
        <link rel="icon" href="/favicon.ico?v=4" sizes="any" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=4" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?v=4" />
        <link rel="shortcut icon" href="/favicon.ico?v=4" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=4" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans antialiased selection:bg-blue-500/15 selection:text-[#0E0E12] dark:selection:bg-[#2997FF]/25 dark:selection:text-[#F5F5F7] min-h-dvh overflow-x-clip">
        <div
          aria-hidden="true"
          className="app-ambient-canvas pointer-events-none fixed inset-0 z-0"
        />
        <div className="relative z-10 min-h-dvh flex flex-col">
          <ThemeProvider>
            <ToastProvider>
              <ActivityTrackerProvider>
                <BackgroundJobsProvider>
                  <ScheduledTaskProvider>{children}</ScheduledTaskProvider>
                </BackgroundJobsProvider>
              </ActivityTrackerProvider>
            </ToastProvider>
          </ThemeProvider>
        </div>
        <script
          dangerouslySetInnerHTML={{
            __html: `if ('serviceWorker' in navigator) {
  window.addEventListener('load', function() {
    navigator.serviceWorker.register('/sw.js', { scope: '/' });
  });
}`,
          }}
        />
      </body>
    </html>
  );
}
