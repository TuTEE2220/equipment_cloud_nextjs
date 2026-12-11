import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ระบบยืม-คืนอุปกรณ์คลังสินค้า (Cloud)',
  description: 'สแกน QR ยืม-คืนอุปกรณ์สำหรับ พขร. และระบบจัดการสำหรับเจ้าหน้าที่',
  icons: {
    icon: '/logo.jpg',
    apple: '/logo.jpg',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body className="bg-emerald-50/40 text-slate-900 min-h-screen antialiased">
        {children}
      </body>
    </html>
  );
}
