import '@fontsource-variable/familjen-grotesk';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
export const metadata: Metadata = { title: 'Genie, your local assistant', description: 'A smoke genie that listens, thinks and answers out loud, drawn live in your browser.', manifest: '/manifest.webmanifest', icons: { icon: '/icon-192.png', apple: '/icon-192.png' } };
export const viewport: Viewport = { themeColor: '#060818', width: 'device-width', initialScale: 1, viewportFit: 'cover' };
export default function Layout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
