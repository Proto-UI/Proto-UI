// @vitest-environment node
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import {
  COMPILED_WC_DIR,
  COMPILED_WC_ENTRIES,
  LIVE_NUMBER_FIELD_VIRTUAL_IDS,
  GLASS_RESIZABLE_WC_ONLY_IDS,
  VIRTUAL_PREVIEW_ENTRIES,
  isLiveVirtualPreviewWc,
  PREVIEW_REGISTRY_FILE,
  isPreviewEntry,
} from '../scripts/compiled-components-manifest.mjs';
import { frameworkEntries } from '../scripts/compiled-framework-hosts-manifest.mjs';

// Keep chunks external so the emitted entry records its own import edges.
async function entryImports(entry: string) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    external: ['./*', 'virtual:*'],
    minify: true,
    write: false,
    metafile: true,
  });
  return Object.values(result.metafile.outputs).flatMap((output) => output.imports);
}

it('普通 WC 预览仅引用已接纳的落盘宿主与按需联编的完整组件组', async () => {
  const imports = await entryImports(`${COMPILED_WC_DIR}/${PREVIEW_REGISTRY_FILE}`);
  expect(imports.map(({ path }) => path).sort()).toEqual(
    [
      ...COMPILED_WC_ENTRIES.filter(isPreviewEntry).map(({ id }) => `./${id}`),
      ...[
        ...GLASS_RESIZABLE_WC_ONLY_IDS,
        ...LIVE_NUMBER_FIELD_VIRTUAL_IDS,
        ...VIRTUAL_PREVIEW_ENTRIES.filter(isLiveVirtualPreviewWc).map(({ id }) => id),
      ].map((id) => `virtual:proto-ui/wc/${id}`),
    ].sort()
  );
  expect(
    imports
      .filter((entry) => entry.path.startsWith('virtual:'))
      .every((entry) => entry.kind === 'dynamic-import')
  ).toBe(true);
});

for (const host of ['react', 'vue', 'vue2'] as const) {
  it(`${host} 普通预览的发布入口只引用已接纳的独立宿主`, async () => {
    const imports = await entryImports(`apps/www/src/generated/compiled/${host}/index.mjs`);
    expect(imports.map(({ path }) => path).sort()).toEqual(
      frameworkEntries.map(({ id }) => `./${id}.mjs`).sort()
    );
    expect(imports.every(({ kind }) => kind === 'dynamic-import')).toBe(true);
  });
}
