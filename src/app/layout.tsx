import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'AI Tool Atlas: choose AI tools by task, cost, and setup effort',
    template: '%s | AI Tool Atlas',
  },
  description:
    'A public directory for freelancers that compares AI tools by task, credit usage, plan limits, and the implementation work you own.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <header className="site-header">
          <div className="container">
            <Link href="/" className="site-name">
              AI Tool Atlas
            </Link>
            <span className="site-tagline">AI tools by task, cost, and setup effort</span>
          </div>
        </header>
        <main id="main" className="container" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          <div className="container">
            <p>
              Prices come from vendor documentation on the review dates shown. Check the linked vendor pages before you
              buy. Public data is available as <a href="/catalog.json">catalog.json</a>.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
