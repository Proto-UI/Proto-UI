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

// Exact post-Root-Surface ceilings retain pre-migration headroom per target and part;
// anti-bloat, bundled, and multi-part limits remain independently enforced. Issue #3131 baseline before Slice 1:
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
    root: { raw: 6_906, gz: 2_011 },
    header: { raw: 3_378, gz: 1_145 },
    content: { raw: 2_571, gz: 906 },
    footer: { raw: 3_293, gz: 1_109 },
    total: { raw: 16_150, gz: 5_172 },
  },
  'web-components': {
    root: { raw: 14_210, gz: 3_323 },
    header: { raw: 7_195, gz: 1_928 },
    content: { raw: 5_741, gz: 1_581 },
    footer: { raw: 7_110, gz: 1_890 },
    total: { raw: 34_257, gz: 8_723 },
  },
  vue3: {
    root: { raw: 7_824, gz: 2_242 },
    header: { raw: 3_761, gz: 1_275 },
    content: { raw: 2_716, gz: 960 },
    footer: { raw: 3_675, gz: 1_238 },
    total: { raw: 17_977, gz: 5_716 },
  },
  vue2: {
    root: { raw: 9_461, gz: 2_473 },
    header: { raw: 4_697, gz: 1_479 },
    content: { raw: 3_791, gz: 1_197 },
    footer: { raw: 4_612, gz: 1_444 },
    total: { raw: 22_563, gz: 6_594 },
  },
  gpui: {
    root: { raw: 27_410, gz: 4_809 },
    header: { raw: 18_470, gz: 3_345 },
    content: { raw: 15_145, gz: 2_945 },
    footer: { raw: 18_128, gz: 3_300 },
    total: { raw: 79_143, gz: 14_409 },
  },
};

const BUNDLED_GZIP_BUDGETS = {
  react: { noSupport: 2_241, withSupport: 5_500 },
  'web-components': { noSupport: 3_466, withSupport: 7_177 },
  vue3: { noSupport: 2_466, withSupport: 4_818 },
  vue2: { noSupport: 2_570, withSupport: 4_899 },
};

// Multi-part budgets for planMultiPartSharing: per-part files, sum of part files, sum of all
// emitted files (parts + shared modules), and esbuild bundled min/gzip. Web budgets include at most 1.5%
// headroom and are strictly tighter than standalone budgets on bundled gzip and part raw sum.
const MULTIPART_BUDGETS = {
  react: {
    parts: {
      root: { raw: 6_756, gz: 1_974 },
      header: { raw: 2_584, gz: 961 },
      content: { raw: 1_777, gz: 716 },
      footer: { raw: 2_499, gz: 925 },
    },
    partSum: { raw: 13_619, gz: 4_578 },
    allSum: { raw: 14_872, gz: 5_241 },
    bundled: { noSupport: { min: 7_485, gz: 2_148 }, withSupport: { min: 14_462, gz: 5_393 } },
  },
  'web-components': {
    parts: {
      root: { raw: 14_158, gz: 3_313 },
      header: { raw: 6_500, gz: 1_757 },
      content: { raw: 5_045, gz: 1_418 },
      footer: { raw: 6_415, gz: 1_723 },
    },
    partSum: { raw: 32_120, gz: 8_212 },
    allSum: { raw: 33_239, gz: 8_849 },
    bundled: { noSupport: { min: 13_653, gz: 3_396 }, withSupport: { min: 22_308, gz: 7_129 } },
  },
  vue3: {
    parts: {
      root: { raw: 7_763, gz: 2_229 },
      header: { raw: 3_056, gz: 1_098 },
      content: { raw: 2_012, gz: 782 },
      footer: { raw: 2_971, gz: 1_064 },
    },
    partSum: { raw: 15_803, gz: 5_174 },
    allSum: { raw: 16_909, gz: 5_799 },
    bundled: { noSupport: { min: 8_249, gz: 2_420 }, withSupport: { min: 13_111, gz: 4_766 } },
  },
  vue2: {
    parts: {
      root: { raw: 9_476, gz: 2_480 },
      header: { raw: 4_069, gz: 1_336 },
      content: { raw: 3_163, gz: 1_058 },
      footer: { raw: 3_983, gz: 1_303 },
    },
    partSum: { raw: 20_693, gz: 6_178 },
    allSum: { raw: 21_658, gz: 6_689 },
    bundled: { noSupport: { min: 9_272, gz: 2_517 }, withSupport: { min: 14_142, gz: 4_847 } },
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
