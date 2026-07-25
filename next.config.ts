import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  allowedDevOrigins: ['*', '127.0.0.1'],
  async redirects() {
    return [
      // Recurring cycles merged into the collections page they generate. 307, not 308, so a
      // bookmarked URL keeps working without browsers hard-caching the move.
      { source: "/admin/billing-cycles", destination: "/admin/collections", permanent: false },
    ];
  },
};

export default nextConfig;
