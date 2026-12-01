import { readFile, mkdir, open, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { hash, normalizeUrl, officialSources } from './catalog-agent-retrieval.mts';
import type { Result } from './catalog-agent-research.mts';
import type { Listing } from '../src/lib/atlas/schema.ts';

const approval = z.strictObject({
  url: z.url(), file: z.string().min(1), kind: z.enum(['product-logo', 'screenshot', 'favicon']),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp']), permissionUrl: z.url(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  permission: z.string().trim().min(20).max(1000), reviewedOn: z.iso.date(),
});

export async function safeImage(bytes: Buffer, mime: string) {
  if (bytes.length > 2_000_000) throw new Error('Image exceeds size limit');
  const actual = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
    : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg'
    : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : '';
  if (!actual || actual !== mime) throw new Error('Image format and MIME do not agree');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' });
  const metadata = await image.metadata();
  if (metadata.format !== actual.split('/')[1] || !metadata.width || !metadata.height ||
      metadata.width < 16 || metadata.height < 16 || (metadata.pages ?? 1) !== 1) throw new Error('Unsupported image');
  return image.rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .png().toBuffer({ resolveWithObject: true });
}

export async function stageAssets(tool: Listing, result: Result, input: unknown, directory: string) {
  const entries = z.array(approval).min(1).max(12).parse(input);
  const policy = officialSources(tool);
  const outputs = [];
  for (const item of entries) {
    if (item.reviewedOn > new Date().toISOString().slice(0, 10)) throw new Error('Future asset review date');
    const permission = normalizeUrl(item.permissionUrl);
    const match = result.assets.find(asset => asset.kind === item.kind && asset.url === item.url);
    const source = result.documents.find(doc => doc.id === match?.sourceId);
    const sourceUrl = source && normalizeUrl(source.url);
    if (!match || !sourceUrl || !policy.authorize(sourceUrl) || !permission || !policy.authorize(permission) ||
        !(await stat(item.file)).isFile() || (await stat(item.file)).size > 2_000_000) {
      throw new Error('Asset requires an exact candidate, official permission and bounded local file');
    }
    const original = await readFile(item.file);
    if (item.sha256 && item.sha256 !== hash(original)) throw new Error('Approved asset bytes changed');
    const { data, info } = await safeImage(original, item.mime);
    const digest = hash(data);
    const file = path.join(directory, digest + '.png');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(file, data, { flag: 'wx', mode: 0o600 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    outputs.push({ file, digest, slug: tool.slug, width: info.width, height: info.height, kind: item.kind,
      source: source!.url, asset: item.url, permissionUrl: permission.href, permission: item.permission, reviewedOn: item.reviewedOn });
  }
  return outputs;
}


export async function installApprovedLogo(tool: Listing, result: Result, input: unknown, root: string, dryRun = false) {
  const entry = approval.extend({
    kind: z.enum(['product-logo', 'favicon']), sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }).parse(input);
  const [staged] = await stageAssets(tool, result, [entry], path.join(root, 'out/catalog-agent/assets'));
  if (!staged) throw new Error('Logo staging did not produce a file');
  const { logoKind } = await import('../src/lib/atlas/logos.ts');
  if (logoKind(tool.slug, tool.provider.name) === 'product') throw new Error('Existing product logo is protected');
  const image = await sharp(await readFile(staged.file), { limitInputPixels: 16_000_000 })
    .resize(256, 256, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  const digest = hash(image);
  const file = 'research-' + digest + '.png';
  const registry = path.join(root, 'src/data/approved-research-logos.json');
  const publicDirectory = path.join(root, 'public/logos');
  const { slug, kind, source, asset, permissionUrl, permission, reviewedOn } = staged;
  const record = { slug, kind, source, asset, permissionUrl, permission, reviewedOn,
    file, digest, approvedInputDigest: entry.sha256 };
  if (dryRun) return record;
  const lockPath = registry + '.lock';
  const lock = await open(lockPath, 'wx', 0o600);
  const temporary = registry + '.tmp';
  try {
    const current = JSON.parse(await readFile(registry, 'utf8')) as Record<string, typeof record>;
    if (Object.hasOwn(current, tool.slug) && JSON.stringify(current[tool.slug]) !== JSON.stringify(record)) {
      throw new Error('Existing approved logo is protected');
    }
    await mkdir(publicDirectory, { recursive: true });
    const target = path.join(publicDirectory, file);
    await writeFile(target, image, { flag: 'wx' }).catch(async error => {
      if (error.code !== 'EEXIST' || hash(await readFile(target)) !== digest) throw error;
    });
    current[tool.slug] = record;
    await writeFile(temporary, JSON.stringify(current, null, 2) + '\n');
    await rename(temporary, registry);
  } finally {
    await lock.close();
    await unlink(lockPath);
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  return record;
}
