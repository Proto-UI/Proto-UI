/**
 * Permanent multi-part output size benchmark and regression gate for Issue #3131.
 * Measures raw and gzip bytes for the four shadcn Card parts (root, header, content, footer)
 * across react, web-components, vue3, vue2, and gpui, plus bundled min/gzip and multi-part
 * shared-module budgets and structural anti-bloat invariants.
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
import { planMultiPartSharing } from '../src/multi-part.ts';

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

// Tight ceilings (~3% headroom over post-Slice-1/Slice-4 standalone measurements) so
// regressions fail loudly. Issue #3131 baseline before Slice 1:
//   react:          31,875 B raw / 6,259 B gz (bundled with support: 9,123 B gz)
//   web-components: 53,504 B raw / 9,815 B gz (bundled with support: 10,651 B gz)
//   vue3:           33,079 B raw / 6,790 B gz (bundled with support: 8,394 B gz)
//   vue2:           36,255 B raw / 7,320 B gz (bundled with support: 8,353 B gz)
//   gpui:          116,999 B raw / 16,242 B gz (before Slice 3)
// After Slice 3:
//   gpui:           79,424 B raw / 13,965 B gz (-32.1% raw / -14.0% gzip)
// After Slice 4:
//   web-components: 33,012 B raw / 8,299 B gz (-3.9% raw / +0.1% gzip)
//   gpui:           76,816 B raw / 13,992 B gz (-3.3% raw / +0.2% gzip)
const PART_BUDGETS = {
  react: {
    root: { raw: 8_020, gz: 2_190 },
    header: { raw: 3_790, gz: 1_195 },
    content: { raw: 2_960, gz: 920 },
    footer: { raw: 3_710, gz: 1_155 },
    total: { raw: 18_450, gz: 5_470 },
  },
  'web-components': {
    root: { raw: 14_710, gz: 3_350 },
    header: { raw: 6_950, gz: 1_860 },
    content: { raw: 5_470, gz: 1_500 },
    footer: { raw: 6_870, gz: 1_820 },
    total: { raw: 34_000, gz: 8_520 },
  },
  vue3: {
    root: { raw: 8_560, gz: 2_350 },
    header: { raw: 4_180, gz: 1_360 },
    content: { raw: 2_680, gz: 930 },
    footer: { raw: 4_090, gz: 1_325 },
    total: { raw: 19_500, gz: 5_960 },
  },
  vue2: {
    root: { raw: 10_030, gz: 2_530 },
    header: { raw: 4_555, gz: 1_420 },
    content: { raw: 3_545, gz: 1_125 },
    footer: { raw: 4_465, gz: 1_380 },
    total: { raw: 22_590, gz: 6_455 },
  },
  gpui: {
    root: { raw: 27_410, gz: 4_810 },
    header: { raw: 18_470, gz: 3_345 },
    content: { raw: 15_145, gz: 2_945 },
    footer: { raw: 18_110, gz: 3_290 },
    total: { raw: 79_125, gz: 14_400 },
  },
};

const BUNDLED_GZIP_BUDGETS = {
  react: { noSupport: 2_360, withSupport: 5_940 },
  'web-components': { noSupport: 3_400, withSupport: 7_450 },
  vue3: { noSupport: 2_550, withSupport: 5_210 },
  vue2: { noSupport: 2_560, withSupport: 5_200 },
};

// Multi-part budgets for planMultiPartSharing: per-part files, sum of part files, sum of all
// emitted files (parts + shared modules), and esbuild bundled min/gzip. Budgets include ~3%
// headroom and are strictly tighter than standalone budgets on bundled gzip and part raw sum.
const MULTIPART_BUDGETS = {
  react: {
    parts: {
      root: { raw: 7_480, gz: 2_090 },
      header: { raw: 2_600, gz: 940 },
      content: { raw: 1_770, gz: 665 },
      footer: { raw: 2_510, gz: 910 },
    },
    partSum: { raw: 14_350, gz: 4_600 },
    allSum: { raw: 16_150, gz: 5_450 },
    bundled: { noSupport: { min: 7_560, gz: 2_225 }, withSupport: { min: 16_900, gz: 5_880 } },
  },
  'web-components': {
    parts: {
      root: { raw: 15_030, gz: 3_340 },
      header: { raw: 6_590, gz: 1_700 },
      content: { raw: 5_100, gz: 1_350 },
      footer: { raw: 6_500, gz: 1_665 },
    },
    partSum: { raw: 31_900, gz: 8_060 },
    allSum: { raw: 33_000, gz: 8_700 },
    bundled: { noSupport: { min: 12_950, gz: 3_330 }, withSupport: { min: 23_900, gz: 7_400 } },
  },
  vue3: {
    parts: {
      root: { raw: 8_510, gz: 2_335 },
      header: { raw: 3_470, gz: 1_200 },
      content: { raw: 1_970, gz: 760 },
      footer: { raw: 3_385, gz: 1_160 },
    },
    partSum: { raw: 17_320, gz: 5_450 },
    allSum: { raw: 18_450, gz: 6_090 },
    bundled: { noSupport: { min: 8_560, gz: 2_510 }, withSupport: { min: 15_680, gz: 5_180 } },
  },
  vue2: {
    parts: {
      root: { raw: 10_050, gz: 2_540 },
      header: { raw: 3_920, gz: 1_280 },
      content: { raw: 2_910, gz: 985 },
      footer: { raw: 3_840, gz: 1_245 },
    },
    partSum: { raw: 20_700, gz: 6_050 },
    allSum: { raw: 21_700, gz: 6_570 },
    bundled: { noSupport: { min: 9_230, gz: 2_500 }, withSupport: { min: 16_330, gz: 5_160 } },
  },
};

async function bundleCardParts(target, partCodes, includeSupport, sharedModules = []) {
  const virtualFiles = new Map();
  const ext = target === 'react' ? 'tsx' : 'ts';
  const entryLines = [];
  for (const [id, code] of Object.entries(partCodes)) {
    const file = `./card-${id}.${ext}`;
    virtualFiles.set(file, { code, loader: ext });
    entryLines.push(`export * as ${id} from '${file}';`);
  }
  for (const mod of sharedModules) {
    virtualFiles.set(`./${mod.fileName}`, { code: mod.text, loader: 'ts' });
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
          pluginBuild.onResolve({ filter: /.*/ }, (args) => {
            if (virtualFiles.has(args.path)) return { path: args.path, namespace: 'virtual-card' };
            for (const suffix of ['.ts', '.tsx']) {
              const candidate = `${args.path}${suffix}`;
              if (virtualFiles.has(candidate))
                return { path: candidate, namespace: 'virtual-card' };
            }
            return undefined;
          });
          pluginBuild.onLoad({ filter: /.*/, namespace: 'virtual-card' }, (args) => ({
            contents: virtualFiles.get(args.path).code,
            loader: virtualFiles.get(args.path).loader,
            resolveDir: compilerDir,
          }));
        },
      },
    ],
  });
  const bytes = res.outputFiles[0].contents;
  return { min: bytes.byteLength, gz: gzipSync(bytes).byteLength };
}

