import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['ws', '@vercel/sandbox'],
};

export default nextConfig;
