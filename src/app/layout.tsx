import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Atoms Demo — AI Multi-Agent App Builder',
  description:
    'Multi-agent driven full-stack web application builder powered by Vercel Sandbox',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="min-h-screen bg-[#18181b] text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
