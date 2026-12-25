import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["node:sqlite"],
  experimental: {
    // With middleware on, Next cuts request bodies at 10 MB by default. Uploads may be 15 MB.
    middlewareClientMaxBodySize: "50mb",
  },
};

export default nextConfig;
