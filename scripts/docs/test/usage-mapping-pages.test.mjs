import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const docsRoot = path.join(root, 'apps/www/src/content/docs');
const LOCALES = ['zh-cn', 'en'];

const { PROTOTYPE_USAGE_PAGE_DATA, PROTOTYPE_USAGE_NON_USAGE_FILES } = await tsImport(
  '../../../apps/www/src/components/prototype-usage-page-data.ts',
  import.meta.url
);

function walk(dir, pred) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'demo_components') continue;
      out.push(...walk(full, pred));
    } else if (pred(entry.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

function findUsageSection(text) {
  const lines = text.split('\n');
  const headings = [];
  let inFence = false;
  lines.forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) headings.push({ index, level: m[1].length, title: m[2].replace(/<[^>]+>/g, '').trim() });
    const x = /^<h([2-6])[^>]*>(.*?)<\/h\1>\s*$/.exec(line.trim());
    if (x) headings.push({ index, level: Number(x[1]), title: x[2].trim() });
  });
  const uh = headings.find(
    (h) =>
      h.level <= 2 &&
      (/^(用法|Usage)/.test(h.title) || /^(工作区源码|Workspace source)$/.test(h.title))
  );
  if (!uh) return null;
  const nextSame = headings.find((h) => h.index > uh.index && h.level <= uh.level);
  return lines.slice(uh.index, nextSame ? nextSame.index : lines.length).join('\n');
}

/** Accepts `getPrototypeUsage('<key>')` directly or a named local definition spreading its binding. */
function usageBindsCatalogKey(text, block, key) {
  const expr = /usage=\{([^}]+)\}/.exec(block)?.[1]?.trim();
  if (!expr) return false;
  if (expr === `getPrototypeUsage('${key}')`) return true;
  if (!/^[A-Za-z_$][\w$]*$/.test(expr)) return false;
  const endFrontmatter = text.indexOf('\n---', 3);
  const frontmatter =
    text.startsWith('---') && endFrontmatter > 0 ? text.slice(endFrontmatter + 4) : text;
  const defBody =
    new RegExp(`(?:const|let)\\s+${expr}\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`).exec(frontmatter)?.[1] ??
    '';
  const baseName = /\.\.\.([A-Za-z_$][\w$]*)/.exec(defBody)?.[1];
  if (!baseName) return false;
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?:const|let)\\s+${baseName}\\s*=\\s*getPrototypeUsage\\('${escapedKey}'\\)`
  ).test(frontmatter);
}

test('every Usage page in every locale and library uses the mapped Usage component', () => {
  const catalogKeys = Object.keys(PROTOTYPE_USAGE_PAGE_DATA).sort();
  assert.equal(catalogKeys.length, 281);
  const expectedPerFamily = {
    base: 56,
    shadcn: 57,
    brutalist: 58,
    duostrap: 54,
    'liquid-glass': 54,
    lucide: 2,
  };

  const diskKeySets = {};
  for (const locale of LOCALES) {
    const allFiles = walk(
      path.join(docsRoot, locale),
      (n) => n.endsWith('.mdx') || n.endsWith('.md')
    );
    const usageKeys = new Set();
    const perFamily = {};
    let underLibCount = 0;
    for (const file of allFiles) {
      const text = readFileSync(file, 'utf8');
      const section = findUsageSection(text);
      const rel = path.relative(docsRoot, file).split(path.sep).join('/');
      if (!rel.startsWith(`${locale}/ui-libraries/`)) {
        assert.equal(section, null, `Unexpected Usage section outside ui-libraries: ${rel}`);
        continue;
      }
      underLibCount += 1;
      const underLib = rel.slice(`${locale}/ui-libraries/`.length);
      if (PROTOTYPE_USAGE_NON_USAGE_FILES[underLib]) {
        assert.equal(section, null, `Exception page has Usage section: ${underLib}`);
        continue;
      }
      assert.ok(underLib.endsWith('.mdx'), underLib);
      assert.ok(section, `Missing Usage section in ${rel}`);
      const key = underLib.replace(/\.mdx$/, '');
      const spec = PROTOTYPE_USAGE_PAGE_DATA[key];
      assert.ok(spec, `Page ${rel} is not in PROTOTYPE_USAGE_PAGE_DATA`);
      perFamily[spec.family] = (perFamily[spec.family] || 0) + 1;
      const allCeBlocks = [...section.matchAll(/<CodeExample\b[\s\S]*?\/>/g)].map((m) => m[0]);
      assert.ok(allCeBlocks.length >= 1, `${rel} Usage section lacks <CodeExample />`);
      for (const block of allCeBlocks) {
        assert.ok(!/\bfiles\s*=/.test(block), `${rel} Usage has bare static files= CodeExample`);
        assert.ok(!/\bcode\s*=/.test(block), `${rel} Usage has bare static code= CodeExample`);
      }
      assert.match(section, /<CodeExample\b[\s\S]*?layout="browser"[\s\S]*?\/>/);
      const ceImports =
        text.match(/^import CodeExample from '@\/components\/CodeExample\.astro';$/gm) || [];
      const modelImports =
        text.match(
          /^import \{ getPrototypeUsage \} from '@\/components\/prototype-usage-catalog';$/gm
        ) || [];
      assert.equal(ceImports.length, 1, `${rel} must import CodeExample exactly once`);
      assert.equal(modelImports.length, 1, `${rel} must import getPrototypeUsage exactly once`);
      const mappedTagMatch = allCeBlocks
        .filter((block) => usageBindsCatalogKey(text, block, key))
        .map((block) => ({ 0: block, index: section.indexOf(block) }))[0];
      assert.ok(mappedTagMatch, `${rel} lacks mapped <CodeExample usage=...> tag`);
      const mappedTag = mappedTagMatch[0];
      assert.ok(!/\bfiles\s*=/.test(mappedTag), `${rel} mapped Usage still passes static files=`);
      assert.ok(!/\bcode\s*=/.test(mappedTag), `${rel} mapped Usage still passes static code=`);
      const staticFenceBeforeMapped = section.slice(0, mappedTagMatch.index).includes('```');
      assert.equal(
        staticFenceBeforeMapped,
        false,
        `${rel} shows a static code fence before the target-mapping CodeExample in Usage`
      );
      assert.ok(['cli', 'workspace-source', 'package'].includes(spec.mode), `${key} invalid mode`);
      assert.ok(
        spec.primarySource?.sourcePath.startsWith('packages/prototypes/'),
        `${key} primary source`
      );
      assert.ok(Array.isArray(spec.extraSources), `${key} extraSources array`);
      assert.ok(spec.items.length >= 1, `${key} has composition items`);
      usageKeys.add(key);
    }
    assert.equal(underLibCount, 286, `${locale} ui-libraries file count`);
    assert.deepEqual(perFamily, expectedPerFamily);
    diskKeySets[locale] = [...usageKeys].sort();
  }
  assert.deepEqual(diskKeySets['zh-cn'], catalogKeys);
  assert.deepEqual(diskKeySets.en, catalogKeys);
});

