import type { Metadata } from 'next';
import { Suspense } from 'react';
import Comparison from '@/components/Comparison';
import { catalog } from '@/lib/catalog';

export const metadata: Metadata = {
  title: 'Compare approaches',
  description: 'Compare credit usage, plan limits, and implementation steps for each approach to a task.',
};

function ComparisonFallback() {
  return (
    <>
      <h1>Compare approaches</h1>
      <p role="status">Loading comparison…</p>
      <noscript>
        <p>The comparison calculator needs JavaScript. The underlying data is available as catalog.json.</p>
      </noscript>
    </>
  );
}

export default function ComparePage() {
  // The comparison reads its workload from the URL, which only exists in the
  // browser on a static site, so it renders client-side inside Suspense.
  return (
    <Suspense fallback={<ComparisonFallback />}>
      <Comparison catalog={catalog} />
    </Suspense>
  );
}
