/**
 * Permanent multi-part output size benchmark and regression gate for Issue #3131.
 * Measures raw and gzip bytes for the four shadcn Card parts (root, header, content, footer)
 * across react, web-components, vue3, and gpui, plus structural anti-bloat invariants.
 */
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitTargetSync } from '../src/target-dispatch.ts';

const compilerDir = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const CARD_PARTS = [
  { id: 'root', rel: 'packages/prototypes/shadcn/src/card/root.proto.ts' },
  { id: 'header', rel: 'packages/prototypes/shadcn/src/card/header.proto.ts' },
  { id: 'content', rel: 'packages/prototypes/shadcn/src/card/content.proto.ts' },
  { id: 'footer', rel: 'packages/prototypes/shadcn/src/card/footer.proto.ts' },
];

const MEASURED_TARGETS = ['react', 'web-components', 'vue3', 'gpui'];
const WEB_TARGETS = ['react', 'web-components', 'vue3', 'vue2'];

// Tight ceilings (~5% headroom over post-Slice-1 measurements) so regressions fail loudly.
// Issue #3131 baseline before Slice 1:
//   react:          31,875 B raw / 6,259 B gz (bundled with support: 9,123 B gz)
//   web-components: 53,504 B raw / 9,815 B gz (bundled with support: 10,651 B gz)
//   vue3:           33,079 B raw / 6,790 B gz (bundled with support: 8,394 B gz)
//   gpui:          116,999 B raw / 16,242 B gz (planned for Slice 2/3 after GPUI F2)
const PART_BUDGETS = {
  react: {
    root: { raw: 8_200, gz: 2_250 },
    header: { raw: 3_900, gz: 1_250 },
    content: { raw: 3_050, gz: 960 },
    footer: { raw: 3_800, gz: 1_200 },
    total: { raw: 18_900, gz: 5_600 },
  },
  'web-components': {
    root: { raw: 15_400, gz: 3_450 },
    header: { raw: 7_500, gz: 1_920 },
    content: { raw: 5_950, gz: 1_550 },
    footer: { raw: 7_400, gz: 1_880 },
    total: { raw: 36_100, gz: 8_700 },
  },
  vue3: {
    root: { raw: 8_800, gz: 2_420 },
    header: { raw: 4_300, gz: 1_400 },
    content: { raw: 2_760, gz: 960 },
    footer: { raw: 4_200, gz: 1_370 },
    total: { raw: 20_000, gz: 6_100 },
  },
  gpui: {
    root: { raw: 37_000, gz: 5_550 },
    header: { raw: 33_200, gz: 4_150 },
    content: { raw: 21_500, gz: 3_550 },
    footer: { raw: 32_000, gz: 4_100 },
    total: { raw: 123_000, gz: 17_200 },
  },
};

const BUNDLED_GZIP_BUDGETS = {
  react: { noSupport: 2_450, withSupport: 6_050 },
  'web-components': { noSupport: 3_500, withSupport: 7_600 },
  vue3: { noSupport: 2_650, withSupport: 5_250 },
};

async function bundleCardParts(target, partCodes, includeSupport) {
  const virtualFiles = new Map();
  const ext = target === 'react' ? 'tsx' : 'ts';
  const entryLines = [];
  for (const [id, code] of Object.entries(partCodes)) {
    const file = `./card-${id}.${ext}`;
    virtualFiles.set(file, code);
    entryLines.push(`export * as ${id} from '${file}';`);
  }
  const res = await build({
    stdin: {
      contents: entryLines.join('\n'),
      loader: 'ts',
      resolveDir: compilerDir,
      sourcefile: 'card-entry.ts',
    },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    jsx: 'automatic',
    write: false,
    external: includeSupport
      ? ['react', 'react-dom', 'vue']
      : ['react', 'react-dom', 'vue', '@proto.ui/compiler/support/*'],
    plugins: [
      {
        name: 'virtual-card-parts',
        setup(pluginBuild) {
          pluginBuild.onResolve({ filter: /^\.\/card-/ }, (args) => ({
            path: args.path,
            namespace: 'virtual-card',
          }));
          pluginBuild.onLoad({ filter: /.*/, namespace: 'virtual-card' }, (args) => ({
            contents: virtualFiles.get(args.path),
            loader: ext,
            resolveDir: compilerDir,
          }));
        },
      },
    ],
  });
  const bytes = res.outputFiles[0].contents;
  return { min: bytes.byteLength, gz: gzipSync(bytes).byteLength };
}

