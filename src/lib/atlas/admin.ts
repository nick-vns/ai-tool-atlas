import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { config } from './data';

export async function sessionClient() {
  const settings = config();
  if (!settings) return null;
  const store = await cookies();
  return createServerClient(settings.url, settings.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: updates => {
        try {
          for (const { name, value, options } of updates) store.set(name, value, options);
        } catch {
          // Server Components cannot update cookies. Admin requests refresh them in the proxy.
        }
      },
    },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(8000) }) },
  });
}

export async function adminSession() {
  const client = await sessionClient();
  if (!client) return { client: null, signedIn: false };
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { client: null, signedIn: false };
  const { data, error } = await client.rpc('atlas_admin');
  if (error) throw new Error('Could not verify catalog administrator', { cause: error });
  return { client: data === true ? client : null, signedIn: true };
}

export function reviewCutoff() {
  return new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
}
