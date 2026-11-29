'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section className="atlas-page">
    <h1>Couldn’t load this page</h1>
    <p>The catalog is temporarily unavailable.</p>
    <button className="atlas-button" onClick={reset}>Try again</button>
  </section>;
}
