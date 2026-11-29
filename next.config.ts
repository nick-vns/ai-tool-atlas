import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Static export: `next build` writes a deployable site to out/.
  output: 'export',
  // Emit /compare/index.html so direct navigation works on any static host.
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
