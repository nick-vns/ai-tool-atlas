import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'AI Atlas — Discover AI tools, agents, and models', template: '%s | AI Atlas' },
  description: 'Discover AI tools, compare pricing and requirements, and get started with guides that cite official sources.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>
    <a className="skip-link" href="#main">Skip to main content</a>
    <header className="atlas-nav"><div className="container atlas-nav-inner">
      <Link href="/" className="atlas-brand"><span className="atlas-mark" aria-hidden="true">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2.5 21.5 8v8L12 21.5 2.5 16V8L12 2.5Z M2.5 8l9.5 5.5L21.5 8M12 13.5v8M7.25 5.25l9.5 5.5" />
        </svg>
      </span>AI Atlas</Link>
      <nav aria-label="Primary"><Link href="/directory/">Directory</Link><Link href="/compare/">Compare</Link><Link href="/guides/">Guides</Link></nav>
    </div></header>
    <main id="main" className="container" tabIndex={-1}>{children}</main>
    <footer className="atlas-footer"><div className="container">
      <span>AI Atlas</span>
      <nav aria-label="Resources"><Link href="/editorial/">Editorial policy</Link><Link href="/workflows/">Workload calculator</Link><Link href="/admin/">Admin</Link></nav>
    </div></footer>
  </body></html>;
}