function measureRawGz(code) {
  return { raw: Buffer.byteLength(code, 'utf8'), gz: gzipSync(code).byteLength };
}

function sumRawGz(codes) {
  let raw = 0;
  let gz = 0;
  for (const code of codes) {
    const size = measureRawGz(code);
    raw += size.raw;
    gz += size.gz;
  }
  return { raw, gz };
}

test('shadcn 4-part Card output stays within raw, gzip, bundled, and anti-bloat budgets (#3131)', async (t) => {
  const rootNames = CARD_PARTS.map((part) => path.resolve(repoRoot, part.rel));
  const program = createProtoProgram({ rootNames, currentDirectory: repoRoot });
  const irs = new Map();
  const declarations = new Map();
  for (const part of CARD_PARTS) {
    const produced = produceComponentIR(program, { fileName: path.resolve(repoRoot, part.rel) });
    assert.equal(
      produced.status,
      'produced',
      `${part.id}: ${JSON.stringify(produced.diagnostics)}`
    );
    irs.set(part.id, produced.component);
    declarations.set(part.id, produced.declarations);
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

  for (const target of Object.keys(PART_BUDGETS)) {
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

  // Multi-part compilation (context keys + pure helpers shared via shared modules).
  for (const target of WEB_TARGETS) {
    const budget = MULTIPART_BUDGETS[target];
    const inputs = CARD_PARTS.map((part) => ({
      component: irs.get(part.id),
      declarations: declarations.get(part.id),
    }));
    const sharing = await planMultiPartSharing(inputs, target);
    const partCodes = {};
    for (let i = 0; i < CARD_PARTS.length; i++) {
      const part = CARD_PARTS[i];
      partCodes[part.id] = emitTargetSync(target, irs.get(part.id), {
        shared: sharing.parts[i].shared,
        sharedFunctions: sharing.parts[i].sharedFunctions,
      });
      const size = measureRawGz(partCodes[part.id]);
      assert.ok(
        size.raw <= budget.parts[part.id].raw && size.gz <= budget.parts[part.id].gz,
        `${target} multi-part ${part.id} raw/gz ${size.raw}/${size.gz} exceeds budget ${budget.parts[part.id].raw}/${budget.parts[part.id].gz}`
      );
      assert.doesNotMatch(
        partCodes[part.id],
        /\bfunction shadcnStyleSelection\s*\(|\bfunction cardPartDensity\s*\(/,
        `${target} multi-part ${part.id} must import hoisted pure helpers instead of redeclaring them`
      );
    }
    const sharedTexts = sharing.modules.map((mod) => mod.text);
    const allCode = [...Object.values(partCodes), ...sharedTexts].join('\n');
    for (const fnName of ['shadcnStyleSelection', 'cardPartDensity']) {
      const declarationsCount = (
        allCode.match(new RegExp(`\\bfunction ${fnName}\\s*\\(`, 'g')) || []
      ).length;
      assert.equal(
        declarationsCount,
        1,
        `${target} multi-part ${fnName} must be emitted exactly once (got ${declarationsCount})`
      );
    }
    assert.ok(
      sharing.modules.some((mod) => mod.name.startsWith('shared-pure-')),
      `${target} multi-part batch must emit a shared pure function module`
    );
    const sharedSpecifiers = new Set(sharing.modules.map((mod) => mod.specifier));
    for (const [partId, code] of Object.entries(partCodes)) {
      for (const match of code.matchAll(/from "(\.[^"]+)"/g)) {
        assert.ok(
          sharedSpecifiers.has(match[1]),
          `${target} multi-part ${partId} imports ${match[1]} which has no shared module to write`
        );
      }
    }

    const partSum = sumRawGz(Object.values(partCodes));
    const allSum = sumRawGz([...Object.values(partCodes), ...sharedTexts]);
    assert.ok(
      partSum.raw <= budget.partSum.raw && partSum.gz <= budget.partSum.gz,
      `${target} multi-part part sum raw/gz ${partSum.raw}/${partSum.gz} exceeds ${budget.partSum.raw}/${budget.partSum.gz}`
    );
    assert.ok(
      allSum.raw <= budget.allSum.raw && allSum.gz <= budget.allSum.gz,
      `${target} multi-part all-files sum raw/gz ${allSum.raw}/${allSum.gz} exceeds ${budget.allSum.raw}/${budget.allSum.gz}`
    );
    assert.ok(partSum.raw < PART_BUDGETS[target].total.raw);

    const noSupport = await bundleCardParts(target, partCodes, false, sharing.modules);
    const withSupport = await bundleCardParts(target, partCodes, true, sharing.modules);
    for (const [key, measured] of [
      ['noSupport', noSupport],
      ['withSupport', withSupport],
    ]) {
      assert.ok(
        measured.min <= budget.bundled[key].min && measured.gz <= budget.bundled[key].gz,
        `${target} multi-part bundled ${key} min/gz ${measured.min}/${measured.gz} exceeds ${budget.bundled[key].min}/${budget.bundled[key].gz}`
      );
    }
    assert.ok(budget.bundled.noSupport.gz < BUNDLED_GZIP_BUDGETS[target].noSupport);
    t.diagnostic(
      `shadcn/card multi-part ${target}: all-files raw=${allSum.raw} gz=${allSum.gz} (part files ${partSum.raw}/${partSum.gz}), bundled noSupport=${noSupport.min}/${noSupport.gz}, withSupport=${withSupport.min}/${withSupport.gz}`
    );
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### shadcn Card 4-part output size (#3131)\n\n${summaryRows.join('\n')}\n`
    );
  }
});
