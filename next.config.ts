import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    const options = {
      dev: process.env.NODE_ENV === "development",
      https: process.env.NEXT_PUBLIC_SITE_URL?.startsWith("https://") ?? false,
    };
    return [
      // Everything but the hosted lead form, which other sites frame.
      { source: "/:path((?!forms/).*)", headers: securityHeaders(options) },
      { source: "/forms/:path+", headers: securityHeaders({ ...options, frameable: true }) },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
