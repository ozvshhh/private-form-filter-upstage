/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  transpilePackages: ['hwp-convert'],
  serverExternalPackages: ['pdfjs-dist'],
};

export default nextConfig;
