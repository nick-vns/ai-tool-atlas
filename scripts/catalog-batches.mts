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

if (import.meta.main) {
  const { tools } = await readCatalog();
  const published = tools.filter(tool => tool.status === 'published');
  const selected = new Set(process.argv.slice(2));
  if ([...selected].some(slug => !published.some(tool => tool.slug === slug))) {
    throw new Error('Every requested slug must belong to a published listing.');
  }
  const batches = splitCatalog(published.filter(tool => !selected.size || selected.has(tool.slug)));
  const directory = selected.size ? 'out/atlas-import/targeted' : 'out/atlas-import';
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
  await writeFile(`${directory}/manifest.txt`, paths.join('\n') + '\n');
}
