import Link from "next/link";
import "./obsidian.css";
import { DiscoveryCollections } from "@/components/DiscoveryCollections";
import { SearchField } from "@/components/AtlasSearch";
import { PopularTools } from "@/components/PopularTools";
import { categories } from "@/lib/atlas/schema";

export const dynamic = "force-dynamic";

const categoryIcons = [
  "M12 3v18M3 12h18M6 6l12 12M18 6 6 18",
  "m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5",
  "M4 4h16v16H4zM4 9h16M8 7h.01",
  "m8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16",
  "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  "M4 5h8v14H4zm10 10 5 5m2-8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  "M4 5h16v6H4zm0 8h16v6H4zM8 8h.01M8 16h.01",
  "M4 5h16v14H4zM4 9h16m-9 2 4 3-4 3z",
];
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
    <div className="obsidian-home">
      <section className="obsidian-hero">
        <div className="obsidian-hero-copy">
          <p className="obsidian-kicker">Your guide to the AI ecosystem</p>
          <h1>
            Discover the right <span>AI tools.</span>
          </h1>
          <p className="obsidian-intro">
            Explore AI models, applications and agents. Compare capabilities,
            pricing and requirements in one place.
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
        <svg
          className="obsidian-orbits"
          aria-hidden="true"
          viewBox="0 0 400 290"
          fill="none"
        >
          <defs>
            <radialGradient id="obsidian-halo">
              <stop stopColor="#477d9f" stopOpacity=".24" />
              <stop offset="1" stopColor="#477d9f" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="obsidian-body" cx=".3" cy=".2" r=".8">
              <stop stopColor="#263e58" />
              <stop offset=".72" stopColor="#121c2d" />
              <stop offset="1" stopColor="#080b12" />
            </radialGradient>
            <linearGradient id="obsidian-rim">
              <stop stopColor="#a4ddf2" />
              <stop offset="1" stopColor="#253247" />
            </linearGradient>
          </defs>
          <circle
            className="obsidian-halo-motion"
            cx="204"
            cy="147"
            r="139"
            fill="url(#obsidian-halo)"
          />
          <circle
            cx="204"
            cy="147"
            r="58"
            fill="url(#obsidian-body)"
            stroke="url(#obsidian-rim)"
          />
          <g className="obsidian-orbit-motion">
            <g transform="rotate(-27 204 147)">
              <ellipse
                cx="204"
                cy="147"
                rx="107"
                ry="34"
                stroke="#82c9e8"
                opacity=".58"
              />
              <ellipse
                cx="204"
                cy="147"
                rx="134"
                ry="54"
                stroke="#82c9e8"
                opacity=".24"
              />
              <ellipse
                cx="204"
                cy="147"
                rx="159"
                ry="72"
                stroke="#d9ad74"
                opacity=".32"
              />
              <circle cx="309" cy="152" r="3" fill="#d9ad74" />
              <circle cx="96" cy="179" r="2.5" fill="#82c9e8" />
            </g>
          </g>
          <g className="obsidian-stars-motion" fill="#82c9e8" opacity=".72">
            <circle cx="102" cy="58" r="1.4" />
            <circle cx="305" cy="61" r="1.7" />
            <circle cx="335" cy="178" r="1.5" />
            <circle cx="126" cy="224" r="1.4" />
            <circle cx="256" cy="247" r="1.7" />
          </g>
          <path
            d="M338 80v10m-5-5h10M73 177v8m-4-4h8"
            stroke="#d9ad74"
            opacity=".75"
          />
        </svg>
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
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={categoryIcons[index]} />
                </svg>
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
      <DiscoveryCollections />
    </div>
  );
}
