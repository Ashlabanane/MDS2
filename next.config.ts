import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Image autonome (node server.js) : déployable sur n'importe quel serveur ou conteneur.
  output: "standalone",
  // Pilotes de base de données chargés tels quels côté serveur (PGlite embarque du WebAssembly).
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  poweredByHeader: false,
  images: {
    // Photos servies telles quelles par /api/images (déjà petites, mises en cache 1 an) :
    // l'optimiseur de Vercel est limité sur l'offre gratuite (erreur 402 une fois le quota atteint).
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "picsum.photos", pathname: "/**" },
      { protocol: "https", hostname: "placehold.co", pathname: "/**" },
      { protocol: "https", hostname: "firebasestorage.googleapis.com", pathname: "/**" },
    ],
  },
  async headers() {
    return [
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
};

export default nextConfig;

