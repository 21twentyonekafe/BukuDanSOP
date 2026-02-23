// app/layout.tsx
// ─────────────────────────────────────────────────────────────
// Root layout — wires up PWA manifest, meta tags, SW registration
// ─────────────────────────────────────────────────────────────
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Buku Pintar 21 Kafe",
  description: "Panduan resep dan SOP barista untuk internal karyawan 21 Kafe",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "21 Kafe",
  },
  // iOS home-screen icon fallback (place a 180x180 PNG at /icons/apple-touch-icon.png)
  icons: {
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#78350f",         // Coffee brown — matches manifest
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,               // Prevents unwanted zoom on input focus on iOS
  userScalable: false,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        {/* Standard PWA / mobile meta tags */}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="21 Kafe" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />

        {/* Splash / tile colour for Windows */}
        <meta name="msapplication-TileColor" content="#78350f" />
      </head>
      <body>
        {children}

        {/* ── Service Worker Registration (PWA) ── */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function () {
                  navigator.serviceWorker.register('/sw.js')
                    .then(function (reg) {
                      console.log('[SW] Registered:', reg.scope);
                    })
                    .catch(function (err) {
                      console.warn('[SW] Registration failed:', err);
                    });
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}