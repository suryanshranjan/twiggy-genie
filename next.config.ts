import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite loads its WASM file from its own package folder, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
};

export default config;