test('shadcn 4-part Card output stays within raw, gzip, bundled, and anti-bloat budgets (#3131)', async (t) => {
  const rootNames = CARD_PARTS.map((part) => path.resolve(repoRoot, part.rel));
  const program = createProtoProgram({ rootNames, currentDirectory: repoRoot });
  const irs = new Map();
  for (const part of CARD_PARTS) {
    const produced = produceComponentIR(program, { fileName: path.resolve(repoRoot, part.rel) });
    assert.equal(
      produced.status,
      'produced',
      `${part.id}: ${JSON.stringify(produced.diagnostics)}`
    );
    irs.set(part.id, produced.component);
  }

  const emitted = {};
  for (const target of [...new Set([...MEASURED_TARGETS, ...WEB_TARGETS])]) {
    emitted[target] = {};
    for (const part of CARD_PARTS) {
      emitted[target][part.id] = emitTargetSync(target, irs.get(part.id));
    }
  }

  const summaryRows = [
    '| target | root raw/gz | header raw/gz | content raw/gz | footer raw/gz | 4-part total raw/gz |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
  ];

  for (const target of MEASURED_TARGETS) {
    const budget = PART_BUDGETS[target];
    let totalRaw = 0;
    let totalGz = 0;
    const cells = [];
    for (const part of CARD_PARTS) {
      const code = emitted[target][part.id];
      const raw = Buffer.byteLength(code, 'utf8');
      const gz = gzipSync(code).byteLength;
      totalRaw += raw;
      totalGz += gz;
      cells.push(`${raw}/${gz}`);
      assert.ok(
        raw <= budget[part.id].raw,
        `${target} card/${part.id} raw=${raw} B exceeds budget ${budget[part.id].raw} B`
      );
      assert.ok(
        gz <= budget[part.id].gz,
        `${target} card/${part.id} gz=${gz} B exceeds budget ${budget[part.id].gz} B`
      );
    }
    t.diagnostic(
      `shadcn/card ${target}: total raw=${totalRaw} B (budget ${budget.total.raw}), gz=${totalGz} B (budget ${budget.total.gz}) [${cells.join(', ')}]`
    );
    summaryRows.push(`| ${target} | ${cells.join(' | ')} | ${totalRaw}/${totalGz} |`);
    assert.ok(
      totalRaw <= budget.total.raw,
      `${target} card 4-part total raw=${totalRaw} B exceeds budget ${budget.total.raw} B`
    );
    assert.ok(
      totalGz <= budget.total.gz,
      `${target} card 4-part total gz=${totalGz} B exceeds budget ${budget.total.gz} B`
    );
  }

  // Structural anti-bloat invariants across all four Web targets.
  for (const target of WEB_TARGETS) {
    for (const part of CARD_PARTS) {
      const code = emitted[target][part.id];
      assert.doesNotMatch(
        code,
        /\bmergeTwTokensV0\b|@proto\.ui\/compiler\/support\/traits/,
        `${target} card/${part.id} is conflict-free and must not import mergeTwTokensV0`
      );
      assert.doesNotMatch(
        code,
        /\bfunction when(?:_\d+)?\s*\(/,
        `${target} card/${part.id} must inline style-rule predicates instead of emitting when_* wrappers`
      );
      if (part.id !== 'root') {
        assert.doesNotMatch(
          code,
          /\buseRetainedInputs\b|\bLiveInputs\b|\$owner\b/,
          `${target} card/${part.id} must not allocate a retained owner lease`
        );
      }
    }
  }

  // Bundled 4-part Card minified + gzipped checks (excluding and including support).
  for (const [target, budget] of Object.entries(BUNDLED_GZIP_BUDGETS)) {
    const noSupport = await bundleCardParts(target, emitted[target], false);
    const withSupport = await bundleCardParts(target, emitted[target], true);
    t.diagnostic(
      `shadcn/card ${target} bundled: noSupport=${noSupport.min} B min / ${noSupport.gz} B gz, withSupport=${withSupport.min} B min / ${withSupport.gz} B gz`
    );
    assert.ok(
      noSupport.gz <= budget.noSupport,
      `${target} bundled Card (no support) gz=${noSupport.gz} B exceeds budget ${budget.noSupport} B`
    );
    assert.ok(
      withSupport.gz <= budget.withSupport,
      `${target} bundled Card (with support) gz=${withSupport.gz} B exceeds budget ${budget.withSupport} B`
    );
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### shadcn Card 4-part output size (#3131)\n\n${summaryRows.join('\n')}\n`
    );
  }
});
