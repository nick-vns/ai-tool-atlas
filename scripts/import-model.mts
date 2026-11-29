import { fetchModelDraft } from '../src/lib/atlas/model-import.ts';

try {
  if (process.argv.length !== 3) throw new Error('Usage: npm run --silent catalog:model -- organization/model');
  const catalog = await fetchModelDraft(process.argv[2]!);
  process.stdout.write(`${JSON.stringify(catalog, null, 2)}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Could not read model metadata');
  process.exitCode = 1;
}
