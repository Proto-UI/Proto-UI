import { fileURLToPath } from 'node:url';

/** @returns {import('astro').AstroIntegration} */
export function websiteClientChunkIsolation() {
  let assets;
  return {
    name: 'proto-ui-client-chunk-isolation',
    hooks: {
      'astro:config:done': ({ config }) => {
        assets = fileURLToPath(new URL('preview-source/', config.outDir));
      },
      'astro:build:setup': ({ target, updateConfig }) => {
        if (target === 'server') {
          updateConfig({
            define: { 'import.meta.env.PREVIEW_SOURCE_DIR': JSON.stringify(assets) },
          });
          return;
        }
        // Keep optional providers out of eager browser chunks without changing
        // the server chunks used during static page rendering.
        updateConfig({
          build: {
            rollupOptions: { output: { onlyExplicitManualChunks: true } },
          },
        });
      },
    },
  };
}
