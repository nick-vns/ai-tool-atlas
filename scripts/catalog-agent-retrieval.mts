import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { parse, type DefaultTreeAdapterTypes as HTML } from 'parse5';
import type { Listing } from '../src/lib/atlas/schema.ts';

const tracking = new Set(['fbclid', 'gclid', 'msclkid', 'trk', 'mc_cid', 'mc_eid']);
export const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
export function normalizeUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        isIP(url.hostname) || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) ||
        url.hostname.endsWith('.local') || url.hostname.endsWith('.internal')) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_') || tracking.has(key.toLowerCase())) url.searchParams.delete(key);
    }
    return url;
  } catch { return null; }
}

export function officialSources(tool: Listing) {
  const shared = new Set(['github.com', 'raw.githubusercontent.com', 'gist.github.com', 'gist.githubusercontent.com', 'huggingface.co', 'hf.co', 'gitlab.com', 'bitbucket.org', 'codeberg.org', 'docs.google.com', 'notion.site']);
  const crewDocs = tool.slug === 'crewai' ? [
    'https://docs.crewai.com/v1.15.47/en/installation',
    ...['crews', 'flows', 'agents', 'tasks'].map(topic => `https://docs.crewai.com/v1.15.47/en/concepts/${topic}`),
    'https://docs-platform.crewai.com/platform/en/introduction',
    'https://docs-platform.crewai.com/platform/en/resources/frequently-asked-questions',
  ] : [];
  const entries = [tool.official_url, tool.docs_url, ...crewDocs, tool.provider.website_url].flatMap(value => {
    const url = value && normalizeUrl(value);
    return url ? [url] : [];
  });
  const authorize = (url: URL) => {
    if (/%(?:2f|5c|25)/i.test(url.pathname)) return false;
    return entries.some(seed => {
      if (seed.hostname.replace(/^www\./, '') !== url.hostname.replace(/^www\./, '')) return false;
      if (!shared.has(seed.hostname.replace(/^www\./, ''))) return true;
      const parts = seed.pathname.split('/').filter(Boolean);
      if (parts[0] === 'spaces' || parts[0] === 'datasets') {
        if (parts.length < 3) return false;
        parts.splice(3);
      } else {
        if (parts.length < 2 || ['orgs', 'collections', 'users'].includes(parts[0] ?? '')) return false;
        parts.splice(2);
      }
      const prefix = '/' + parts.join('/');
      return url.pathname === prefix || url.pathname.startsWith(prefix + '/');
    });
  };
  return { seeds: entries.filter(authorize), authorize };
}

const blocked = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['192.88.99.0', 24],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(network, bits);
export const publicAddress = (address: string) => isIP(address) === 4 && !blocked.check(address);

type DocumentResponse = { status: number; location?: string; contentType: string; body: Buffer };
async function download(url: URL): Promise<DocumentResponse> {
  const signal = AbortSignal.timeout(12_000);
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  const first = addresses[0];
  if (!first || addresses.some(({ address }) => !publicAddress(address))) throw new Error('Destination is not public IPv4');
  signal.throwIfAborted();
  // Connect to the checked address with the original hostname for TLS and HTTP.
  return new Promise((resolve, reject) => {
    request(url, {
      signal, agent: false, family: 4,
      lookup: (_host, _options, callback) => callback(null, first.address, 4),
      headers: { 'User-Agent': 'AtlasCatalogResearch/2.0', Accept: 'text/html, text/plain, text/markdown, application/octet-stream', 'Accept-Encoding': 'identity' },
    }, response => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      const contentType = ((response.headers['content-type'] ?? '').split(';')[0] ?? '').trim().toLowerCase();
      const chunks: Buffer[] = [];
      let bytes = 0;
      if (status !== 200) {
        response.destroy();
        resolve({ status, location, contentType, body: Buffer.alloc(0) });
        return;
      }
      response.on('error', reject);
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 1_500_000) response.destroy(new Error('Website response exceeds limit'));
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({ status, location, contentType, body: Buffer.concat(chunks) }));
    }).on('error', reject).end();
  });
}

