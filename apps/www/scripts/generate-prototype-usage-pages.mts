/**
 * Generates apps/www/src/components/prototype-usage-page-data.ts from the live CLI
 * component registry, repository prototype sources, demo trees and MDX Usage pages.
 *
 * Run with Node 24 + tsx from the repository root:
 *   node --import tsx apps/www/scripts/generate-prototype-usage-pages.mts
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { build as esbuild } from 'esbuild';
import { getComponentEntry } from '../../../packages/cli/src/registry/components';
import { resolveProtoUiSource } from '../src/utils/proto-ui-source.mjs';
import type { DemoChild, DemoSpec } from '../src/components/PrototypePreviewer/demo-types';
import type {
  PrototypeUsagePageItem,
  PrototypeUsagePageSpec,
  PrototypeUsageTreeNode,
  UsagePropValue,
} from '../src/components/code-example-types';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const docsRoot = path.join(repoRoot, 'apps/www/src/content/docs');
const requireFromWww = createRequire(path.join(repoRoot, 'apps/www/package.json'));

const PROTOTYPE_USAGE_NON_USAGE_FILES: Record<string, string> = {
  'base/index.mdx':
    'Library overview with installation and component index, not a prototype Usage section.',
  'shadcn/index.mdx':
    'Library overview with installation and component index, not a prototype Usage section.',
  'brutalist/index.mdx':
    'Library overview with installation and component index, not a prototype Usage section.',
  'brutalist/design-contract.mdx':
    'Visual token and design contract reference without a prototype Usage section.',
  'liquid-glass/material-experiment.md':
    'Historical material experiment note (plain Markdown, not in public packages or CLI add targets) without a prototype Usage section.',
};

const LOCALES = ['zh-cn', 'en'] as const;

interface PackageSpec {
  packageImport: string;
  exportNames: string[];
  extraSourcePaths?: string[];
}

/** Non-`proto-ui add` prototypes that pages import directly from a public package entry. */
const PACKAGE_SPECS: Record<string, PackageSpec> = {
  'base/checkbox': {
    packageImport: '@proto.ui/prototypes-base/checkbox',
    exportNames: ['checkboxRoot', 'checkboxIndicator'],
  },
  'base/input': {
    packageImport: '@proto.ui/prototypes-base/input',
    exportNames: ['inputRoot'],
  },
  'base/native-file-input': {
    packageImport: '@proto.ui/prototypes-base/native-file-input',
    exportNames: ['nativeFileInput'],
  },
  'base/scroll-area': {
    packageImport: '@proto.ui/prototypes-base/scroll-area',
    exportNames: ['scrollAreaRoot', 'scrollAreaViewport', 'scrollAreaScrollbar', 'scrollAreaThumb'],
  },
  'base/selectable-row': {
    packageImport: '@proto.ui/prototypes-base/selectable-row',
    exportNames: ['selectableRow'],
  },
  'base/tooltip': {
    packageImport: '@proto.ui/prototypes-base/tooltip',
    exportNames: ['tooltipGroup', 'tooltipRoot', 'tooltipTrigger', 'tooltipContent'],
  },
  'brutalist/components/checkbox': {
    packageImport: '@proto.ui/prototypes-brutalist/checkbox',
    exportNames: ['brutalistCheckboxRoot', 'brutalistCheckboxIndicator'],
  },
  'brutalist/components/tooltip': {
    packageImport: '@proto.ui/prototypes-brutalist/tooltip',
    exportNames: [
      'BrutalistTooltipGroup',
      'BrutalistTooltipRoot',
      'BrutalistTooltipTrigger',
      'BrutalistTooltipContent',
    ],
  },
  'shadcn/style-scope': {
    packageImport: '@proto.ui/prototypes-shadcn/style-scope',
    exportNames: ['styleScope'],
  },
  'lucide/index': {
    packageImport: '@proto.ui/prototypes-lucide/icons/check',
    exportNames: ['lucideCheckIcon'],
    extraSourcePaths: ['packages/prototypes/lucide/src/icon/icon.proto.ts'],
  },
  'lucide/icons': {
    packageImport: '@proto.ui/prototypes-lucide',
    exportNames: ['lucideIcon'],
  },
};