test('every discovered Usage page builds localized mappings linked to real displayed files in both locales', async () => {
  const { buildPagePrototypeUsage, buildPrototypeUsage } = await tsImport(
    '../../../apps/www/src/components/prototype-usage-model.ts',
    import.meta.url
  );
  const hasCjk = (s) => /[\u4e00-\u9fff]/.test(s);

  for (const [key, spec] of Object.entries(PROTOTYPE_USAGE_PAGE_DATA)) {
    const refs = [spec.primarySource, ...spec.extraSources];
    const sourceCodeByPath = {};
    for (const ref of refs) {
      const code = readFileSync(path.join(root, ref.sourcePath), 'utf8');
      assert.ok(code.trim().length > 0, `${key} source ${ref.sourcePath} must be non-empty`);
      sourceCodeByPath[ref.sourcePath] = code;
    }
    const def = buildPagePrototypeUsage(spec, sourceCodeByPath);
    for (const locale of LOCALES) {
      const zh = locale === 'zh-cn';
      const built = buildPrototypeUsage(def, locale);
      assert.equal(built.layout, 'browser');
      assert.deepEqual(built.pendingHosts, [], `${key} has no WIP hosts`);
      assert.equal('qt' in built.files, false, `${key} omits qt`);

      for (const target of ['gpui', 'flutter']) {
        const label = `${key} (${locale}, ${target})`;
        const targetFiles = built.files[target] || [];
        assert.equal(targetFiles.length, 1 + spec.extraSources.length, `${label} source files`);
        assert.equal(targetFiles[0].code, sourceCodeByPath[spec.primarySource.sourcePath]);
        const cmd = built.commands[target];
        assert.ok(cmd && cmd.code.includes(`--target ${target}`), `${label} compile command`);
        assert.ok(
          cmd.code.includes(spec.primarySource.sourcePath),
          `${label} source path in command`
        );
        assert.equal(hasCjk(built.guidance[target]), zh, `${label} guidance locale`);
        assert.equal(hasCjk(built.mappings[target].summary), zh, `${label} mapping summary locale`);
      }

      const expectedFactory = {
        wc: 'AdaptToWebComponent',
        react: 'createReactAdapter',
        vue: 'createVueAdapter',
        vue2: 'createVue2Adapter',
      };
      for (const host of ['wc', 'react', 'vue', 'vue2']) {
        const label = `${key} (${locale}, ${host})`;
        const hostDef = def.hosts.find((h) => h.host === host);
        assert.ok(hostDef, `${label} host definition`);
        assert.equal(hostDef.adapterFactory, expectedFactory[host], `${label} adapterFactory`);
        assert.ok(
          hostDef.adapterPackage.startsWith('@proto.ui/adapter-'),
          `${label} adapterPackage`
        );
        const files = built.files[host] || [];
        assert.ok(files.length >= 2 + spec.extraSources.length, `${label} has app + source files`);
        const names = new Set(files.map((f) => f.name));
        assert.equal(names.size, files.length, `${label} unique file names`);
        for (const f of files) {
          assert.ok(f.code.trim().length > 0, `${label} non-empty code in ${f.name}`);
          assert.ok(f.hint && f.hint.length > 10, `${label} missing hint on ${f.name}`);
          assert.equal(
            hasCjk(f.hint),
            zh,
            `${label} untranslated or wrong-locale hint on ${f.name}`
          );
        }
        const primaryFile = files.find((f) => f.name === spec.primarySource.fileName);
        assert.ok(primaryFile, `${label} displays primary source file`);
        assert.equal(
          primaryFile.code,
          sourceCodeByPath[spec.primarySource.sourcePath],
          `${label} exact source`
        );
        for (const extra of spec.extraSources) {
          const ef = files.find((f) => f.name === extra.fileName);
          assert.ok(ef, `${label} displays part source ${extra.fileName}`);
          assert.equal(
            ef.code,
            sourceCodeByPath[extra.sourcePath],
            `${label} exact part source ${extra.fileName}`
          );
        }

        const mapping = built.mappings[host];
        assert.ok(mapping && mapping.title && mapping.summary, `${label} mapping title/summary`);
        assert.ok(mapping.title.length > 5, `${label} mapping title non-empty`);
        assert.equal(hasCjk(mapping.summary), zh, `${label} mapping summary locale`);
        assert.ok(mapping.steps.length >= 3, `${label} mapping steps`);
        let linkedSteps = 0;
        for (const step of mapping.steps) {
          assert.ok(step.label && step.value, `${label} step label/value`);
          if (step.fileName) {
            linkedSteps += 1;
            assert.ok(
              names.has(step.fileName),
              `${label} step link ${step.fileName} targets displayed file`
            );
          }
        }
        assert.ok(linkedSteps >= 2, `${label} at least two file-level mapping links`);
        for (const sf of mapping.sourceFiles || []) {
          assert.ok(sf.label && sf.label.length > 0, `${label} source link label`);
          assert.ok(
            names.has(sf.fileName),
            `${label} source chip ${sf.fileName} targets displayed file`
          );
        }

        assert.ok(
          built.guidance[host] && built.guidance[host].length > 20,
          `${label} host guidance`
        );
        if (spec.mode === 'package') {
          const appCode = (hostDef.appFiles || []).map((f) => f.code).join('\n');
          assert.ok(
            appCode.includes(hostDef.adapterPackage),
            `${label} package-mode app imports its adapter package`
          );
          assert.ok(
            appCode.includes(hostDef.adapterFactory),
            `${label} package-mode app uses its adapter factory`
          );
        }
        if (spec.mode === 'cli') {
          assert.equal(
            built.commands[host]?.code,
            `npx @proto.ui/cli@0.3.0 add ${host} ${spec.cliComponent}`,
            `${label} uses published 0.3.0 @proto.ui/cli command`
          );
        } else {
          assert.equal(
            built.commands[host],
            undefined,
            `${label} must not invent CLI add command in ${spec.mode}`
          );
        }
      }
    }
  }
});

