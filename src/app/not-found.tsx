import Link from 'next/link';

export default function NotFound() {
  return <section className="atlas-page">
    <h1>Page unavailable</h1>
    <p>This listing or guide may have moved or been archived.</p>
    <Link href="/directory/">Browse the directory</Link>
  </section>;
}
