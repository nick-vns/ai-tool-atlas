'use client';

import Image from 'next/image';
import { useState } from 'react';
import { logoFor, toolInitials } from '@/lib/atlas/logos';

export function ToolIcon({ slug, name, provider, size = 40 }: {
  slug: string;
  name: string;
  provider?: string;
  size?: 32 | 40 | 64;
}) {
  const logo = logoFor(slug, provider);
  const [failed, setFailed] = useState<string>();
  const image = logo && logo !== failed;
  return <span aria-hidden="true" className="atlas-tool-icon" style={{ width: size, height: size }}
    data-icon-kind={image ? 'brand' : 'initials'}>
    {image
      ? <Image unoptimized src={logo} alt="" width={Math.round(size * 0.6)} height={Math.round(size * 0.6)}
        onError={() => setFailed(logo)} />
      : toolInitials(name)}
  </span>;
}
