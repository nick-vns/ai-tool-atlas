import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  trailingSlash: true,
  reactStrictMode: true,
  experimental: { serverActions: { bodySizeLimit: '512kb' } },
};

export default nextConfig;
