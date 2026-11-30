export default function Loading() {
  return <section className="atlas-page atlas-directory-loading" aria-busy="true">
    <p role="status">Loading AI Atlas…</p>
    <div aria-hidden="true" className="atlas-skeleton-stack"><span /><span /><span /></div>
  </section>;
}
