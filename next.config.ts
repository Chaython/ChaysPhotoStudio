import type { NextConfig } from "next";

/**
 * Two build flavors:
 *  - server (default):  `output: "standalone"` — the self-hostable
 *    Node bundle (web tarball, Electron app, `bun run dev`).
 *  - static (NEXT_OUTPUT=export): `output: "export"` — a pure static
 *    site for GitHub Pages (NEXT_BASE_PATH=/ChaysPhotoStudio) and the
 *    self-contained browser plugin (no base path). Built by
 *    scripts/export-webapp.mjs, which also prunes the server-only
 *    API route from the export source tree.
 */
const isExport = process.env.NEXT_OUTPUT === "export";
const basePath = process.env.NEXT_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: isExport ? "export" : "standalone",
  ...(basePath ? { basePath } : {}),
  images: isExport ? { unoptimized: true } : undefined,
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // CharLS's Emscripten runtime contains a Node-only dynamic
  // import('node:module') branch, even in its browser-capable distribution.
  // Stub that specific module only in browser bundles. No Node builtins are
  // needed by the browser decoder, and the Node/SSR bundle is untouched.
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(
        /^node:module$/, 'module'
      ));
      config.resolve = config.resolve || {};
      config.resolve.fallback = { ...config.resolve.fallback, module: false };
      // libraw-wasm's Emscripten pthread worker forms a chunk cycle with the
      // webpack runtime. It is a third-party build notice, not a load failure,
      // and the worker runs correctly — keep it out of the dev overlay.
      config.ignoreWarnings = [
        ...(config.ignoreWarnings || []),
        (warning) =>
          /Circular dependency between chunks with runtime/.test(warning.message) &&
          /libraw-wasm/.test(warning.message),
      ];
    }
    return config;
  },
  // Same stub for Turbopack (Next 16+ default). The node:module branch only
  // appears in the browser chunk, so the server bundle is untouched.
  turbopack: {
    resolveAlias: {
      'node:module': 'module',
    },
  },
};

export default nextConfig;
