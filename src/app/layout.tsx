import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CRX2ZIP — Zero-Server Chrome Extension Extractor',
  description:
    'Extract Chrome Web Store extensions into clean .zip archives 100% client-side in your browser. Zero server uploads, instant CRX2 & CRX3 header stripping, and manifest inspection.',
};

const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem('crx2zip-theme');
    var isDark = stored ? stored === 'dark' : true;
    document.documentElement.classList.toggle('dark', isDark);
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-zinc-50 text-zinc-900 antialiased transition-colors duration-200 dark:bg-zinc-950 dark:text-zinc-100">
        {children}
      </body>
    </html>
  );
}
