import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["node:sqlite"],
  experimental: {
    // Just above the 15 MB upload cap in src/lib/storage.ts, and no higher: with middleware on, Next
    // holds each body in memory up to this size, even for visitors without the password.
    // Longer bodies are cut short, so raise both together.
    middlewareClientMaxBodySize: "16mb",
  },
};

export default nextConfig;
