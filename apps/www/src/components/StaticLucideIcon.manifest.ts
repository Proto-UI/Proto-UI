import { COMPILED_WC_ENTRIES } from '../../scripts/compiled-components-manifest.mjs';

// Astro serializes just the matching export name, keeping the build manifest
// and unrelated components out of the icon loader's client graph.
const iconExports = new Map<string, string>();
for (const { id, componentName } of COMPILED_WC_ENTRIES) {
  if (id.startsWith('lucide-') && id.endsWith('-icon')) {
    iconExports.set(id.slice('lucide-'.length, -'-icon'.length), componentName);
  }
}
export const compiledLucideExports: ReadonlyMap<string, string> = iconExports;
