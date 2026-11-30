import Link from "next/link";
import { SearchField } from "@/components/AtlasSearch";
import { PopularTools } from "@/components/PopularTools";
import { categories } from "@/lib/atlas/schema";

export const dynamic = "force-dynamic";

const categoryNotes = [
  "Build and orchestrate multi-step workflows.",
  "Find models for language, vision, and audio.",
  "Explore ready-to-use AI interfaces.",
  "Edit code and work across repositories.",
  "Generate images or transcribe audio.",
  "Retrieve, rank, and explore information.",
  "Run inference and connect data to your apps.",
  "Edit existing footage, add captions, and extract clips.",
];

export default function HomePage() {
  return (
    <>
      <section className="atlas-hero">
        <div className="atlas-hero-inner">
          <h1>
            Find the right <em>AI tool</em> for the work.
          </h1>
          <p>
            Search tools, agents, and models. Compare what they do, what they
            cost, and how to get started.
          </p>
          <form action="/directory/">
            <SearchField />
          </form>
          <div className="atlas-suggestions">
            <span>Explore</span>
            <Link href="/directory/?category=Video+editing">Video editing</Link>
            <Link href="/directory/?q=local">Local AI</Link>
            <Link href="/directory/?capability=Code+editing">Code editing</Link>
            <Link href="/directory/?capability=Transcription">
              Transcription
            </Link>
          </div>
        </div>
        <div className="atlas-star-chart" aria-hidden="true">
          <span />
        </div>
      </section>
      <PopularTools />
      <section className="atlas-home-section" aria-labelledby="browse-heading">
        <div className="atlas-section-heading">
          <h2 id="browse-heading">Browse by category</h2>
          <Link href="/directory/">
            View directory <span aria-hidden="true">↗</span>
          </Link>
        </div>
        <div className="atlas-category-grid">
          {categories.map((category, index) => (
            <Link
              className="atlas-category"
              key={category}
              href={`/directory/?category=${encodeURIComponent(category)}`}
            >
              <span className="atlas-category-icon" aria-hidden="true">
                {["◇", "⊞", "◫", "⌘", "◈", "◎", "▤", "▸"][index]}
              </span>
              <div>
                <h3>{category}</h3>
                <p>{categoryNotes[index]}</p>
              </div>
              <span className="atlas-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