test('real `proto-ui add` rejects workspace-source-only components that omit add commands', async () => {
  const { runAddCommand } = await tsImport(
    '../../../packages/cli/src/commands/add.ts',
    import.meta.url
  );
  const { renderHostIndex } = await tsImport(
    '../../../packages/cli/src/services/codegen.ts',
    import.meta.url
  );
  const sourceOnlySpecs = Object.values(PROTOTYPE_USAGE_PAGE_DATA)
    .filter((spec) => spec.mode === 'workspace-source')
    .slice(0, 10);
  assert.ok(sourceOnlySpecs.length >= 5);
  for (const spec of sourceOnlySpecs) {
    await assert.rejects(
      () => runAddCommand(['react', spec.cliComponent, '--no-install']),
      /workspace-source-only/
    );
    assert.throws(
      () => renderHostIndex('react', [spec.cliComponent], 'ts'),
      /workspace-source-only/
    );
  }
});

// Pure CSS calc()/var() numeric evaluator (supports +, -, nested parentheses, rem/px units).
function evaluateCssLength(expression, vars, seen = new Set()) {
  const input = expression.trim().replace(/^calc\((.*)\)$/s, '$1');
  let pos = 0;

  function skipSpaces() {
    while (pos < input.length && /\s/.test(input[pos])) pos++;
  }
  function parseExpression() {
    skipSpaces();
    let value = parseTerm();
    for (;;) {
      skipSpaces();
      const op = input[pos];
      if (op !== '+' && op !== '-') break;
      pos++;
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }
  function parseTerm() {
    skipSpaces();
    if (input[pos] === '(') {
      pos++;
      const value = parseExpression();
      skipSpaces();
      assert.equal(input[pos], ')', `Expected ) in calc: ${expression}`);
      pos++;
      return value;
    }
    if (input.startsWith('var(', pos)) {
      pos += 4;
      let depth = 1;
      let start = pos;
      while (pos < input.length && depth > 0) {
        if (input[pos] === '(') depth++;
        else if (input[pos] === ')') depth--;
        if (depth === 0) break;
        pos++;
      }
      const inner = input.slice(start, pos);
      pos++; // skip ')'
      const comma = inner.indexOf(',');
      const name = (comma >= 0 ? inner.slice(0, comma) : inner).trim();
      const fallback = comma >= 0 ? inner.slice(comma + 1).trim() : undefined;
      assert.ok(!seen.has(name), `Circular CSS var ${name}`);
      if (vars[name] !== undefined) {
        const nextSeen = new Set(seen);
        nextSeen.add(name);
        return evaluateCssLength(vars[name], vars, nextSeen);
      }
      assert.ok(fallback !== undefined, `Missing CSS variable ${name} and no fallback`);
      return evaluateCssLength(fallback, vars, seen);
    }
    const match = /^(\d+(?:\.\d+)?)\s*(rem|px)/.exec(input.slice(pos));
    assert.ok(match, `Cannot parse CSS length near "${input.slice(pos)}" in ${expression}`);
    pos += match[0].length;
    const number = Number(match[1]);
    return match[2] === 'rem' ? number * 16 : number;
  }

  const result = parseExpression();
  skipSpaces();
  assert.equal(
    pos,
    input.length,
    `Unparsed CSS tokens in "${input.slice(pos)}" from "${expression}"`
  );
  return result;
}

function rootVariables(css) {
  const rootMatch = /:root\s*\{([\s\S]*?)\}/.exec(css);
  assert.ok(rootMatch, 'Missing :root block');
  const vars = {};
  for (const m of rootMatch[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[m[1]] = m[2].trim();
  }
  return vars;
}

test('floating Copy button and custom scrollbar track keep positive shared spacing clearance', () => {
  const codeSurfaces = readFileSync(
    path.join(root, 'apps/www/src/styles/code-surfaces.css'),
    'utf8'
  );
  const siteCopy = readFileSync(
    path.join(root, 'apps/www/src/styles/site-copy-command.css'),
    'utf8'
  );
  const codePanel = readFileSync(
    path.join(root, 'apps/www/src/components/PrototypePreviewer/CodePanel.astro'),
    'utf8'
  );
  const scrollbarProto = readFileSync(
    path.join(root, 'packages/prototypes/shadcn/src/scroll-area/scrollbar.proto.ts'),
    'utf8'
  );
  const scrollAreaClient = readFileSync(
    path.join(root, 'apps/www/src/components/PrototypePreviewer/code-scroll-area-client.ts'),
    'utf8'
  );

  // Bind CSS track token to the actual dogfood ScrollArea prototype mounted for code panels.
  assert.match(scrollAreaClient, /shadcn-scroll-area-\$\{part\}/);
  assert.match(scrollbarProto, /w-2\.5 top-0 right-0/); // w-2.5 = 0.625rem = 10px border-box track
  const vars = rootVariables(codeSurfaces);
  const trackWidthPx = evaluateCssLength(vars['--docs-code-scroll-track-size'], vars);
  assert.equal(trackWidthPx, 10);
  const copyWidthPx = evaluateCssLength(vars['--docs-code-copy-size'], vars);
  assert.equal(copyWidthPx, 32);

  const copyOverlayBlocks = [...siteCopy.matchAll(/\.site-code-copy-overlay\s*\{([^}]*)\}/g)].map(
    (m) => m[1]
  );
  const rightBlock = copyOverlayBlocks.find((body) => /right\s*:/.test(body));
  assert.ok(rightBlock, 'Missing .site-code-copy-overlay right rule');
  const copyRightExpr = /right\s*:\s*([^;]+);/.exec(rightBlock)[1].trim();
  const copyRightOffsetPx = evaluateCssLength(copyRightExpr, vars);

  // Measurable invariant: Copy right edge is left of track left edge by at least 0.5rem (8px).
  // Track spans [right:0, right:10px]; thumb inside p-px+border-l sits at right:1px..8px.
  const copyToTrackGapPx = copyRightOffsetPx - trackWidthPx;
  assert.ok(
    copyToTrackGapPx >= 8,
    `Expected >=8px Copy-to-track clearance, got ${copyToTrackGapPx}px`
  );
  assert.ok(copyRightOffsetPx >= 8, 'Copy clears thumb cross-axis as well');

  // Code text right padding must leave Copy width + left offset clear of the last syntax glyph.
  const preBlock = [...codeSurfaces.matchAll(/\.proto-previewer__code\s*\{([^}]*)\}/g)]
    .map((m) => m[1])
    .find((body) => body.includes('padding-inline-end: calc('));
  assert.ok(preBlock, 'Missing .proto-previewer__code padding-inline-end rule');
  const paddingExpr = /padding-inline-end\s*:\s*([^;]+);/.exec(preBlock)[1].trim();
  const codePaddingEndPx = evaluateCssLength(paddingExpr, vars);
  assert.ok(
    codePaddingEndPx >= copyRightOffsetPx + copyWidthPx,
    `Code text padding ${codePaddingEndPx}px must exceed Copy left extent ${copyRightOffsetPx + copyWidthPx}px`
  );

  // Negative control: the pre-fix offset (0.375rem = 6px) must FAIL the clearance invariant,
  // proving this test discriminates the collision from the fix.
  const legacyOffsetPx = evaluateCssLength('0.375rem', vars);
  assert.ok(legacyOffsetPx - trackWidthPx < 0, 'Pre-fix offset overlaps the scrollbar track');

  // Static/narrow layouts keep Copy out of the scroll viewport and keep compact padding.
  assert.match(
    siteCopy,
    /@container code-panel \(max-width: 14rem\)\s*\{[\s\S]*?\.site-code-copy-overlay\s*\{[^}]*position:\s*static/
  );
  assert.match(
    codePanel,
    /\[data-code-collapsible='false'\]\s*\.site-code-copy-overlay\s*\{[^}]*position:\s*static/
  );
  assert.match(
    codePanel,
    /\[data-code-collapsible='false'\]\s*\.proto-previewer__code\s*\{[^}]*padding-inline-end:\s*1rem/
  );

  // Narrow (<=640px) layout invariant: concept cards anchor to viewport margins
  // (fixed left/right offsets) and CodeExample clips stray inline overflow so a
  // chip near the right edge cannot push the page's scrollWidth past innerWidth.
  const globalCss = readFileSync(path.join(root, 'apps/www/src/styles/global.css'), 'utf8');
  const narrowBlocks = [
    ...globalCss.matchAll(/@media\s*\(max-width:\s*640px\)\s*\{([\s\S]*?)\n\}/g),
  ];
  const narrowBlock = narrowBlocks.find((m) => m[1].includes('.proto-concept__card'));
  assert.ok(
    narrowBlock,
    'Missing @media (max-width: 640px) block for .proto-concept__card in global.css'
  );
  const narrowCss = narrowBlock[1];
  const cardNarrow = /\.proto-concept__card\s*\{([^}]*)\}/.exec(narrowCss);
  assert.ok(cardNarrow, 'Missing narrow .proto-concept__card rule');
  const cleanDecls = cardNarrow[1]
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  const declValue = (prop) => {
    const found = cleanDecls.find((d) => d.startsWith(`${prop}:`));
    assert.ok(found, `Missing ${prop} declaration in narrow .proto-concept__card`);
    return found.slice(prop.length + 1).trim();
  };
  assert.equal(declValue('position'), 'fixed');
  const cardLeftPx = evaluateCssLength(declValue('left'), vars);
  const cardRightPx = evaluateCssLength(declValue('right'), vars);
  assert.equal(cardLeftPx, 16);
  assert.equal(cardRightPx, 16);
  for (const viewportPx of [320, 375, 390, 640]) {
    const cardRightEdge = viewportPx - cardRightPx;
    assert.ok(
      cardRightEdge <= viewportPx - 16,
      `Card must stay inside viewport at ${viewportPx}px`
    );
  }
  assert.match(narrowCss, /\[data-code-example\]\s*\{[^}]*overflow-x:\s*clip/);
  // Negative control: legacy left:0 anchored 18rem (288px) card at triggerLeft=174px overflows 390px.
  // Trigger x=174px and resulting 462px card right edge / document scrollWidth were measured
  // in real Chrome at a 390px viewport on /zh-cn/ui-libraries/shadcn/select/ before the fix.
  const legacyCardWidthPx = evaluateCssLength('18rem', vars);
  const legacyTriggerLeftPx = 174;
  const legacyViewportPx = 390;
  assert.equal(legacyCardWidthPx, 288);
  assert.ok(
    legacyTriggerLeftPx + legacyCardWidthPx > legacyViewportPx,
    `Legacy narrow card right edge ${legacyTriggerLeftPx + legacyCardWidthPx}px must overflow ${legacyViewportPx}px viewport`
  );
  assert.equal(legacyTriggerLeftPx + legacyCardWidthPx, 462);
  // Fixed rule separates cleanly: its right edge is viewport - rightMargin regardless of trigger x.
  assert.ok(legacyViewportPx - cardRightPx <= legacyViewportPx - 16);
});