export function robotsAllows(body: string, url: URL) {
  const groups: { agents: string[]; rules: { allow: boolean; value: string }[] }[] = [];
  let group = { agents: [] as string[], rules: [] as { allow: boolean; value: string }[] };
  groups.push(group);
  for (const line of body.split(/\r?\n/)) {
    const [, key = '', value = ''] = /^\s*([\w-]+):\s*([^#]*?)\s*(?:#.*)?$/.exec(line) ?? [];
    if (key.toLowerCase() === 'user-agent') {
      if (group.rules.length) groups.push(group = { agents: [], rules: [] });
      group.agents.push(value.toLowerCase());
    } else if (group.agents.length && ['allow', 'disallow'].includes(key.toLowerCase()) && value) {
      group.rules.push({ allow: key.toLowerCase() === 'allow', value });
    }
  }
  const specific = groups.filter(g => g.agents.includes('atlascatalogresearch'));
  const rules = (specific.length ? specific : groups.filter(g => g.agents.includes('*'))).flatMap(g => g.rules);
  const match = rules.filter(({ value }) => {
    const anchored = value.endsWith('$');
    const target = url.pathname + url.search;
    const [prefix = '', ...chunks] = (anchored ? value.slice(0, -1) : value).split('*');
    if (!target.startsWith(prefix)) return false;
    if (!chunks.length) return !anchored || target === prefix;
    const suffix = anchored ? chunks.pop()! : '';
    if (!target.endsWith(suffix)) return false;
    let cursor = prefix.length;
    for (const chunk of chunks) {
      const found = target.indexOf(chunk, cursor);
      if (found < 0) return false;
      cursor = found + chunk.length;
    }
    return cursor <= target.length - suffix.length;
  }).sort((a, b) => b.value.length - a.value.length || Number(b.allow) - Number(a.allow))[0];
  return match?.allow ?? true;
}

export function createRetriever(transport = download) {
  const robots = new Map<string, Promise<string>>();
  const slots = new Map<string, Promise<unknown>>();
  function throttle(url: URL) {
    const next = (slots.get(url.hostname) ?? Promise.resolve()).then(async () => {
      await delay(750);
      const response = await transport(url);
      if ([500, 502, 503, 504].includes(response.status)) {
        await delay(1500);
        return transport(url);
      }
      return response;
    });
    slots.set(url.hostname, next.catch(() => {}));
    return next;
  }
  return async (url: URL, authorize: (url: URL) => boolean) => {
    for (let step = 0; step < 4; step++) {
      if (!authorize(url)) throw new Error('Unofficial destination');
      if (!robots.has(url.origin)) {
        const request = throttle(new URL('/robots.txt', url)).then(response => {
          if (response.status === 404 || response.status === 410) return '';
          if (response.status !== 200 || response.contentType !== 'text/plain') throw new Error('Robots policy unavailable');
          return response.body.toString('utf8');
        });
        robots.set(url.origin, request);
      }
      if (!robotsAllows(await robots.get(url.origin)!, url)) throw new Error('Blocked by robots.txt');
      const response = await throttle(url);
      if (response.status >= 300 && response.status < 400 && response.location) {
        const target = normalizeUrl(new URL(response.location, url).href);
        if (!target) throw new Error('Rejected redirect');
        url = target;
        continue;
      }
      if (response.status !== 200) throw new Error(`Website response ${response.status}`);
      if (!['text/html', 'text/plain', 'text/markdown'].includes(response.contentType)) throw new Error('Unsupported document media type');
      return { url: url.href, ...response };
    }
    throw new Error('Redirect limit exceeded');
  };
}

export function extractDocument(body: Buffer, url: string, contentType: string, product = "") {
  const title: string[] = [];
  const description: string[] = [];
  const text: string[] = [];
  const links = new Set<string>();
  const assets: { kind: 'favicon' | 'marketing-image' | 'brand-kit' | 'product-logo' | 'screenshot'; url: string }[] = [];
  function resolve(raw: string) {
    try { return normalizeUrl(new URL(raw, url).href)?.href; } catch { return undefined; }
  }
  const ignored = new Set(['nav', 'footer', 'aside', 'style', 'noscript', 'template', 'svg', 'iframe', 'form']);
  const walk = (node: HTML.Node, depth: number) => {
    if (depth > 80) return;
    if ('tagName' in node) {
      const tag = node.tagName;
      const attr = (name: string) => node.attrs.find(attribute => attribute.name === name)?.value ?? '';
      if (ignored.has(tag) || attr('aria-hidden') === 'true' || node.attrs.some(a => a.name === 'hidden')) return;
      if (tag === 'script') {
        if (attr('type') === 'application/ld+json') {
          const raw = node.childNodes.find((child): child is HTML.TextNode => 'value' in child)?.value;
          try {
            const parsed = JSON.parse(raw ?? '');
            for (const key of ['name', 'description', 'offers', 'license']) {
              if (parsed?.[key]) description.push(JSON.stringify(parsed[key]).slice(0, 600));
            }
          } catch { /* Structured markup is optional. */ }
        }
        return;
      }
      if (tag === 'title') title.push(node.childNodes.find((child): child is HTML.TextNode => 'value' in child)?.value ?? '');
      if (tag === 'meta') {
        const key = attr('name') || attr('property');
        if (['description', 'og:description'].includes(key)) description.push(attr('content'));
        if (key === 'og:image') {
          const image = resolve(attr('content'));
          if (image) assets.push({ kind: 'marketing-image', url: image });
        }
      }
      if (tag === 'img') {
        const image = attr('src') && resolve(attr('src'));
        const alt = attr('alt').trim().toLowerCase();
        const name = product.toLowerCase();
        if (image && name && alt === name + ' logo') assets.push({ kind: 'product-logo', url: image });
        else if (image && name && alt.includes(name) && /\bscreenshot\b/.test(alt)) assets.push({ kind: 'screenshot', url: image });
      }
      if (tag === 'a' || tag === 'link') {
        const link = attr('href') && resolve(attr('href'));
        if (link && tag === 'a') {
          if (/pricing|plans|licen[cs]e|docs|features|quick.?start|press|brand|readme|installation|requirements|deploy|limitations|reference|getting.started|model.card|concepts|billing|overview/i.test(new URL(link).pathname)) links.add(link);
          if (/(?:^|\/)(?:brand(?:-kit|-assets)?|press(?:-brand|-kit)?)(?:\/|$)/i.test(new URL(link).pathname)) assets.push({ kind: 'brand-kit', url: link });
        }
        if (link && tag === 'link' && /\b(?:icon|apple-touch-icon)\b/i.test(attr('rel'))) assets.push({ kind: 'favicon', url: link });
      }
    }
    if ('value' in node) text.push(node.value);
    if ('childNodes' in node) node.childNodes.forEach(child => walk(child, depth + 1));
  };
  if (contentType === 'text/html') walk(parse(body.toString('utf8')), 0);
  else text.push(body.toString('utf8'));
  const plain = [...description, ...text].join(' ').replace(/\s+/g, ' ').trim();
  const content = plain.split('Copy page Copy page ').at(-1) ?? plain;
  const excerpt = content.slice(0, 6500);
  return { title: title.join(' ').trim().slice(0, 200), excerpt, links: [...links].slice(0, 100), assets: assets.slice(0, 20) };
}
