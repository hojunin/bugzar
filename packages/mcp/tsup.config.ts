import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts'],
  format: ['esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  // Zero runtime deps beyond MCP SDK + zod — @bugzar/shared bundled so
  // `npm install @bugzar/mcp` (or npx) works standalone. cli.ts's own
  // `#!/usr/bin/env node` first line survives tsup's shebang handling —
  // no separate banner needed (and one would double it up).
  noExternal: ['@bugzar/shared'],
});
