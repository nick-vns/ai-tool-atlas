import Link from 'next/link';
import { DiscoveryCollections } from '@/components/DiscoveryCollections';

export const metadata = { title: 'Saved tools' };

export default function SavedPage() {
  return <section className="atlas-page">
    <Link href="/directory/">← Directory</Link>
    <DiscoveryCollections showEmpty showRecent={false} />
  </section>;
}
