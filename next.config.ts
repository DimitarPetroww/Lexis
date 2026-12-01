import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // CLAUDE.md is this project's agent guide; don't let `next dev` write AGENTS.md.
  agentRules: false,
  typescript: { tsconfigPath: "tsconfig.build.json" },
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
