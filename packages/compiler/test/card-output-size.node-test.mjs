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

// Tight ceilings (up to 1.5% over measured Web output) so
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
    root: { raw: 6_764, gz: 1_971 },
    header: { raw: 3_221, gz: 1_098 },
    content: { raw: 2_413, gz: 851 },
    footer: { raw: 3_136, gz: 1_062 },
    total: { raw: 15_536, gz: 4_983 },
  },
  'web-components': {
    root: { raw: 13_762, gz: 3_219 },
    header: { raw: 6_747, gz: 1_828 },
    content: { raw: 5_292, gz: 1_471 },
    footer: { raw: 6_662, gz: 1_792 },
    total: { raw: 32_464, gz: 8_311 },
  },
  vue3: {
    root: { raw: 7_677, gz: 2_200 },
    header: { raw: 3_591, gz: 1_226 },
    content: { raw: 2_545, gz: 904 },
    footer: { raw: 3_505, gz: 1_190 },
    total: { raw: 17_319, gz: 5_521 },
  },
  vue2: {
    root: { raw: 9_117, gz: 2_385 },
    header: { raw: 4_353, gz: 1_388 },
    content: { raw: 3_382, gz: 1_103 },
    footer: { raw: 4_268, gz: 1_355 },
    total: { raw: 21_122, gz: 6_232 },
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
  react: { noSupport: 2_158, withSupport: 4_934 },
  'web-components': { noSupport: 3_265, withSupport: 6_624 },
  vue3: { noSupport: 2_388, withSupport: 4_244 },
  vue2: { noSupport: 2_446, withSupport: 4_299 },
};

// Multi-part budgets for planMultiPartSharing: per-part files, sum of part files, sum of all
// emitted files (parts + shared modules), and esbuild bundled min/gzip. Web budgets include at most 1.5%
// headroom and are strictly tighter than standalone budgets on bundled gzip and part raw sum.
const MULTIPART_BUDGETS = {
  react: {
    parts: {
      root: { raw: 6_614, gz: 1_930 },
      header: { raw: 2_427, gz: 908 },
      content: { raw: 1_619, gz: 661 },
      footer: { raw: 2_342, gz: 873 },
    },
    partSum: { raw: 13_005, gz: 4_374 },
    allSum: { raw: 14_258, gz: 5_037 },
    bundled: { noSupport: { min: 7_013, gz: 2_066 }, withSupport: { min: 13_022, gz: 4_839 } },
  },
  'web-components': {
    parts: {
      root: { raw: 13_710, gz: 3_208 },
      header: { raw: 6_052, gz: 1_659 },
      content: { raw: 4_596, gz: 1_308 },
      footer: { raw: 5_967, gz: 1_625 },
    },
    partSum: { raw: 30_327, gz: 7_801 },
    allSum: { raw: 31_446, gz: 8_438 },
    bundled: { noSupport: { min: 12_445, gz: 3_197 }, withSupport: { min: 20_427, gz: 6_569 } },
  },
  vue3: {
    parts: {
      root: { raw: 7_616, gz: 2_188 },
      header: { raw: 2_886, gz: 1_048 },
      content: { raw: 1_841, gz: 730 },
      footer: { raw: 2_801, gz: 1_016 },
    },
    partSum: { raw: 15_145, gz: 4_983 },
    allSum: { raw: 16_251, gz: 5_608 },
    bundled: { noSupport: { min: 7_789, gz: 2_334 }, withSupport: { min: 11_685, gz: 4_190 } },
  },
  vue2: {
    parts: {
      root: { raw: 9_132, gz: 2_393 },
      header: { raw: 3_725, gz: 1_246 },
      content: { raw: 2_754, gz: 963 },
      footer: { raw: 3_639, gz: 1_213 },
    },
    partSum: { raw: 19_252, gz: 5_816 },
    allSum: { raw: 20_217, gz: 6_327 },
    bundled: { noSupport: { min: 8_687, gz: 2_385 }, withSupport: { min: 12_591, gz: 4_239 } },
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
        /\bwithMountConfirmation\b/,
        `${target} card/${part.id} must not import mount confirmation without mounted actions`
      );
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
  const standalone = new Map();
  const bundleRows = [
    '| target | standalone gzip (external / included support) | shared gzip (external / included support) | shared files raw/gz |',
    '| --- | ---: | ---: | ---: |',
  ];
  for (const [target, budget] of Object.entries(BUNDLED_GZIP_BUDGETS)) {
    const noSupport = await bundleCardParts(target, emitted[target], false);
    const withSupport = await bundleCardParts(target, emitted[target], true);
    standalone.set(target, { noSupport, withSupport });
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
    const single = standalone.get(target);
    bundleRows.push(
      `| ${target} | ${single.noSupport.gz} / ${single.withSupport.gz} | ${noSupport.gz} / ${withSupport.gz} | ${allSum.raw}/${allSum.gz} |`
    );
    assert.ok(
      noSupport.gz < single.noSupport.gz && withSupport.gz < single.withSupport.gz,
      `${target} sharing must reduce actual bundled gzip with both external and included support`
    );
    t.diagnostic(
      `shadcn/card multi-part ${target}: all-files raw=${allSum.raw} gz=${allSum.gz} (part files ${partSum.raw}/${partSum.gz}), bundled noSupport=${noSupport.min}/${noSupport.gz}, withSupport=${withSupport.min}/${withSupport.gz}`
    );
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### shadcn Card 4-part output size (#3131)\n\n${summaryRows.join('\n')}\n\n${bundleRows.join('\n')}\n`
    );
  }
});