function walkFiles(dir: string, pred: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, pred));
    else if (pred(entry.name)) out.push(full);
  }
  return out.sort();
}

function toRepoRel(absPath: string): string {
  return path.relative(repoRoot, absPath).split(path.sep).join('/');
}

function extractTitle(text: string, fallback: string): string {
  const m = /^title:\s*['"]?([^'"\n]+)['"]?\s*$/m.exec(text);
  return m ? m[1].trim() : fallback;
}

/** Usage section range in an MDX source (supports Markdown ## and HTML <h2>). */
function findUsageSection(
  text: string
): { startLine: number; endLine: number; headingLine: number; title: string } | null {
  const lines = text.split('\n');
  const headings: { line: number; level: number; title: string }[] = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m)
      headings.push({ line: i, level: m[1].length, title: m[2].replace(/<[^>]+>/g, '').trim() });
    const x = /^<h([2-6])[^>]*>(.*?)<\/h\1>\s*$/.exec(line.trim());
    if (x) headings.push({ line: i, level: Number(x[1]), title: x[2].trim() });
  });
  const uh = headings.find(
    (h) =>
      h.level <= 2 &&
      (/^(用法|Usage)/.test(h.title) || /^(工作区源码|Workspace source)$/.test(h.title))
  );
  if (!uh) return null;
  const nextSame = headings.find((h) => h.line > uh.line && h.level <= uh.level);
  return {
    startLine: uh.line + 1,
    endLine: nextSame ? nextSame.line : lines.length,
    headingLine: uh.line,
    title: uh.title,
  };
}

async function loadDemoSpecs(): Promise<Map<string, DemoSpec>> {
  const demoFiles = walkFiles(docsRoot, (name) => name.endsWith('.demo.ts'));
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'pui-demo-specs-'));
  const entryDir = path.join(tmpOut, 'entries-src');
  fs.mkdirSync(entryDir, { recursive: true });
  const entryPaths: string[] = [];
  demoFiles.forEach((file, i) => {
    const ep = path.join(entryDir, `e${i}.ts`);
    fs.writeFileSync(ep, `export { default } from ${JSON.stringify(file)};\n`);
    entryPaths.push(ep);
  });
  const outDir = path.join(tmpOut, 'out');
  try {
    await esbuild({
      entryPoints: entryPaths,
      bundle: true,
      outdir: outDir,
      entryNames: 'entries/[name]',
      chunkNames: 'chunks/c-[hash]',
      format: 'esm',
      platform: 'node',
      splitting: true,
      alias: { '@': path.join(repoRoot, 'apps/www/src') },
      external: ['@proto.ui/*', 'react', 'react-dom', 'vue'],
      logLevel: 'silent',
    });
    const map = new Map<string, DemoSpec>();
    for (let i = 0; i < demoFiles.length; i++) {
      const outFile = path.join(outDir, 'entries', `e${i}.js`);
      // Bundled entries are generated from our own .demo.ts modules with a default export.
      const mod = await import(pathToFileURL(outFile).href);
      const rawDefault: unknown = mod.default;
      const spec = (
        rawDefault && typeof rawDefault === 'object' && 'default' in rawDefault
          ? rawDefault.default
          : rawDefault
      ) as DemoSpec;
      const id = path.basename(demoFiles[i]).replace(/\.demo\.ts$/, '');
      map.set(id, spec);
    }
    return map;
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
}

function isSnippetPropValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return typeof value !== 'function' && typeof value !== 'symbol' && typeof value !== 'bigint';
}

function pruneRepeated(kids: PrototypeUsageTreeNode[]): PrototypeUsageTreeNode[] {
  const out: PrototypeUsageTreeNode[] = [];
  let lastKey = '';
  let run = 0;
  for (const k of kids) {
    const key = k.kind === 'text' ? `text:${k.text}` : `el:${k.isProto}:${k.itemIdx}:${k.tag}`;
    if (key === lastKey && k.kind !== 'text') {
      run++;
      if (run > 4) continue;
    } else {
      lastKey = key;
      run = 1;
    }
    out.push(k);
  }
  return out;
}

