import Link from 'next/link';
import { SearchField } from '@/components/AtlasSearch';
import { categories } from '@/lib/atlas/schema';

const categoryNotes = [
  'Build and orchestrate multi-step workflows.',
  'Find models for language, vision, and audio.',
  'Explore ready-to-use AI interfaces.',
  'Edit code and work across repositories.',
  'Generate images or transcribe audio.',
  'Retrieve, rank, and explore information.',
  'Run inference and connect data to your apps.',
  'Edit existing footage, add captions, and extract clips.',
];

export default function HomePage() {
  return <>
    <section className="atlas-hero">
      <div className="atlas-hero-inner">
        <h1>Find the right AI tool for the work.</h1>
        <p>Explore AI tools, agents, and models. Compare pricing and requirements, then get started with guides grounded in official documentation.</p>
        <form action="/directory/"><SearchField /></form>
        <div className="atlas-suggestions"><span>Explore</span>
          <Link href="/directory/?q=local">Local AI</Link>
          <Link href="/directory/?capability=Code+editing">Code editing</Link>
          <Link href="/directory/?capability=Transcription">Transcription</Link>
        </div>
      </div>
    </section>
    <section className="atlas-home-section" aria-labelledby="browse-heading">
      <div className="atlas-section-heading">
        <h2 id="browse-heading">Browse by category</h2>
        <Link href="/directory/">View directory <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="atlas-category-grid">
        {categories.map((category, index) => <Link className="atlas-category" key={category}
          href={`/directory/?category=${encodeURIComponent(category)}`}>
          <span className="atlas-category-icon" aria-hidden="true">{['◇', '⊞', '◫', '⌘', '◈', '◎', '▤', '▸'][index]}</span>
          <div><h3>{category}</h3><p>{categoryNotes[index]}</p></div>
          <span className="atlas-arrow" aria-hidden="true">↗</span>
        </Link>)}
      </div>
    </section>
  </>;
}
