'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { adminSession, sessionClient } from '@/lib/atlas/admin';
import { atlasSchema, importLimits, listingSchema, slug } from '@/lib/atlas/schema';

type Result = { error: string } | null;
type SaveResult = Result | { preview: string };
const credentials = z.object({ email: z.email().max(254), password: z.string().min(1).max(256) });
const attempts = new Map<string, number>();

export async function signIn(_: Result, form: FormData): Promise<Result> {
  const input = credentials.safeParse({ email: form.get('email'), password: form.get('password') });
  if (!input.success) return { error: 'Enter a valid email and password.' };
  const minute = Math.floor(Date.now() / 60000);
  const incoming = await headers();
  const ip = process.env.VERCEL ? incoming.get('x-vercel-forwarded-for')?.slice(0, 64) : 'local';
  const bucket = `${minute}:${ip ?? 'default'}`;
  for (const key of attempts.keys()) if (!key.startsWith(`${minute}:`)) attempts.delete(key);
  if ((attempts.get(bucket) ?? 0) >= 12 || (!attempts.has(bucket) && attempts.size >= 2000)) return { error: 'Too many attempts. Try again in a minute.' };
  attempts.set(bucket, (attempts.get(bucket) ?? 0) + 1);
  const client = await sessionClient();
  if (!client) return { error: 'Supabase is unavailable.' };
  const { error } = await client.auth.signInWithPassword(input.data);
  if (error) return { error: 'Sign-in failed. Check your credentials or try again later.' };
  redirect('/admin/');
}

export async function signOut() {
  const client = await sessionClient();
  await client?.auth.signOut({ scope: 'local' });
  redirect('/admin/');
}

export async function saveListing(_: SaveResult, form: FormData): Promise<SaveResult> {
  const { client } = await adminSession();
  if (!client) return { error: 'Administrator access required.' };
  const raw = form.get('catalog');
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > importLimits.maxBytes) return { error: 'Enter JSON under 450 KB.' };
  let input: unknown;
  try { input = JSON.parse(raw); } catch { return { error: 'The catalog contains invalid JSON.' }; }
  const mode = form.get('mode');
  if (mode !== 'import' && mode !== 'edit' && mode !== 'create') return { error: 'Invalid catalog action.' };
  const target = form.get('target');
  const parsed = mode === 'import' ? atlasSchema.safeParse(input) : listingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues.slice(0, 5).map(issue => `${issue.path.join('.') || 'Catalog'}: ${issue.message}`).join('\n') };
  const tools = 'tools' in parsed.data ? parsed.data.tools : [parsed.data];
  if (mode === 'edit' && target !== tools[0]?.slug) return { error: 'Existing tool slugs are permanent.' };
  if (mode === 'create') {
    const { data, error } = await client.from('tools').select('slug').eq('slug', tools[0]!.slug).maybeSingle();
    if (error) return { error: 'Could not check that slug. Try again.' };
    if (data) return { error: 'That slug already exists. Open its listing to edit it.' };
  }
  const preview = mode === 'import' && form.get('intent') === 'preview';
  const { data, error } = await client.rpc('save_atlas', {
    payload: tools, create_only: mode === 'create', import_mode: mode === 'import', dry_run: preview,
  });
  if (error) {
    if (error.code === 'PT422') return { error: 'This record uses a shared provider with a different website. Review the provider website before saving.' };
    if (error.code === 'PT429') return { error: 'Write limit reached. Try again next minute.' };
    if (error.code === 'PT409') return { error: `Import conflict. Review the existing listings in the editor. ${error.message}` };
    if (error.code === '23505') return { error: 'A listing with this slug already exists.' };
    console.error('Catalog write failed', error.code);
    return { error: 'Could not save the catalog. No records were changed.' };
  }
  if (preview) {
    const { created, updated, unchanged, conflicts } = data as {
      created: number; updated: number; unchanged: number; conflicts: string[];
    };
    const counts = `Would create ${created}, update ${updated}, and leave ${unchanged} unchanged.`;
    return { preview: conflicts.length ? `${counts} Conflicts: ${conflicts.join(', ')}. A batch with conflicts cannot be imported.` : counts };
  }
  revalidatePath('/', 'layout');
  redirect(mode === 'edit' ? `/admin/?edit=${tools[0]!.slug}&saved=1` : '/admin/?saved=1');
}

export async function archiveListing(_: Result, form: FormData): Promise<Result> {
  const { client } = await adminSession();
  if (!client) return { error: 'Administrator access required.' };
  const target = slug.safeParse(form.get('slug'));
  if (!target.success) return { error: 'Invalid tool slug.' };
  const { error } = await client.rpc('save_atlas', { payload: null, archive_slug: target.data });
  if (error) return { error: error.code === 'PT429' ? 'Write limit reached. Try again next minute.' : 'Could not archive this tool.' };
  revalidatePath('/', 'layout');
  redirect('/admin/?archived=1');
}