function minimalValue(t: ts.Type, propName: string, checker: ts.TypeChecker): UsagePropValue {
  if (t.flags & ts.TypeFlags.StringLiteral) return (t as ts.StringLiteralType).value;
  if (t.flags & ts.TypeFlags.NumberLiteral) return (t as ts.NumberLiteralType).value;
  if (t.flags & ts.TypeFlags.BooleanLiteral) return checker.typeToString(t) === 'true';
  if (t.isUnion()) {
    for (const u of t.types) {
      if (u.flags & ts.TypeFlags.StringLiteral) return (u as ts.StringLiteralType).value;
    }
    for (const u of t.types) {
      if (u.flags & ts.TypeFlags.NumberLiteral) return (u as ts.NumberLiteralType).value;
    }
    for (const u of t.types) {
      if (u.flags & ts.TypeFlags.BooleanLiteral) {
        return checker.typeToString(u) === 'true';
      }
    }
    for (const u of t.types) {
      if (u.flags & ts.TypeFlags.String)
        return propName === 'value' ? 'option-1' : propName === 'href' ? '/guide' : 'example';
    }
    for (const u of t.types) {
      if (u.flags & ts.TypeFlags.Number) return 1;
      if (u.flags & ts.TypeFlags.Boolean) return false;
    }
  }
  if (t.flags & ts.TypeFlags.String)
    return propName === 'value' ? 'option-1' : propName === 'href' ? '/guide' : 'example';
  if (t.flags & ts.TypeFlags.Number) return propName === 'min' ? 0 : propName === 'max' ? 10 : 1;
  if (t.flags & ts.TypeFlags.Boolean) return false;
  throw new Error(
    `[generate-usage-pages] Unhandled required prop "${propName}": ${checker.typeToString(t)}`
  );
}

interface ProbeItem {
  moduleImportPath: string;
  exportName: string;
  specRef: { pageKey: string; itemIdx: number };
}

