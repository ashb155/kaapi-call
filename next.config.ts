import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["node:sqlite"],
  // The dev server prints every address it is asked for. Keep private links out of that.
  logging: { incomingRequests: { ignore: [/\/f\//, /%2Ff%2F/i] } },
  // A private link can sit in this site's own addresses, such as /unlock?next=. Never pass one on.
  headers: async () => [
    { source: "/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "X-Frame-Options", value: "DENY" }] },
  ],
  experimental: {
    // Just above the 15 MB upload cap in src/lib/storage.ts, and no higher: with middleware on, Next
    // holds each body in memory up to this size, even for visitors without the password.
    // Longer bodies are cut short, so raise both together.
    middlewareClientMaxBodySize: "16mb",
  },
};

export default nextConfig;
