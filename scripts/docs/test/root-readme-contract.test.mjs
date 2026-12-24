import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';
import ts from 'typescript';
import { parse as parseYaml } from 'yaml';
import * as generator from '../generate-readme-package-table.mjs';
import { findStaleReleaseClaims } from '../check-public-docs.mjs';
import { publicDocPolicy } from '../public-doc-policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const GENERATOR_PATH = path.join(ROOT, 'scripts/docs/generate-readme-package-table.mjs');
const COMPILER_CLI_REL = 'packages/compiler/src/cli-entry.mjs';
const COMPILER_CLI_PATH = path.join(ROOT, COMPILER_CLI_REL);
const BEGIN_MARKER = '<!-- BEGIN GENERATED PACKAGE TABLE -->';
const END_MARKER = '<!-- END GENERATED PACKAGE TABLE -->';

const EXPECTED_HEADINGS = {
  en: [
    'Introduction',
    '30-second install',
    'React example',
    'Vue example',
    'Web Components example',
    'CLI example',
    'Supported',
    'Limitations',
    'Package navigation',
    'Contributing',
  ],
  zh: [
    '介绍',
    '30 秒安装',
    'React 示例',
    'Vue 示例',
    'Web Components 示例',
    'CLI 示例',
    '已支持',
    '限制',
    'Package 导航',
    '贡献',
  ],
};

const BANNED_PATTERNS = [
  { label: 'internal/records path', regex: /internal\/records/ },
  { label: 'internal/contracts path', regex: /internal\/contracts/ },
  { label: 'codename Finf', regex: /\bFinf\b/i },
  { label: 'codename Poppy', regex: /\bPoppy\b/i },
  { label: 'codename waveN', regex: /\bwave\d+\b/i },
  { label: 'codename shadow-s4', regex: /\bshadow-s4\b/i },
  { label: 'codename shenko', regex: /\bshenko\b/i },
  { label: 'sandbox error socket EPERM', regex: /socket\s+EPERM/i },
  { label: 'testing jargon synthetic-DOM', regex: /synthetic[-\s]DOM/i },
  {
    label: 'local machine path',
    regex: /(?:^|[\s(`'"])(\/(?:tmp|home|Users|tank)\/[A-Za-z0-9._/-]+)/m,
  },
];

function readReadme(name) {
  return fs.readFileSync(path.join(ROOT, name), 'utf8');
}

function parseSections(text) {
  const headingRegex = /^## (?!#)(.+)$/gm;
  const matches = [...text.matchAll(headingRegex)];
  const headings = matches.map((m) => m[1].trim());
  const bodies = matches.map((m, index) => {
    const start = m.index + m[0].length;
    const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
    return text.slice(start, end);
  });
  const allDoubleHashLines = text.split('\n').filter((line) => /^##\s/.test(line)).length;
  return { headings, bodies, allDoubleHashLines };
}

function extractFences(body) {
  const fences = [];
  const fenceRegex = /^```([^\n`]*)\n([\s\S]*?)^```[ \t]*$/gm;
  for (const match of body.matchAll(fenceRegex)) {
    const info = match[1].trim();
    const lang = info.split(/\s+/)[0] ?? '';
    fences.push({ lang, code: match[2] });
  }
  return fences;
}

function fencesByLang(body, lang) {
  return extractFences(body).filter((fence) => fence.lang === lang);
}

function extractMarkedBlock(text) {
  const beginCount = text.split(BEGIN_MARKER).length - 1;
  const endCount = text.split(END_MARKER).length - 1;
  assert.equal(beginCount, 1, `expected exactly one ${BEGIN_MARKER}`);
  assert.equal(endCount, 1, `expected exactly one ${END_MARKER}`);
  const start = text.indexOf(BEGIN_MARKER) + BEGIN_MARKER.length;
  const end = text.indexOf(END_MARKER);
  assert.ok(start < end);
  return text.slice(start, end);
}

function makeTempDir(t, prefix) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dir), false, `temp dir must be removed after cleanup: ${dir}`);
  });
  return dir;
}

function formatDiagnostics(diagnostics) {
  return diagnostics
    .map((d) => {
      const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      if (!d.file || d.start === undefined) return `TS${d.code}: ${message}`;
      const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
      return `${path.basename(d.file.fileName)}:${line + 1}:${character + 1} TS${d.code}: ${message}`;
    })
    .join('\n');
}

function barePackageRoot(specifier) {
  if (specifier.startsWith('node:') || specifier.startsWith('.')) return null;
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function importedPackageNames(code, fileName) {
  const sourceFile = ts.createSourceFile(
    fileName,
    code,
    ts.ScriptTarget.ES2024,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const names = new Set();
  sourceFile.forEachChild(function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const root = barePackageRoot(node.moduleSpecifier.text);
      if (root) names.add(root);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const root = barePackageRoot(node.arguments[0].text);
      if (root) names.add(root);
    }
    ts.forEachChild(node, visit);
  });
  return [...names].sort();
}

function declaredInAnyManifest(manifests, packageName) {
  for (const manifest of manifests) {
    for (const field of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ]) {
      if (Object.hasOwn(manifest[field] ?? {}, packageName)) return true;
    }
  }
  return false;
}

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