function probePropsTypes(probeItems: ProbeItem[]): {
  requiredProps: Map<string, Record<string, UsagePropValue>>;
  validPropNames: Map<string, Set<string>>;
} {
  const tmpDir = path.join(repoRoot, 'apps/www/src/.tmp-usage-gen-probe');
  fs.mkdirSync(tmpDir, { recursive: true });
  try {
    const lines: string[] = [];
    const locs: { specKey: string; alias: string }[] = [];
    let counter = 0;
    for (const item of probeItems) {
      const srcEntry = resolveProtoUiSource(item.moduleImportPath, { repositoryRoot: repoRoot });
      if (!srcEntry) {
        throw new Error(
          `[generate-usage-pages] Cannot resolve source for ${item.moduleImportPath}`
        );
      }
      let rel = path.relative(tmpDir, srcEntry).split(path.sep).join('/').replace(/\.ts$/, '');
      if (!rel.startsWith('.')) rel = `./${rel}`;
      const alias = `p${counter++}`;
      lines.push(`import { ${item.exportName} as ${alias} } from ${JSON.stringify(rel)};`);
      lines.push(`export type T_${alias} = ${alias};`);
      locs.push({
        specKey: `${item.specRef.pageKey}:${item.specRef.itemIdx}`,
        alias,
      });
    }
    const tmpFile = path.join(tmpDir, 'probe.ts');
    fs.writeFileSync(tmpFile, lines.join('\n'));
    const tsconfigPath = path.join(repoRoot, 'tsconfig.json');
    const cfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(
      cfg.config,
      ts.sys,
      repoRoot,
      { strict: true, skipLibCheck: true, noEmit: true },
      tsconfigPath
    );
    const program = ts.createProgram({ rootNames: [tmpFile], options: parsed.options });
    const checker = program.getTypeChecker();
    const sf = program.getSourceFile(tmpFile)!;

    const findPropsType = (type: ts.Type): ts.Type | null => {
      const symName = type.symbol?.name || type.aliasSymbol?.name || '';
      if ('typeArguments' in type && /Prototype/.test(symName)) {
        const args = type.typeArguments;
        if (Array.isArray(args) && args.length > 0) return args[0]!;
      }
      for (const b of type.getBaseTypes?.() ?? []) {
        const r = findPropsType(b);
        if (r) return r;
      }
      return null;
    };

    const requiredProps = new Map<string, Record<string, UsagePropValue>>();
    const validPropNames = new Map<string, Set<string>>();
    for (const loc of locs) {
      let targetId: ts.Identifier | undefined;
      for (const st of sf.statements) {
        if (
          ts.isImportDeclaration(st) &&
          st.importClause?.namedBindings &&
          ts.isNamedImports(st.importClause.namedBindings)
        ) {
          for (const el of st.importClause.namedBindings.elements) {
            if (el.name.text === loc.alias) targetId = el.name;
          }
        }
      }
      if (!targetId) throw new Error(`Missing probe identifier ${loc.alias}`);
      const type = checker.getTypeAtLocation(targetId);
      if (type.flags & ts.TypeFlags.Any) {
        throw new Error(`Prototype export resolved to any: ${loc.specKey}`);
      }
      const propsType = findPropsType(type);
      if (!propsType) throw new Error(`Missing Props type for ${loc.specKey}`);
      const valid = new Set<string>();
      const req: Record<string, UsagePropValue> = {};
      for (const prop of checker.getPropertiesOfType(propsType)) {
        valid.add(prop.name);
        if (prop.flags & ts.SymbolFlags.Optional) continue;
        const decl = prop.valueDeclaration ?? prop.declarations?.[0];
        if (!decl) continue;
        const pt = checker.getTypeOfSymbolAtLocation(prop, decl);
        req[prop.name] = minimalValue(pt, prop.name, checker);
      }
      validPropNames.set(loc.specKey, valid);
      requiredProps.set(loc.specKey, req);
    }
    return { requiredProps, validPropNames };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function buildSanitizedTree(
  rawRoot: DemoChild,
  idToItem: Map<string, number>,
  itemProps: {
    requiredProps: Map<string, Record<string, UsagePropValue>>;
    validPropNames: Map<string, Set<string>>;
  },
  pageKey: string
): { root: PrototypeUsageTreeNode | null; foreignSpans: number } {
  let foreignSpans = 0;
  const convert = (node: DemoChild): PrototypeUsageTreeNode | null => {
    if (typeof node === 'string') return node.trim() ? { kind: 'text', text: node } : null;
    if (node.kind === 'text') return node.text ? { kind: 'text', text: node.text } : null;
    if (node.kind === 'box') {
      const className = node.className || undefined;
      const kids = pruneRepeated(
        (node.children ?? []).map(convert).filter((x): x is PrototypeUsageTreeNode => x !== null)
      );
      if (kids.length === 0) return null;
      const tag = node.tag && ['div', 'span', 'p'].includes(node.tag) ? node.tag : 'div';
      const cleanAttrs: Record<string, string> = {};
      for (const [k, v] of Object.entries(node.attrs ?? {})) {
        if (/^(?:title|role|aria-[a-z-]+)$/.test(k)) cleanAttrs[k] = v;
      }
      return {
        kind: 'element',
        tag,
        isProto: false,
        itemIdx: -1,
        props: cleanAttrs,
        ...(className ? { className } : {}),
        children: kids,
      };
    }
    {
      const className = node.className || undefined;
      const prototypeId = node.prototypeId;
      const itemIdx = idToItem.get(prototypeId);
      const kids = pruneRepeated(
        (node.children ?? []).map(convert).filter((x): x is PrototypeUsageTreeNode => x !== null)
      );
      if (itemIdx === undefined) {
        if (kids.length === 0) return null;
        foreignSpans += 1;
        return {
          kind: 'element',
          tag: 'span',
          isProto: false,
          itemIdx: -1,
          props: {},
          ...(className ? { className } : {}),
          children: kids,
        };
      }
      const req = itemProps.requiredProps.get(`${pageKey}:${itemIdx}`) ?? {};
      const valid = itemProps.validPropNames.get(`${pageKey}:${itemIdx}`) ?? new Set<string>();
      const props: Record<string, unknown> = { ...req };
      for (const [k, v] of Object.entries(node.props ?? {})) {
        if (!valid.has(k) || !isSnippetPropValue(v)) continue;
        props[k] = v;
      }
      return {
        kind: 'element',
        tag: '',
        isProto: true,
        itemIdx,
        props,
        ...(className ? { className } : {}),
        children: kids,
      };
    }
  };

  let root = convert(rawRoot);
  while (
    root &&
    root.kind === 'element' &&
    !root.isProto &&
    (!root.className || root.className === 'contents') &&
    root.children.length === 1 &&
    Object.keys(root.props).length === 0
  ) {
    root = root.children[0];
  }
  return { root, foreignSpans };
}

function countNodes(nodes: readonly PrototypeUsageTreeNode[]): number {
  let n = 0;
  for (const node of nodes) {
    n += 1;
    if (node.kind === 'element') n += countNodes(node.children);
  }
  return n;
}

function buildFallbackTree(
  specMode: string,
  items: readonly PrototypeUsagePageItem[],
  family: string,
  pageKey: string,
  itemProps: {
    requiredProps: Map<string, Record<string, UsagePropValue>>;
    validPropNames: Map<string, Set<string>>;
  }
): PrototypeUsageTreeNode {
  const reqOf = (idx: number) => itemProps.requiredProps.get(`${pageKey}:${idx}`) ?? {};
  if (specMode === 'package' && family === 'lucide') {
    const valid = itemProps.validPropNames.get(`${pageKey}:0`) ?? new Set<string>();
    const props: Record<string, unknown> = { ...reqOf(0) };
    if (valid.has('name') && !('name' in props)) props.name = 'check';
    if (valid.has('size') && !('size' in props)) props.size = 18;
    return { kind: 'element', tag: '', isProto: true, itemIdx: 0, props, children: [] };
  }
  if (items.length === 1) {
    return {
      kind: 'element',
      tag: '',
      isProto: true,
      itemIdx: 0,
      props: { ...reqOf(0) },
      children: [],
    };
  }
  const kids = items.slice(1, 4).map((_, k) => ({
    kind: 'element' as const,
    tag: '',
    isProto: true,
    itemIdx: k + 1,
    props: { ...reqOf(k + 1) },
    children: [],
  }));
  return {
    kind: 'element',
    tag: '',
    isProto: true,
    itemIdx: 0,
    props: { ...reqOf(0) },
    children: kids,
  };
}

function sourceRefFor(repoPath: string): { fileName: string; sourcePath: string } {
  const base = path.basename(repoPath);
  const fileName = base.endsWith('.proto.ts')
    ? base
    : `${path.basename(path.dirname(repoPath))}/${base}`;
  return { fileName, sourcePath: repoPath };
}

async function main() {
  console.log('[generate-usage-pages] Loading demo modules...');
  const demoById = await loadDemoSpecs();

  // Pre-index prototype definition source files by literal name/prototypeName.
  const protoIndexByFamily = new Map<string, Map<string, string[]>>();
  for (const family of ['base', 'shadcn', 'brutalist', 'duostrap', 'liquid-glass', 'lucide']) {
    const srcDir = path.join(repoRoot, 'packages/prototypes', family, 'src');
    const byName = new Map<string, string[]>();
    for (const file of walkFiles(
      srcDir,
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts')
    )) {
      const text = fs.readFileSync(file, 'utf8');
      if (!text.includes('definePrototype') && !text.includes('prototypeName')) continue;
      const rel = toRepoRel(file);
      for (const m of text.matchAll(/\b(?:name|prototypeName):\s*['"]([^'"]+)['"]/g)) {
        const arr = byName.get(m[1]) ?? [];
        if (!arr.includes(rel)) arr.push(rel);
        byName.set(m[1], arr);
      }
    }
    protoIndexByFamily.set(family, byName);
  }

  // Discover pages per locale and verify locale parity.
  const perLocaleKeys = new Map<string, Set<string>>();
  const pageTextByLocale = new Map<string, Map<string, string>>();
  for (const locale of LOCALES) {
    const libDir = path.join(docsRoot, locale, 'ui-libraries');
    const files = walkFiles(libDir, (n) => n.endsWith('.mdx') || n.endsWith('.md'));
    const keys = new Set<string>();
    const texts = new Map<string, string>();
    for (const f of files) {
      const rel = path.relative(libDir, f).split(path.sep).join('/');
      const text = fs.readFileSync(f, 'utf8');
      const nonUsage = PROTOTYPE_USAGE_NON_USAGE_FILES[rel];
      if (nonUsage) {
        if (findUsageSection(text)) {
          throw new Error(`Non-usage exception "${rel}" unexpectedly has a Usage section.`);
        }
        continue;
      }
      if (!rel.endsWith('.mdx')) {
        throw new Error(`Non-MDX component file without exception entry: ${rel}`);
      }
      const section = findUsageSection(text);
      if (!section)
        throw new Error(`Component page lacks Usage section: ${locale}/ui-libraries/${rel}`);
      const key = rel.replace(/\.mdx$/, '');
      keys.add(key);
      texts.set(key, text);
    }
    perLocaleKeys.set(locale, keys);
    pageTextByLocale.set(locale, texts);
  }
  const baseKeys = [...perLocaleKeys.get('zh-cn')!].sort();
  for (const locale of LOCALES) {
    const other = [...perLocaleKeys.get(locale)!].sort();
    if (JSON.stringify(other) !== JSON.stringify(baseKeys)) {
      throw new Error(
        `Locale page key mismatch for ${locale}: ${other.length} vs ${baseKeys.length}`
      );
    }
  }
  console.log(`[generate-usage-pages] ${baseKeys.length} component Usage page keys per locale.`);

  interface PendingPlan {
    spec: Omit<PrototypeUsagePageSpec, 'tree' | 'demoId'>;
    candidateDemoIds: string[];
    idToItem: Map<string, number>;
    modExports: Record<string, { name?: string }>;
  }
  const pending: PendingPlan[] = [];
  const probeItems: ProbeItem[] = [];

  const zhTexts = pageTextByLocale.get('zh-cn')!;
  for (const key of baseKeys) {
    const family = key.split('/')[0];
    const subAfter = key.slice(family.length + 1).replace(/^components\//, '');
    const text = zhTexts.get(key)!;
    const title = extractTitle(text, subAfter);
    const demoIdsInPage = [
      ...new Set([...text.matchAll(/demoId=["']([^"']+)["']/g)].map((m) => m[1])),
    ];
    const candidateDemoIds = [
      ...new Set([
        ...demoIdsInPage,
        `demo-${family}-${subAfter}`,
        `demo-${family}-${subAfter.replace(/-menu$/, '')}`,
        `demo-${subAfter}`,
      ]),
    ];

    let cliComponent: string | undefined;
    for (const candidate of [
      `${family}-${subAfter}`,
      `${family}-${subAfter.replace(/-menu$/, '')}`,
    ]) {
      if (getComponentEntry(candidate)) {
        cliComponent = candidate;
        break;
      }
    }

    if (cliComponent) {
      const entry = getComponentEntry(cliComponent)!;
      if (entry.importPath.startsWith('@proto.ui/prototypes-lucide/')) {
        throw new Error(`Unexpected lucide CLI entry in non-lucide page: ${key}`);
      }
      const runtimeMod = (await import(entry.importPath)) as Record<string, { name?: string }>;
      const mode = entry.sourceOnly ? 'workspace-source' : 'cli';
      const items: PrototypeUsagePageItem[] = entry.items.map((it) => {
        const pObj = runtimeMod[it.prototypeImport];
        if (!pObj || typeof pObj.name !== 'string') {
          throw new Error(
            `${entry.importPath} export ${it.prototypeImport} is not a prototype with a name`
          );
        }
        return {
          prototypeImport: it.prototypeImport,
          reactExport: it.reactExport,
          vueExport: it.vueExport,
          wcExport: it.wcExport,
          elementName: it.elementName,
          prototypeId: pObj.name,
        };
      });
      const idToItem = new Map<string, number>(items.map((it, i) => [it.prototypeId, i]));
      const primaryRef = resolveSources(entry.importPath, items, family, undefined);
      probeItems.push(
        ...entry.items.map((it, itemIdx) => ({
          moduleImportPath: entry.importPath,
          exportName: it.prototypeImport,
          specRef: { pageKey: key, itemIdx },
        }))
      );
      pending.push({
        spec: {
          key,
          title,
          family,
          mode,
          cliComponent,
          packageImport: entry.importPath,
          prototypeExport: entry.items[0].prototypeImport,
          stylePreset: entry.stylePreset ?? null,
          primarySource: primaryRef.primary,
          extraSources: primaryRef.extras,
          items,
        },
        candidateDemoIds,
        idToItem,
        modExports: runtimeMod,
      });
    } else {
      const ps = PACKAGE_SPECS[key];
      if (!ps) throw new Error(`Missing package spec for non-CLI page key: ${key}`);
      const runtimeMod = (await import(ps.packageImport)) as Record<string, { name?: string }>;
      const items: PrototypeUsagePageItem[] = ps.exportNames.map((name) => {
        const pObj = runtimeMod[name];
        if (!pObj || typeof pObj.name !== 'string') {
          throw new Error(`${ps.packageImport} export ${name} is not a named prototype object`);
        }
        const upper = name[0].toUpperCase() + name.slice(1);
        const localName = upper === name ? `${name}Component` : upper;
        return {
          prototypeImport: name,
          reactExport: localName,
          vueExport: localName,
          wcExport: localName,
          elementName: `proto-ui-${pObj.name.replace(/[^a-z0-9-]/g, '-')}`,
          prototypeId: pObj.name,
        };
      });
      const idToItem = new Map<string, number>(items.map((it, i) => [it.prototypeId, i]));
      const refs = resolveSources(ps.packageImport, items, family, ps.extraSourcePaths);
      probeItems.push(
        ...ps.exportNames.map((exportName, itemIdx) => ({
          moduleImportPath: ps.packageImport,
          exportName,
          specRef: { pageKey: key, itemIdx },
        }))
      );
      pending.push({
        spec: {
          key,
          title,
          family,
          mode: 'package',
          packageImport: ps.packageImport,
          prototypeExport: ps.exportNames[0],
          stylePreset: null,
          primarySource: refs.primary,
          extraSources: refs.extras,
          items,
        },
        candidateDemoIds,
        idToItem,
        modExports: runtimeMod,
      });
    }
  }

  function resolveSources(
    packageImport: string,
    items: PrototypeUsagePageItem[],
    family: string,
    explicitExtra: string[] | undefined
  ): {
    primary: { fileName: string; sourcePath: string };
    extras: { fileName: string; sourcePath: string }[];
  } {
    const srcEntry = resolveProtoUiSource(packageImport, { repositoryRoot: repoRoot });
    if (!srcEntry) throw new Error(`Cannot resolve package source entry for ${packageImport}`);
    const srcRel = toRepoRel(srcEntry);
    const srcDir = path.dirname(srcEntry);
    const byName = protoIndexByFamily.get(family)!;
    const paths: string[] = [];
    let primarySourcePath: string | null = null;

    items.forEach((it, idx) => {
      const candidates = byName.get(it.prototypeId) ?? [];
      const local = candidates.filter((p) => path.dirname(path.join(repoRoot, p)) === srcDir);
      const chosen =
        local.find((p) => p.endsWith('.proto.ts')) ??
        local[0] ??
        candidates.find((p) => p.endsWith('.proto.ts')) ??
        candidates[0] ??
        null;
      if (idx === 0 && chosen) primarySourcePath = chosen;
      if (chosen && !paths.includes(chosen)) paths.push(chosen);
    });

    if (!primarySourcePath) {
      primarySourcePath = srcRel;
      if (!paths.includes(srcRel)) paths.unshift(srcRel);
      // Factory-backed prototypes: include imported sibling factory files that call definePrototype.
      const srcText = fs.readFileSync(srcEntry, 'utf8');
      for (const m of srcText.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1];
        if (!spec.startsWith('.')) continue;
        const baseAbs = path.resolve(srcDir, spec);
        const candidates = [baseAbs + '.ts', path.join(baseAbs, 'index.ts')];
        for (const cand of candidates) {
          if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            const txt = fs.readFileSync(cand, 'utf8');
            if (txt.includes('definePrototype')) {
              const rel = toRepoRel(cand);
              if (!paths.includes(rel)) paths.push(rel);
            }
          }
        }
      }
    }

    if (explicitExtra) {
      for (const rel of explicitExtra) {
        if (!fs.existsSync(path.join(repoRoot, rel))) {
          throw new Error(`Explicit extra source missing: ${rel}`);
        }
        if (!paths.includes(rel)) paths.push(rel);
      }
    }

    const ordered = [primarySourcePath, ...paths.filter((p) => p !== primarySourcePath)];
    const refs = ordered.map(sourceRefFor);
    const names = refs.map((r) => r.fileName);
    if (new Set(names).size !== names.length) {
      throw new Error(
        `Duplicate source fileName derived for ${packageImport}: ${names.join(', ')}`
      );
    }
    return { primary: refs[0], extras: refs.slice(1) };
  }

  console.log(
    `[generate-usage-pages] Probing ${probeItems.length} prototype Props types via TypeScript...`
  );
  const itemProps = probePropsTypes(probeItems);

  const data: Record<string, PrototypeUsagePageSpec> = {};
  const fallbackPages: string[] = [];
  for (const plan of pending) {
    let best: { root: PrototypeUsageTreeNode; demoId: string; score: number } | null = null;
    for (let idx = 0; idx < plan.candidateDemoIds.length; idx++) {
      const demoId = plan.candidateDemoIds[idx];
      const raw = demoById.get(demoId);
      if (!raw || raw.type !== 'demo' || !raw.root) continue;
      const { root, foreignSpans } = buildSanitizedTree(
        raw.root,
        plan.idToItem,
        itemProps,
        plan.spec.key
      );
      if (!root) continue;
      const n = countNodes([root]);
      const oversizePenalty = n > 80 ? (n - 80) * 50 : 0;
      const score = idx * 500 + foreignSpans * 30 + n + oversizePenalty;
      if (!best || score < best.score) best = { root, demoId, score };
    }
    const root =
      best?.root ??
      buildFallbackTree(
        plan.spec.mode,
        plan.spec.items,
        plan.spec.family,
        plan.spec.key,
        itemProps
      );
    if (!best) fallbackPages.push(plan.spec.key);
    data[plan.spec.key] = {
      ...plan.spec,
      ...(best ? { demoId: best.demoId } : {}),
      tree: [root],
    };
  }
  console.log(
    `[generate-usage-pages] Fallback trees used for ${fallbackPages.length} pages: ${fallbackPages.join(', ')}`
  );

  const outPath = path.join(repoRoot, 'apps/www/src/components/prototype-usage-page-data.ts');
  const header = `import type { PrototypeUsagePageSpec } from './code-example-types';\n\n`;
  const body =
    header +
    `export const PROTOTYPE_USAGE_NON_USAGE_FILES: Record<string, string> = ${JSON.stringify(
      PROTOTYPE_USAGE_NON_USAGE_FILES,
      null,
      2
    )};\n\n` +
    `export const PROTOTYPE_USAGE_PAGE_DATA: Record<string, PrototypeUsagePageSpec> = ${JSON.stringify(
      data,
      null,
      2
    )};\n`;

  const prettier = requireFromWww('prettier');
  const config = (await prettier.resolveConfig(outPath)) ?? {};
  const formatted = await prettier.format(body, {
    ...config,
    parser: 'typescript',
  });
  const finalText =
    `// Generated by apps/www/scripts/generate-prototype-usage-pages.mts. Do not edit by hand.\n` +
    formatted;
  fs.writeFileSync(outPath, finalText);
  console.log(`[generate-usage-pages] Wrote ${toRepoRel(outPath)} (${finalText.length} bytes).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
