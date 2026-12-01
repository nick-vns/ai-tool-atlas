'use server';

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { adminSession } from '@/lib/atlas/admin';
import { config } from '@/lib/atlas/data';
import { applyEditorial, editorialSnapshot, previewEditorial } from '../../../scripts/catalog-editorial.mts';

const key = randomBytes(32);
const signature = (digest: string, payload: string, day: string) =>
  createHmac('sha256', key).update(JSON.stringify([digest, payload, day])).digest();

export async function editorialReviewEnabled() {
  if (process.env.NODE_ENV !== 'development' || process.env.ATLAS_AGENT_PREVIEW !== '1') return false;
  const settings = config();
  if (!settings) return false;
  const url = new URL(settings.url);
  return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
}

export type EditorialState = {
  message?: string;
  error?: string;
  preview?: { digest: string; payload: string; token: string; day: string;
    decisions: { slug: string; approve: string[]; reject: string[] }[];
    changes: { name: string; label: string; before: unknown; after: unknown }[] };
};

export async function submitEditorial(_: EditorialState, form: FormData): Promise<EditorialState> {
  if (!(await editorialReviewEnabled()) || !(await adminSession()).client) {
    return { error: 'The local editor session is required.' };
  }
  const digest = String(form.get('digest') ?? '');
  const payload = String(form.get('decisions') ?? '');
  if (!/^[a-f0-9]{64}$/.test(digest) || payload.length > 15_000) return { error: 'Invalid editorial selection.' };
  const day = new Date().toISOString().slice(0, 10);
  try {
    const selection = JSON.parse(payload);
    if (form.get('mode') === 'apply') {
      const token = String(form.get('token') ?? '');
      if (form.get('confirmed') !== 'yes' || !/^[a-f0-9]{64}$/.test(token) ||
          !timingSafeEqual(Buffer.from(token, 'hex'), signature(digest, payload, day))) {
        return { error: 'Preview the selection again and confirm your editorial review.' };
      }
      const result = await applyEditorial(digest, selection, day);
      revalidatePath('/admin/');
      return { message: result.alreadyApplied ? 'This selection was already recorded.' :
        `${result.applied} catalog records updated and ${result.rejected} field rejections recorded.${result.applied ? ' Targeted import files generated.' : ''}` };
    }
    const snapshot = await editorialSnapshot();
    const preview = previewEditorial(snapshot, digest, selection, day);
    return { preview: { digest, payload, day, token: signature(digest, payload, day).toString('hex'),
      decisions: preview.decisions, changes: preview.chosen.flatMap(({ entry, changes }) =>
        changes.map(change => ({ name: entry.name, label: change.label, before: change.before, after: change.after }))) } };
  } catch (error) {
    // Do not expose local paths, stack traces, or filesystem implementation details.
    const message = error instanceof Error ? error.message : '';
    return { error: /^(Editorial package changed|Invalid editorial field|Duplicate product decision)/.test(message)
      ? message : 'This selection could not be validated or saved. Refresh the package and check the local editor log.' };
  }
}
