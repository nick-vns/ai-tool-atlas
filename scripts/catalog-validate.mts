// Validate one or more version 2 catalog files without touching a database.
// Usage: node scripts/catalog-validate.mts path/to/file.json [...]
import { readFile } from 'node:fs/promises';
import { catalogSchema } from '../src/lib/atlas/schema.ts';

let failed = false;
for (const file of process.argv.slice(2)) {
  const raw = JSON.parse(await readFile(file, 'utf8'));
  const parsed = catalogSchema.safeParse(raw);
  if (parsed.success) {
    const published = parsed.data.tools.filter(tool => tool.status === 'published').length;
    console.log(`${file}: ${parsed.data.tools.length} valid listings (${published} published)`);
    continue;
  }
  failed = true;
  console.error(`${file}: invalid`);
  for (const issue of parsed.error.issues.slice(0, 40)) {
    const index = issue.path[1];
    const slug = typeof index === 'number' ? raw.tools?.[index]?.slug : undefined;
    console.error(`  ${slug ?? ''} ${issue.path.join('.')}: ${issue.message}`);
  }
}
process.exitCode = failed ? 1 : 0;
