import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { atlasSchema, catalogSchema, importLimits, type Listing } from '../src/lib/atlas/schema.ts';

function serialize(tools: Listing[]) {
  return JSON.stringify({ schemaVersion: 2, tools }, null, 2) + '\n';
}

export function splitCatalog(tools: Listing[]) {
  const batches: Listing[][] = [];
  let current: Listing[] = [];
  for (const tool of tools) {
    if (current.length === importLimits.maxListings ||
        Buffer.byteLength(serialize([...current, tool])) > importLimits.maxBytes) {
      if (current.length) batches.push(current);
      current = [];
    }
    if (Buffer.byteLength(serialize([tool])) > importLimits.maxBytes) {
      throw new Error(`Listing cannot fit in a single batch: ${tool.slug}`);
    }
    current.push(tool);
  }
  if (current.length) batches.push(current);
  return batches;
}

export async function readCatalog() {
  return catalogSchema.parse(JSON.parse(await readFile(new URL('../src/data/atlas.json', import.meta.url), 'utf8')));
}

function batchPath(directory: string, index: number) {
  return `${directory}/atlas-${String(index + 1).padStart(3, '0')}.json`;
}

export function publishedChanges(tools: Listing[], baseline: Listing[]) {
  const previous = new Map(baseline.map(tool => [tool.slug, JSON.stringify(tool)]));
  return tools.filter(tool => tool.status === 'published' && previous.get(tool.slug) !== JSON.stringify(tool));
}

if (import.meta.main) {
  const { tools } = await readCatalog();
  const args = process.argv.slice(2);
  const selected = new Set(args);
  let selectedTools: Listing[];
  if (args[0] === '--since') {
    if (args.length !== 2 || !args[1]) throw new Error('Usage: npm run catalog:batches -- --since <git-ref>');
    const file = execFileSync('git', ['show', '--end-of-options', `${args[1]}:src/data/atlas.json`], { encoding: 'utf8' });
    const baseline = catalogSchema.parse(JSON.parse(file));
    selectedTools = publishedChanges(tools, baseline.tools);
    if (selectedTools.some(tool => !tool.verified_at)) {
      throw new Error('Changed published listings require dated, manually verified listing evidence.');
    }
  } else {
    const published = tools.filter(tool => tool.status === 'published');
    if ([...selected].some(slug => !published.some(tool => tool.slug === slug))) {
      throw new Error('Every requested slug must belong to a published listing.');
    }
    selectedTools = published.filter(tool => !selected.size || selected.has(tool.slug));
  }
  await writeCatalogBatches(selectedTools, selected.size ? 'out/atlas-import/targeted' : 'out/atlas-import');
}

export async function writeCatalogBatches(tools: Listing[], directory: string) {
  const batches = splitCatalog(tools);
  await mkdir(directory, { recursive: true });
  const paths: string[] = [];
  for (const [index, batch] of batches.entries()) {
    const json = serialize(batch);
    atlasSchema.parse(JSON.parse(json));
    const path = batchPath(directory, index);
    await writeFile(path, json);
    paths.push(path);
    console.log(`${path} (${batch.length} published, ${Buffer.byteLength(json)} bytes)`);
  }
  await writeFile(`${directory}/manifest.txt`, paths.length ? paths.join('\n') + '\n' : '');
  if (!paths.length) console.log(`No published changes. The manifest at ${directory}/manifest.txt is empty.`);
}
