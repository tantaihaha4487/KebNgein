import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  // No '*' here: it switches off the dev-server cross-origin guard entirely, which would let any
  // site open in the developer's browser call localhost:3000 and read the response under their
  // logged-in session. Listing the loopback host is all the guard needs.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
