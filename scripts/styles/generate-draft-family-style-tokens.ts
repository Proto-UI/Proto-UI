import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { printPresetManifest } from '../../packages/cli/src/services/emission/preset-manifest.js';
import { collectFamilyStyleClosure } from './family-style-closure.js';
import { renderProtoStyleTokenCss } from '../../packages/cli/src/services/proto-style-css.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const output = path.join(root, 'packages/cli/src/generated/draft-family-style-tokens.ts');
const entries: Record<string, string[]> = {};
for (const family of ['duostrap', 'liquid-glass']) {
  const { tokens } = await collectFamilyStyleClosure(
    path.join(root, 'packages/prototypes', family, 'src'),
    path.join(root, 'packages/prototypes/base/src')
  );
  const css = renderProtoStyleTokenCss(tokens);
  const unsupported = css.match(/Unsupported Proto UI style tokens[\s\S]*?(?=\*\/)/)?.[0];
  if (unsupported) {
    throw new Error(`Draft family ${family}: ${unsupported.trim()}`);
  }
  entries[family] = tokens;
}
const source = await format(
  printPresetManifest({
    comments: [
      '* Generated from the two draft Prototype families by scripts/styles/generate-draft-family-style-tokens.ts. Do not edit. ',
    ],
    declarations: [{ name: 'DRAFT_FAMILY_STYLE_TOKENS', form: 'as-const', value: entries }],
  }),
  { ...(await resolveConfig(output)), filepath: output }
);
if (process.argv.includes('--check')) {
  if ((await readFile(output, 'utf8')) !== source)
    throw new Error('Draft family tokens are stale. Run pnpm styles:preset:generate.');
  console.log('Draft family physical token closure is current.');
} else {
  await writeFile(output, source);
  console.log(`Generated ${path.relative(root, output)}.`);
}
