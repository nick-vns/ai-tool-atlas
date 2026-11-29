import { z } from 'zod';
import { createDraft } from './draft.ts';
import { atlasSchema, slug } from './schema.ts';

const modelId = z.string().max(80).regex(/^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/i);
const responseSchema = z.object({
  id: modelId,
  private: z.literal(false),
  pipeline_tag: z.enum(['text-generation', 'image-text-to-text', 'automatic-speech-recognition', 'text-to-image', 'sentence-similarity']),
});
const tasks = {
  'text-generation': ['Text generation', 'Chat', 'AI models'],
  'image-text-to-text': ['Image and text to text', 'Chat', 'AI models'],
  'automatic-speech-recognition': ['Speech recognition', 'Transcription', 'Media tools'],
  'text-to-image': ['Text to image', 'Image generation', 'Media tools'],
  'sentence-similarity': ['Sentence similarity', 'Inference', 'Research tools'],
} as const;

export async function fetchModelDraft(id: string, fetcher = fetch) {
  const validatedId = modelId.parse(id);
  const [organization, name] = validatedId.split('/') as [string, string];
  const endpoint = `https://huggingface.co/api/models/${encodeURIComponent(organization)}/${encodeURIComponent(name)}`;
  const response = await fetcher(endpoint, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (response.status === 429) throw new Error('Hugging Face rate limit reached. Wait for the quota window to reset.');
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json') || !response.body) throw new Error('Hugging Face did not return public model metadata.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 256_000) throw new Error('Model response exceeds 256 KB.');
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    await reader.cancel();
  }

  const metadata = responseSchema.parse(JSON.parse(body));
  if (metadata.id.toLowerCase() !== validatedId.toLowerCase()) throw new Error('Returned model ID does not match.');
  const [task, capability, category] = tasks[metadata.pipeline_tag];
  const card = `https://huggingface.co/${validatedId}`;
  const draft = createDraft(card);
  draft.slug = slug.parse(validatedId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, ''));
  draft.provider = { name: organization, website_url: `https://huggingface.co/${organization}` };
  draft.name = name;
  draft.type = 'Model';
  draft.summary = `${task} model listed by ${organization} on Hugging Face.`;
  draft.description = 'Review the publisher model card for supported runtimes, deployment options, prerequisites, and license terms before publishing.';
  draft.categories = category === 'AI models' ? [category] : ['AI models', category];
  draft.capabilities = [capability];
  draft.prices[0]!.scope = 'Model';
  draft.sources = [{
    url: endpoint, source_type: 'api metadata', fields: ['Model ID', 'Pipeline tag'],
    pricing_key: null, checked_at: new Date().toISOString().slice(0, 10),
    verified_at: null, verification_status: 'unverified', manually_verified: false,
  }];
  draft.docs_url = card;
  return atlasSchema.parse({ schemaVersion: 2, tools: [draft] });
}
