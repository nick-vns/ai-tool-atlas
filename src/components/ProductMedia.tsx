'use client';

import Image from 'next/image';
import { useState } from 'react';

type ProductAsset = {
  path: `/product-media/${string}`;
  width: number;
  height: number;
  alt: string;
  source: string;
};

// Use only provider imagery with documented reuse permissions.
const media: Readonly<Record<string, ProductAsset>> = {
  'jupyter-ai': {
    path: '/product-media/jupyter-ai-open-chat.webp',
    width: 960,
    height: 497,
    alt: 'The JupyterLab launcher with the AI chat shortcut highlighted',
    source: 'https://jupyter-ai.readthedocs.io/en/latest/users/chat/index.html#create-a-chat',
  },
};

export function ProductMedia({ slug }: { slug: string }) {
  const [failedPath, setFailedPath] = useState<string>();
  const asset = Object.hasOwn(media, slug) ? media[slug] : undefined;
  if (!asset || failedPath === asset.path) return null;
  return <figure className="atlas-product-media">
    <Image src={asset.path} width={asset.width} height={asset.height} alt={asset.alt} loading="lazy"
      sizes="(max-width: 768px) 100vw, 720px" onError={() => setFailedPath(asset.path)} />
    <figcaption><a href={asset.source}>Image source</a></figcaption>
  </figure>;
}
