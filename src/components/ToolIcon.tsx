'use client';

import Image from 'next/image';
import { useState } from 'react';
import { logoCandidates, toolInitials } from '@/lib/atlas/logos';

export function ToolIcon({ slug, name, provider, size = 40 }: {
  slug: string;
  name: string;
  provider?: string;
  size?: 32 | 40 | 64;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const logo = logoCandidates(slug, provider).find(file => !failed.includes(file));
  const glyphSize = Math.round(size * (slug === 'elevenlabs' ? 1 / 3 : 0.6));
  return <span aria-hidden="true" className="atlas-tool-icon" style={{ width: size, height: size }}
    data-icon-kind={logo ? 'brand' : 'initials'}>
    {logo
      ? <Image unoptimized src={logo} alt="" width={glyphSize} height={glyphSize}
        onError={() => setFailed(existing => [...existing, logo])} />
      : toolInitials(name)}
  </span>;
}
