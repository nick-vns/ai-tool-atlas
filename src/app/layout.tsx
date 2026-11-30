import type { Metadata, Viewport } from "next";
import Link from "next/link";
import Image from "next/image";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AI Atlas — Discover AI tools, agents, and models",
    template: "%s | AI Atlas",
  },
  description:
    "Discover AI tools, compare pricing and requirements, and get started with guides that cite official sources.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>

        <header className="atlas-nav">
          <div className="container atlas-nav-inner">
            <Link href="/" className="atlas-brand">
              <Image className="atlas-mark" src="/brand/atlas-compass-v2.png" alt="" width={46} height={46} unoptimized />
              Atlas
            </Link>

            <nav aria-label="Primary">
              <Link href="/directory/">Directory</Link>
              <Link href="/compare/">Compare</Link>
              <Link href="/guides/">Guides</Link>
              <Link href="/saved/">Saved</Link>
            </nav>
          </div>
        </header>

        <main id="main" className="container" tabIndex={-1}>
          {children}
        </main>

        <footer className="atlas-footer">
          <div className="container">
            <span>Atlas</span>

            <nav aria-label="Resources">
              <Link href="/editorial/">Editorial policy</Link>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