test('public docs never emit unpublished @0.4.0-alpha.0 install/alignment specs and keep README/Quick Start prose aligned with 0.3.0 CLI commands', () => {
  const checkedFiles = [
    path.join(root, 'README.md'),
    path.join(root, 'README.zh-CN.md'),
    ...walk(docsRoot, (n) => n.endsWith('.mdx') || n.endsWith('.md')),
  ];
  for (const file of checkedFiles) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const text = readFileSync(file, 'utf8');
    assert.equal(
      /@proto\.ui\/[a-z0-9-]+@0\.4\.0-alpha\.0/.test(text),
      false,
      `${rel} must not emit unpublished @0.4.0-alpha.0 npm install specs`
    );
    assert.equal(
      /(?:aligned at|对齐到)\s*`?0\.4\.0-alpha\.0`?/.test(text),
      false,
      `${rel} must not instruct aligning npm dependencies to unpublished 0.4.0-alpha.0`
    );
  }
  const readmeEn = readFileSync(path.join(root, 'README.md'), 'utf8');
  const readmeZh = readFileSync(path.join(root, 'README.zh-CN.md'), 'utf8');
  const qsEn = readFileSync(path.join(docsRoot, 'en/start-here/quick-start.mdx'), 'utf8');
  const qsZh = readFileSync(path.join(docsRoot, 'zh-cn/start-here/quick-start.mdx'), 'utf8');
  assert.match(readmeEn, /published `0\.3\.0` npm packages/);
  assert.match(readmeZh, /npm 已发布的 `0\.3\.0` 版本/);
  assert.match(qsEn, /runnable npm CLI commands below use published 0\.3\.0 packages/);
  assert.match(qsZh, /下方可执行 npm CLI 命令暂使用已发布的 0\.3\.0 包/);
});
