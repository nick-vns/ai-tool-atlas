'use client';

import { useActionState, useState } from 'react';
import { archiveListing, saveListing, signIn } from './actions';

export function SignIn() {
  const [state, action, pending] = useActionState(signIn, null);
  return <form action={action}>
    <label>Email<input name="email" type="email" autoComplete="username" maxLength={254} required /></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" maxLength={256} required /></label>
    {state && <p role="alert">{state.error}</p>}
    <button className="atlas-button" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
  </form>;
}

export function CatalogEditor({ initial, mode, target }: { initial: string; mode: 'edit' | 'create' | 'import'; target?: string }) {
  const [value, setValue] = useState(initial);
  const [state, action, pending] = useActionState(saveListing, null);
  return <form action={action}>
    <input type="hidden" name="mode" value={mode} />
    {target && <input type="hidden" name="target" value={target} />}
    {mode === 'import' && <label>Catalog JSON file
      <input type="file" accept=".json,application/json" onChange={async event => {
        const file = event.currentTarget.files?.[0];
        if (file && file.size <= 450000) setValue(await file.text());
        else if (file) setValue('');
      }} />
    </label>}
    <label>{mode === 'import' ? 'Catalog JSON' : 'Listing JSON'}
      <textarea name="catalog" maxLength={450000} required rows={mode === 'import' ? 7 : 20}
        spellCheck={false} value={value} onChange={event => setValue(event.currentTarget.value)} />
    </label>
    {state && ('error' in state ? <div role="alert" className="whitespace-pre-wrap">{state.error}</div>
      : <p role="status">{state.preview}</p>)}
    {mode === 'import' && <button name="intent" value="preview" className="atlas-button secondary" disabled={pending}>Preview import</button>}
    <button className="atlas-button" disabled={pending}>{pending ? 'Saving…' : mode === 'import' ? 'Import catalog' : 'Save listing'}</button>
  </form>;
}

export function ArchiveForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(archiveListing, null);
  return <form action={action} onSubmit={event => {
    if (!window.confirm('Archive this listing and hide its guides from visitors?')) event.preventDefault();
  }}>
    <input type="hidden" name="slug" value={slug} />
    {state && <div role="alert">{state.error}</div>}
    <button className="atlas-button secondary" disabled={pending}>{pending ? 'Archiving…' : 'Archive listing'}</button>
  </form>;
}