function findActiveStableVersion() {
  const dir = path.join(ROOT, 'spec/versions');
  const versions = [];
  for (const file of fs.readdirSync(dir)) {
    if (!/\.ya?ml$/.test(file)) continue;
    const entity = parseYaml(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (
      entity?.type === 'version' &&
      entity.status === 'active' &&
      entity.release?.channel === 'stable' &&
      !/\d+\.\d+\.\d+-/.test(entity.release.version)
    ) {
      versions.push(entity.release.version);
    }
  }
  assert.ok(versions.length > 0, 'expected an active stable version entity under spec/versions');
  versions.sort((a, b) => {
    const na = a.split('.').map(Number);
    const nb = b.split('.').map(Number);
    for (let i = 0; i < 3; i += 1) if (na[i] !== nb[i]) return na[i] - nb[i];
    return 0;
  });
  return versions.at(-1);
}

function resolveHostTypePaths(baseOptions) {
  const cleanOptions = { ...baseOptions, paths: undefined };
  const containingFiles = {
    react: path.join(ROOT, 'packages/adapters/react/src/index.ts'),
    'react/jsx-runtime': path.join(ROOT, 'packages/adapters/react/src/index.ts'),
    'react-dom': path.join(ROOT, 'packages/adapters/react/src/index.ts'),
    'react-dom/client': path.join(ROOT, 'packages/adapters/react/src/index.ts'),
    vue: path.join(ROOT, 'packages/adapters/vue/src/index.ts'),
  };
  const extraPaths = {};
  for (const [specifier, containingFile] of Object.entries(containingFiles)) {
    const resolution = ts.resolveModuleName(
      specifier,
      containingFile,
      cleanOptions,
      ts.sys
    ).resolvedModule;
    assert.ok(resolution, `expected TypeScript to resolve host module ${specifier}`);
    extraPaths[specifier] = [resolution.resolvedFileName];
  }
  return extraPaths;
}

function spawnCollect(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

test('root READMEs have exactly ten ordered sections with matching bilingual structure', () => {
  const en = readReadme('README.md');
  const zh = readReadme('README.zh-CN.md');
  const enSections = parseSections(en);
  const zhSections = parseSections(zh);

  assert.equal(enSections.allDoubleHashLines, 10, 'README.md must have exactly 10 ## lines');
  assert.equal(zhSections.allDoubleHashLines, 10, 'README.zh-CN.md must have exactly 10 ## lines');
  assert.deepEqual(enSections.headings, EXPECTED_HEADINGS.en);
  assert.deepEqual(zhSections.headings, EXPECTED_HEADINGS.zh);
  assert.equal(enSections.headings.length, zhSections.headings.length);
  assert.match(en, /^# Proto UI$/m);
  assert.match(zh, /^# Proto UI$/m);

  // Sections 3, 4, 5 (indices 2, 3, 4) expose unambiguous TypeScript code blocks.
  const reactEn = fencesByLang(enSections.bodies[2], 'tsx');
  const reactZh = fencesByLang(zhSections.bodies[2], 'tsx');
  assert.equal(reactEn.length, 1);
  assert.equal(reactZh.length, 1);
  assert.equal(extractFences(enSections.bodies[2]).length, 1);
  assert.equal(extractFences(zhSections.bodies[2]).length, 1);

  const vueEn = fencesByLang(enSections.bodies[3], 'ts');
  const vueZh = fencesByLang(zhSections.bodies[3], 'ts');
  assert.equal(vueEn.length, 1);
  assert.equal(vueZh.length, 1);
  assert.equal(extractFences(enSections.bodies[3]).length, 1);
  assert.equal(extractFences(zhSections.bodies[3]).length, 1);

  const wcEn = fencesByLang(enSections.bodies[4], 'ts');
  const wcZh = fencesByLang(zhSections.bodies[4], 'ts');
  assert.equal(wcEn.length, 1);
  assert.equal(wcZh.length, 1);
  assert.equal(fencesByLang(enSections.bodies[4], 'html').length, 1);
  assert.equal(fencesByLang(zhSections.bodies[4], 'html').length, 1);

  // CLI sections (index 5) execute identical shell commands in both languages.
  const cliEn = fencesByLang(enSections.bodies[5], 'sh');
  const cliZh = fencesByLang(zhSections.bodies[5], 'sh');
  assert.equal(cliEn.length, 1);
  assert.equal(cliZh.length, 1);
  const shellCommands = (code) =>
    code
      .split('\n')
      .filter((line) => line.startsWith('node ') || line.startsWith('mkdir '))
      .map((line) => line.trim());
  assert.deepEqual(shellCommands(cliEn[0].code), shellCommands(cliZh[0].code));
});

test('root READMEs exclude internal paths/codenames, stale versions, and hand-written package counts', () => {
  const packages = generator.collectWorkspacePackages(ROOT);
  assert.ok(packages.length > 0, 'workspace package list must be non-empty');
  assert.ok(
    Object.keys(generator).length <= 4 && Object.keys(generator).length >= 2,
    `generator exports must be <=4 (got ${Object.keys(generator).length})`
  );

  const workspaceVersion = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
  const stableVersion = findActiveStableVersion();

  for (const [file, langKey, langArg] of [
    ['README.md', 'en', 'en'],
    ['README.zh-CN.md', 'zh', 'zh-CN'],
  ]) {
    const text = readReadme(file);
    for (const rule of BANNED_PATTERNS) {
      assert.equal(rule.regex.test(text), false, `${file} must not contain ${rule.label}`);
    }
    assert.equal(/0\.4\.0-draft/.test(text), false, `${file} must not hardcode draft versions`);

    // Every @proto.ui/<pkg>@X.Y.Z install spec must match the active stable npm version.
    for (const match of text.matchAll(/@proto\.ui\/[a-z0-9-]+@(\d+\.\d+\.\d+(?:-[0-9a-z.]+)?)/g)) {
      assert.equal(
        match[1],
        stableVersion,
        `${file}: install spec ${match[0]} must match active stable ${stableVersion}`
      );
    }
    assert.equal(
      /@proto\.ui\/[a-z0-9-]+@0\.4\./.test(text),
      false,
      `${file} must not emit unpublished 0.4 install specs`
    );

    // Every 0.4 prerelease string anywhere in the README must equal the workspace VERSION.
    for (const match of text.matchAll(/\b0\.4\.\d+-[0-9A-Za-z.-]+\b/g)) {
      assert.equal(
        match[0],
        workspaceVersion,
        `${file} prerelease version must match VERSION file`
      );
    }

    // Generator --check via real subprocess and generated block structure.
    const checkRun = spawnSync(process.execPath, [GENERATOR_PATH, '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(
      checkRun.status,
      0,
      `generator --check failed for ${file}:\n${checkRun.stdout}\n${checkRun.stderr}`
    );

    const block = extractMarkedBlock(text);
    const expectedTable = generator.renderPackageTable(langArg, packages);
    const parseRowCells = (line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim());
    const rows = block.split('\n').filter((line) => line.startsWith('| [`'));
    const expectedRows = expectedTable.split('\n').filter((line) => line.startsWith('| [`'));
    assert.equal(rows.length, packages.length, `${file} table row count must equal package count`);
    assert.deepEqual(
      rows.map(parseRowCells),
      expectedRows.map(parseRowCells),
      `${file} marked block rows must match renderPackageTable output semantically`
    );
    const expectedSummaryPattern =
      langKey === 'en'
        ? new RegExp(`Total workspace packages: \\*\\*${packages.length}\\*\\*`)
        : new RegExp(`工作区 package 总数：\\*\\*${packages.length}\\*\\*`);
    assert.match(block, expectedSummaryPattern);
    assert.equal(
      text.split('Total workspace packages:').length -
        1 +
        (text.split('工作区 package 总数：').length - 1),
      1,
      `${file} must state workspace package total only inside the generated block`
    );

    // Verify each row's version and status directly against package.json on disk.
    for (const pkg of packages) {
      const manifest = readJson(`${pkg.relDir}/package.json`);
      const expectedVersion = manifest.version ? `\`${manifest.version}\`` : '—';
      const expectedStatus = manifest.private === true ? 'private' : 'public';
      const linkTarget = pkg.linkPath;
      assert.equal(
        linkTarget,
        pkg.relDir,
        `${pkg.name} must link to its relative package directory`
      );
      assert.ok(
        fs.existsSync(path.join(ROOT, linkTarget)),
        `link target must exist: ${linkTarget}`
      );
      const expectedCells = [
        `[\`${pkg.name}\`](${linkTarget})`,
        expectedVersion,
        pkg.description,
        expectedStatus,
      ];
      const row = rows.find((line) => line.includes(`](${linkTarget})`));
      assert.ok(row, `${file} table has a row linking to ${linkTarget}`);
      assert.deepEqual(parseRowCells(row), expectedCells, `${file} row mismatch for ${pkg.name}`);
    }

    // Live public-docs stale prerelease release-claim rule applied to the whole file.
    const staleErrors = findStaleReleaseClaims({
      file,
      text,
      currentVersion: stableVersion,
      currentReleaseCandidate: workspaceVersion,
      governedSource: 'spec/versions (test)',
      archived: false,
      pendingMarkers: publicDocPolicy.release.pendingMarkers,
    });
    assert.deepEqual(staleErrors, []);
  }

  // Deterministic ordering of collected workspace packages.
  const names = packages.map((pkg) => pkg.name);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  );

  // Compiler GPUI toolchain boundary line referenced by README Limitations must still exist.
  const compatDoc = fs.readFileSync(
    path.join(ROOT, 'packages/compiler/docs/compatibility-and-migration.md'),
    'utf8'
  );
  assert.ok(
    /Emitting `\.rs` needs only Node; compiling needs Rust.*`gpui` crate/.test(compatDoc),
    'compatibility-and-migration.md must still state the .rs emission (Node-only) vs Rust+gpui crate build boundary'
  );
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const text = readReadme(file);
    assert.ok(
      text.includes('compatibility-and-migration.md'),
      `${file} must link to compatibility-and-migration.md`
    );
  }

  // Section 1 target-tier table must match live COMPILER_STATUS from --status.
  const statusRun = spawnSync(process.execPath, [COMPILER_CLI_PATH, '--status'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(statusRun.status, 0, statusRun.stderr);
  const liveStatus = JSON.parse(statusRun.stdout);
  for (const [file] of [['README.md'], ['README.zh-CN.md']]) {
    const sectionOne = parseSections(readReadme(file)).bodies[0];
    const targetRows = sectionOne.split('\n').filter((line) => /^\| `[a-z0-9-]+` \|/.test(line));
    const tiers = {};
    for (const row of targetRows) {
      const cells = row
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      const target = cells[0].replace(/`/g, '');
      const tierCell = cells[2];
      tiers[target] = tierCell.includes('`probe`')
        ? 'probe'
        : tierCell.includes('`partial`')
          ? 'partial'
          : 'other';
    }
    assert.deepEqual(
      tiers,
      liveStatus.targets,
      `${file} section 1 target tiers must match COMPILER_STATUS`
    );
  }
});

test('generator renderPackageTable computes counts from input arrays, and Prettier agrees with --check', async () => {
  const packages = generator.collectWorkspacePackages(ROOT);
  const sample = packages.slice(0, 3);
  const renderedEn = generator.renderPackageTable('en', sample);
  const renderedZh = generator.renderPackageTable('zh-CN', sample);
  assert.match(renderedEn, /Total workspace packages: \*\*3\*\*/);
  assert.match(renderedZh, /工作区 package 总数：\*\*3\*\*/);
  assert.equal(renderedEn.split('\n').filter((l) => l.startsWith('| [`')).length, 3);

  for (const file of ['README.md', 'README.zh-CN.md']) {
    const abs = path.join(ROOT, file);
    const config = (await prettier.resolveConfig(abs)) ?? {};
    const text = fs.readFileSync(abs, 'utf8');
    const formatted = await prettier.format(text, { ...config, parser: 'markdown' });
    assert.equal(
      extractMarkedBlock(formatted),
      extractMarkedBlock(text),
      `${file} marked block must be unchanged by full-document Prettier formatting`
    );
  }

  const checkRun = spawnSync(process.execPath, [GENERATOR_PATH, '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(checkRun.status, 0, checkRun.stderr);
});

test('examples import only packages declared in workspace manifests and install commands', () => {
  const workspacePackages = generator.collectWorkspacePackages(ROOT);
  const workspaceNames = new Set(workspacePackages.map((pkg) => pkg.name));
  const manifestsByName = new Map(
    workspacePackages.map((pkg) => [pkg.name, readJson(`${pkg.relDir}/package.json`)])
  );
  const enSections = parseSections(readReadme('README.md')).bodies;
  const zhSections = parseSections(readReadme('README.zh-CN.md')).bodies;
  const installSpecs = new Set(
    [...fencesByLang(enSections[1], 'sh'), ...fencesByLang(zhSections[1], 'sh')]
      .flatMap((f) => f.code.split('\n'))
      .filter((line) => line.trim().startsWith('pnpm add '))
      .flatMap((line) => line.trim().split(/\s+/).slice(2))
      .filter((token) => token.startsWith('@proto.ui/'))
  );
  assert.ok(installSpecs.size >= 5, 'install section must document the example @proto.ui packages');

  const adapterManifests = {
    react: readJson('packages/adapters/react/package.json'),
    vue: readJson('packages/adapters/vue/package.json'),
    compiler: readJson('packages/compiler/package.json'),
  };
  const rootManifest = readJson('package.json');

  const cases = [
    { name: 'React', section: 2, lang: 'tsx', hostManifest: adapterManifests.react },
    { name: 'Vue', section: 3, lang: 'ts', hostManifest: adapterManifests.vue },
    { name: 'Web Components', section: 4, lang: 'ts', hostManifest: adapterManifests.compiler },
  ];
  for (const { name, section, lang, hostManifest } of cases) {
    for (const body of [enSections[section], zhSections[section]]) {
      const fences = fencesByLang(body, lang);
      assert.equal(fences.length, 1, `${name} section must have one ${lang} block`);
      const imported = importedPackageNames(fences[0].code, `example.${lang}`);
      assert.ok(imported.length >= 2, `${name} example must import real packages`);
      for (const pkgName of imported) {
        if (pkgName.startsWith('@proto.ui/')) {
          assert.ok(workspaceNames.has(pkgName), `${pkgName} must exist in workspace packages`);
          const manifest = manifestsByName.get(pkgName);
          assert.notEqual(
            manifest.private,
            true,
            `${pkgName} is private but imported in consumer example`
          );
          assert.ok(
            [...installSpecs].some((spec) => spec === pkgName || spec.startsWith(`${pkgName}@`)),
            `${pkgName} imported by ${name} example must be listed in the 30-second install commands`
          );
        } else {
          assert.ok(
            declaredInAnyManifest([hostManifest, rootManifest], pkgName),
            `external import ${pkgName} in ${name} example must be declared in adapter or root manifest`
          );
        }
      }
    }
  }
});

test('React, Vue, and Web Components examples typecheck with zero snippet diagnostics via ts.createProgram', (t) => {
  const startedAt = performance.now();
  const enSections = parseSections(readReadme('README.md')).bodies;
  const zhSections = parseSections(readReadme('README.zh-CN.md')).bodies;
  const tmp = makeTempDir(t, 'proto-ui-readme-ts-');
  const snippetFiles = [];

  try {
    const specs = [
      { key: 'react', index: 2, lang: 'tsx' },
      { key: 'vue', index: 3, lang: 'ts' },
      { key: 'wc', index: 4, lang: 'ts' },
    ];
    for (const [localeLabel, bodies] of [
      ['en', enSections],
      ['zh', zhSections],
    ]) {
      for (const spec of specs) {
        const code = fencesByLang(bodies[spec.index], spec.lang)[0].code;
        const fileName = path.join(tmp, `${localeLabel}-${spec.key}.${spec.lang}`);
        fs.writeFileSync(fileName, code, 'utf8');
        snippetFiles.push(fileName);
      }

      // WC HTML usage block tag must match registerAs and document.createElement in the TS block.
      const wcTs = fencesByLang(bodies[4], 'ts')[0].code;
      const wcHtml = fencesByLang(bodies[4], 'html')[0].code;
      const registerMatch = /registerAs:\s*'([^']+)'/.exec(wcTs);
      assert.ok(registerMatch, 'WC example must declare registerAs tag');
      const tag = registerMatch[1];
      assert.ok(
        wcTs.includes(`document.createElement('${tag}')`),
        'WC createElement tag must match registerAs'
      );
      assert.ok(wcHtml.includes(`<${tag}`), 'WC HTML block tag must match registerAs');
    }

    const configPath = path.join(ROOT, 'tsconfig.json');
    const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
    assert.equal(configFile.error, undefined);
    const parsed = ts.parseJsonConfigFileContent(
      configFile.config,
      ts.sys,
      ROOT,
      undefined,
      configPath
    );
    assert.deepEqual(parsed.errors, [], formatDiagnostics(parsed.errors));

    const options = {
      ...parsed.options,
      baseUrl: ROOT,
      paths: {
        ...parsed.options.paths,
        ...resolveHostTypePaths({ ...parsed.options, baseUrl: ROOT }),
      },
      noEmit: true,
      skipLibCheck: true,
      strict: true,
    };
    assert.equal(options.jsx, ts.JsxEmit.ReactJSX);
    assert.equal(options.strict, true);

    const programStart = performance.now();
    const program = ts.createProgram({ rootNames: snippetFiles, options });
    const programReady = performance.now();
    const allDiagnostics = ts.getPreEmitDiagnostics(program);
    const diagDone = performance.now();

    const snippetSet = new Set(snippetFiles);
    const snippetDiagnostics = allDiagnostics.filter(
      (d) => d.file && snippetSet.has(d.file.fileName)
    );
    const moduleAndSyntaxDiagnostics = allDiagnostics.filter(
      (d) => [2307, 2305, 2306].includes(d.code) || d.code < 2000
    );
    const nonLibSourceDiagnostics = allDiagnostics.filter(
      (d) => d.file && !d.file.fileName.endsWith('.d.ts')
    );

    t.diagnostic(
      `typechecked ${snippetFiles.length} extracted snippets: snippetDiagnostics=${snippetDiagnostics.length}, moduleOrSyntaxDiagnostics=${moduleAndSyntaxDiagnostics.length}, nonLibSourceDiagnostics=${nonLibSourceDiagnostics.length}, totalDiagnostics=${allDiagnostics.length}; createProgram=${Math.round(programReady - programStart)}ms, getPreEmitDiagnostics=${Math.round(diagDone - programReady)}ms`
    );

    assert.equal(
      snippetDiagnostics.length,
      0,
      `snippet files must have zero TypeScript diagnostics:\n${formatDiagnostics(snippetDiagnostics)}`
    );
    assert.equal(
      moduleAndSyntaxDiagnostics.length,
      0,
      `module-resolution and syntax diagnostics must be zero:\n${formatDiagnostics(moduleAndSyntaxDiagnostics)}`
    );
    assert.equal(
      nonLibSourceDiagnostics.length,
      0,
      `workspace TypeScript source pulled in by snippets must have zero diagnostics:\n${formatDiagnostics(nonLibSourceDiagnostics)}`
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    assert.equal(fs.existsSync(tmp), false, `temp snippet dir must be removed: ${tmp}`);
  }
  t.diagnostic(
    `TS example verification completed in ${Math.round(performance.now() - startedAt)}ms`
  );
});

test('CLI examples execute for real in temp directories with matching flags, outputs, and exit codes', async (t) => {
  assert.ok(fs.existsSync(COMPILER_CLI_PATH), `${COMPILER_CLI_REL} must exist`);
  // Also verify published @proto.ui/cli manifest bin entry exists on disk.
  const cliPkg = readJson('packages/cli/package.json');
  assert.equal(cliPkg.private, false);
  assert.ok(cliPkg.bin && typeof cliPkg.bin['proto-ui'] === 'string');
  assert.ok(fs.existsSync(path.join(ROOT, 'packages/cli', cliPkg.bin['proto-ui'])));

  // Run real CLI help and status entry points directly with Node 24.
  const helpRun = spawnSync(process.execPath, [COMPILER_CLI_PATH, '--help'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(helpRun.status, 0, helpRun.stderr);
  for (const token of ['compile', 'lint', '--status', '--help']) {
    assert.ok(helpRun.stdout.includes(token), `--help must document ${token}`);
  }
  const compileHelp = spawnSync(
    process.execPath,
    ['--import', 'tsx', COMPILER_CLI_PATH, 'compile', '--help'],
    { cwd: ROOT, encoding: 'utf8' }
  );
  assert.equal(compileHelp.status, 0, compileHelp.stderr);

  const statusRun = spawnSync(process.execPath, [COMPILER_CLI_PATH, '--status'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(statusRun.status, 0, statusRun.stderr);
  const liveStatus = JSON.parse(statusRun.stdout);
  assert.equal(liveStatus.targets.react, 'partial');
  assert.equal(liveStatus.targets.flutter, 'probe');

  const enBody = parseSections(readReadme('README.md')).bodies[5];
  const zhBody = parseSections(readReadme('README.zh-CN.md')).bodies[5];
  const cases = [
    { label: 'en', body: enBody },
    { label: 'zh', body: zhBody },
  ];

  await Promise.all(
    cases.map(({ label, body }) =>
      (async () => {
        const shBlocks = fencesByLang(body, 'sh');
        assert.equal(shBlocks.length, 1);
        const script = shBlocks[0].code;
        assert.match(body, /probe/i, `${label} CLI section must label probe targets`);

        // Check subcommands, flags, and targets against real CLI help and COMPILER_STATUS.
        const commandLines = script
          .split('\n')
          .filter((line) => line.startsWith('node '))
          .map((line) => line.trim());
        assert.ok(commandLines.length >= 3, 'CLI example must run --status and compile commands');
        for (const line of commandLines) {
          const tokens = line.split(/\s+/);
          assert.equal(tokens[0], 'node');
          const scriptIndex = tokens.indexOf(COMPILER_CLI_REL);
          assert.ok(scriptIndex > 0, `command must invoke ${COMPILER_CLI_REL}: ${line}`);
          const argsAfterScript = tokens.slice(scriptIndex + 1);
          if (argsAfterScript[0] === '--status') continue;
          assert.equal(argsAfterScript[0], 'compile', `unexpected subcommand: ${line}`);
          for (let i = 1; i < argsAfterScript.length; i += 1) {
            const arg = argsAfterScript[i];
            if (arg.startsWith('--')) {
              assert.ok(
                compileHelp.stdout.includes(arg),
                `flag ${arg} must be documented by real 'compile --help'`
              );
            }
          }
          const targetIndex = tokens.indexOf('--target');
          assert.ok(targetIndex > 0 && tokens[targetIndex + 1], 'compile command needs --target');
          const target = tokens[targetIndex + 1];
          assert.ok(
            Object.hasOwn(liveStatus.targets, target),
            `--target ${target} must be a COMPILER_STATUS target`
          );
        }

        const tmp = makeTempDir(t, `proto-ui-readme-cli-${label}-`);
        try {
          // Make workspace devDependencies (tsx) resolvable from the temp cwd, exactly as
          // node_modules resolution works when the snippet runs from the repository root.
          fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');
          // Only substitute the repository-relative entry script with its absolute path so
          // commands execute from a temp cwd; subcommands, flags, values, heredoc input, and
          // --out paths run verbatim from the README block.
          const runnableScript = script.split(COMPILER_CLI_REL).join(COMPILER_CLI_PATH);
          const scriptPath = path.join(tmp, 'run-example.sh');
          fs.writeFileSync(scriptPath, `${runnableScript}\n`, 'utf8');

          const result = await spawnCollect('/bin/sh', [scriptPath], {
            cwd: tmp,
            timeout: 60_000,
            env: {
              ...process.env,
              PATH: `${path.dirname(process.execPath)}:${process.env.PATH ?? ''}`,
              TSX_TSCONFIG_PATH: path.join(ROOT, 'tsconfig.json'),
            },
          });
          assert.equal(
            result.code,
            0,
            `CLI example (${label}) failed with signal=${result.signal}:\n${result.stdout}\n${result.stderr}`
          );
          const emittedStatus = JSON.parse(result.stdout.trim());
          assert.deepEqual(
            emittedStatus,
            liveStatus,
            `${label} --status output must equal COMPILER_STATUS`
          );

          // Every --out file named in README must have been written and be non-empty with expected host shape.
          const outPaths = [];
          for (const line of commandLines) {
            const tokens = line.split(/\s+/);
            const scriptPos = tokens.indexOf(COMPILER_CLI_REL);
            if (tokens[scriptPos + 1] !== 'compile') continue;
            const outIdx = tokens.indexOf('--out');
            assert.ok(outIdx > 0 && tokens[outIdx + 1], `compile line must specify --out: ${line}`);
            const outRel = tokens[outIdx + 1];
            const target = tokens[tokens.indexOf('--target') + 1];
            outPaths.push({ outRel, target });
          }
          assert.ok(outPaths.length >= 2, 'at least two compile outputs expected');
          for (const { outRel, target } of outPaths) {
            const absOut = path.resolve(tmp, outRel);
            assert.ok(absOut.startsWith(`${tmp}${path.sep}`), '--out must stay inside temp cwd');
            assert.ok(fs.existsSync(absOut), `expected CLI output file to exist: ${outRel}`);
            const stat = fs.statSync(absOut);
            assert.ok(stat.size > 0, `expected CLI output file to be non-empty: ${outRel}`);
            const content = fs.readFileSync(absOut, 'utf8');
            assert.ok(content.includes('DemoButton'), `${outRel} must export/declare DemoButton`);
            if (target === 'web-components') {
              assert.ok(
                content.includes('extends HTMLElement'),
                'WC output must extend HTMLElement'
              );
            }
            if (target === 'react') {
              assert.ok(content.includes('export'), 'React output must export component');
            }
          }

          // Verify documented usage-error exit code 64 with a real negative control run.
          const negativeScript = [
            'set +e',
            `node --import tsx "${COMPILER_CLI_PATH}" compile button.proto.ts --target react --out dist/should_not_exist.ts --bogus-flag > neg.stdout 2> neg.stderr`,
            'code=$?',
            'echo "NEGATIVE_EXIT=$code"',
            'test -e dist/should_not_exist.ts && echo "UNEXPECTED_OUTPUT" || true',
          ].join('\n');
          fs.writeFileSync(path.join(tmp, 'negative.sh'), negativeScript, 'utf8');
          const neg = await spawnCollect('/bin/sh', [path.join(tmp, 'negative.sh')], {
            cwd: tmp,
            timeout: 30_000,
            env: {
              ...process.env,
              PATH: `${path.dirname(process.execPath)}:${process.env.PATH ?? ''}`,
              TSX_TSCONFIG_PATH: path.join(ROOT, 'tsconfig.json'),
            },
          });
          assert.equal(neg.code, 0, neg.stderr);
          assert.match(
            neg.stdout,
            /NEGATIVE_EXIT=64\b/,
            `expected exit 64 for bad CLI flag:\n${neg.stdout}\n${neg.stderr}`
          );
          assert.doesNotMatch(neg.stdout, /UNEXPECTED_OUTPUT/);
          assert.ok(!fs.existsSync(path.join(tmp, 'dist/should_not_exist.ts')));
          assert.match(body, /\b64\b/, `${label} CLI section must document exit code 64`);
        } finally {
          fs.rmSync(tmp, { recursive: true, force: true });
          assert.equal(fs.existsSync(tmp), false, `CLI temp dir must be removed: ${tmp}`);
        }
      })()
    )
  );
});

test('root READMEs and product-boundaries doc reflect six official targets with Flutter pre-acceptance', () => {
  const statusRun = spawnSync(process.execPath, [COMPILER_CLI_PATH, '--status'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(statusRun.status, 0, statusRun.stderr);
  const liveStatus = JSON.parse(statusRun.stdout);
  const officialTargets = Object.keys(liveStatus.targets).sort();
  assert.equal(officialTargets.length, 6, 'COMPILER_STATUS.targets must list six official targets');

  for (const [file, partialToken, officialWord, banned] of [
    [
      'README.md',
      '`partial`',
      'official',
      ['five official compiler targets', 'Flutter is not a fully supported sixth target'],
    ],
    [
      'README.zh-CN.md',
      '`partial`',
      '官方',
      ['五个官方编译器目标', 'Flutter 不是完整支持的第六个目标'],
    ],
  ]) {
    const text = readReadme(file);
    for (const phrase of banned) {
      assert.ok(
        !text.includes(phrase),
        `${file} must not retain stale target-count phrase ${phrase}`
      );
    }
    const sectionOne = parseSections(text).bodies[0];
    const rows = sectionOne
      .split('\n')
      .filter((line) => /^\| `[a-z0-9-]+` \|/.test(line))
      .map((row) =>
        row
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim())
      );
    assert.deepEqual(
      rows.map((cells) => cells[0].replace(/`/g, '')).sort(),
      officialTargets,
      `${file} section 1 must list every COMPILER_STATUS target`
    );
    for (const cells of rows) {
      const target = cells[0].replace(/`/g, '');
      const tierCell = cells[2];
      assert.ok(
        tierCell.toLowerCase().includes(officialWord.toLowerCase()),
        `${file} target ${target} must be labeled official in its tier cell`
      );
      if (target === 'flutter') {
        assert.ok(
          tierCell.includes('`probe`'),
          `${file} flutter tier must retain COMPILER_STATUS probe label`
        );
        assert.ok(
          !/experimental|实验/i.test(tierCell),
          `${file} flutter tier must not call the probe stage label experimental`
        );
        assert.ok(
          /pre-acceptance|验收前/.test(`${tierCell} ${cells[3]}`),
          `${file} flutter row must explain probe as pre-acceptance`
        );
      } else {
        assert.ok(tierCell.includes(partialToken), `${file} ${target} tier must be partial`);
      }
    }
  }

  const pb = fs.readFileSync(path.join(ROOT, 'docs/product-boundaries.md'), 'utf8');
  for (const question of [
    'What is 0.3?',
    'What is 0.3 not?',
    'Is the 0.4 compiler for end users?',
    'Can the compiler be installed standalone?',
    'May the compiler change the 0.3 runtime?',
    'Is GPUI officially supported or experimental?',
    'Is Vue 2 officially supported or compatibility-only?',
  ]) {
    assert.ok(pb.includes(`| ${question} |`), `product-boundaries.md must answer: ${question}`);
  }
  for (const stale of [
    'five official targets',
    'Experimental probe (`probe`)',
    'Only `flutter` (`probe`) and `qt-cpp` are experimental probes today',
  ]) {
    assert.ok(!pb.includes(stale), `product-boundaries.md must not retain stale claim: ${stale}`);
  }
  const flutterRow = pb.split('\n').find((l) => l.startsWith('| Flutter |'));
  assert.ok(flutterRow, 'product-boundaries.md must have a Flutter matrix row');
  assert.ok(
    flutterRow.includes('Official') && flutterRow.includes('pre-acceptance'),
    'product-boundaries.md Flutter row must be Official pre-acceptance'
  );
});
