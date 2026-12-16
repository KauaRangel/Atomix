import type { NextConfig } from "next";
import { API_PREFIXES, apiInternalUrl } from "./server/api-routes.mjs";

const apiTarget = apiInternalUrl();

const nextConfig: NextConfig = {
  /* config options here */
  async rewrites() {
    return {
      afterFiles: API_PREFIXES.flatMap((prefix) => [
        { source: prefix, destination: `${apiTarget}${prefix}` },
        { source: `${prefix}/:path*`, destination: `${apiTarget}${prefix}/:path*` },
      ]),
    };
  },
  async redirects() {
    return [
      {
        source: "/animes",
        destination: "/",
        permanent: false,
      },
      {
        source: "/biblioteca",
        destination: "/configuracoes?secao=biblioteca",
        permanent: false,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "image.tmdb.org",
        pathname: "/t/p/**",
      },
      {
        protocol: "http",
        hostname: "localhost",
        port: "3001",
        pathname: "/media/**",
      },
      {
        protocol: "http",
        hostname: "127.0.0.1",
        port: "3001",
        pathname: "/media/**",
      },
    ],
  },
  cacheComponents: true,
  partialPrefetching: true,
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
