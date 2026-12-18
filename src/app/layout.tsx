import type { Metadata } from 'next';
import { IBM_Plex_Sans_Thai } from 'next/font/google';
import './globals.css';

const ibmPlexThai = IBM_Plex_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'WC Phattaraporn — ระบบเบิก-คืนอุปกรณ์คลังสินค้า',
  description: 'สแกน QR เบิก-คืนอุปกรณ์สำหรับ พขร. และระบบจัดการคลังสำหรับเจ้าหน้าที่',
  icons: {
    icon: '/logo.jpg',
    apple: '/logo.jpg',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body className={`${ibmPlexThai.className} app-surface text-slate-900 min-h-screen antialiased selection:bg-emerald-200 selection:text-emerald-950`}>
        {children}
      </body>
    </html>
  );
}
