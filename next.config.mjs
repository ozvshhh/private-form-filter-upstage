/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  transpilePackages: ['hwp-convert', '@rhwp/core'],
  serverExternalPackages: ['pdfjs-dist'],
  webpack(config) {
    // @rhwp/core를 별도 청크로 분할하지 않도록 메인 청크에 포함
    console.log('[next.config.webpack] splitChunks.cacheGroups keys:', Object.keys(config.optimization?.splitChunks?.cacheGroups || {}));
    if (config.optimization?.splitChunks?.cacheGroups) {
      config.optimization.splitChunks.cacheGroups.rhwp = {
        test: /[\\/]node_modules[\\/](@rhwp[\\/]core|@rhwp[\\/].*)/,
        chunks: 'all',
        priority: 10,
      };
    }
    return config;
  },
};

export default nextConfig;
