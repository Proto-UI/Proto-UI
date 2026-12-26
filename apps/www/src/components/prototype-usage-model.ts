import ts from 'typescript';

import { getAdapter } from '../../../../packages/cli/src/registry/adapters';
import { getComponentEntry } from '../../../../packages/cli/src/registry/components';
import { renderHostIndex } from '../../../../packages/cli/src/services/codegen';
import {
  createAppAdapterStatement,
  createHostImportStatements,
  getHostAdapterFactoryName,
} from '../../../../packages/cli/src/services/emission/host-emission';
import {
  factory as f,
  numberExpression,
  printSourceFile,
} from '../../../../packages/cli/src/services/emission/typescript-printer';
import { escapeMarkup, markupAttribute, markupElement, printMarkupList } from './example-markup';
import type { PublicRuntimeId } from './PrototypePreviewer/runtimes/ids';
import type {
  CodeExampleFile,
  CodeExampleProps,
  CodeExamplesByHost,
  PrototypeUsageDefinition,
  PrototypeUsageHostSource,
  PrototypeUsageMode,
  PrototypeUsagePageSpec,
  PrototypeUsageTreeNode,
} from './code-example-types';

type Locale = 'zh-cn' | 'en';

const HOSTS = ['wc', 'react', 'vue', 'vue2'] as const satisfies readonly PublicRuntimeId[];

const TARGET_LABELS: Record<PublicRuntimeId, string> = {
  wc: 'Web Components',
  react: 'React',
  vue: 'Vue 3',
  vue2: 'Vue 2.6',
};

export interface BuiltPrototypeUsage {
  files: CodeExamplesByHost;
  commands: NonNullable<CodeExampleProps['commands']>;
  guidance: NonNullable<CodeExampleProps['guidance']>;
  pendingHosts: NonNullable<CodeExampleProps['pendingHosts']>;
  layout: 'browser';
  labels: Required<NonNullable<CodeExampleProps['labels']>>;
}

function snakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase();
}
function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/_/g, '-')
    .toLowerCase();
}

function appendLabel(text: string, next: string): string {
  // Keep authored spaces, separating adjacent labels only if neither supplies one.
  return /\S$/.test(text) && /^\S/.test(next) ? text + ' ' + next : text + next;
}

function printStatements(statements: readonly ts.Statement[]): string {
  return printSourceFile(
    f.createSourceFile(statements, f.createToken(ts.SyntaxKind.EndOfFileToken), ts.NodeFlags.None)
  );
}

function sideEffectImportStatement(importPath: string): ts.Statement {
  return f.createImportDeclaration(undefined, undefined, f.createStringLiteral(importPath));
}

function namedImportStatement(importPath: string, names: readonly string[]): ts.Statement {
  return f.createImportDeclaration(
    undefined,
    f.createImportClause(
      undefined,
      undefined,
      f.createNamedImports(
        names.map((name) => f.createImportSpecifier(false, undefined, f.createIdentifier(name)))
      )
    ),
    f.createStringLiteral(importPath)
  );
}

function jsonValueExpression(value: unknown): ts.Expression {
  if (value === null) return f.createNull();
  if (typeof value === 'boolean') return value ? f.createTrue() : f.createFalse();
  if (typeof value === 'string') return f.createStringLiteral(value);
  if (typeof value === 'number') return numberExpression(value);
  if (Array.isArray(value)) {
    return f.createArrayLiteralExpression(value.map(jsonValueExpression), false);
  }
  if (typeof value === 'object') {
    return f.createObjectLiteralExpression(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([key, v]) => {
          const name =
            key === '__proto__'
              ? f.createComputedPropertyName(f.createStringLiteral(key))
              : /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
                ? f.createIdentifier(key)
                : f.createStringLiteral(key);
          return f.createPropertyAssignment(name, jsonValueExpression(v));
        }),
      false
    );
  }
  throw new Error(`[PrototypeUsage] Cannot emit non-JSON prop value: ${typeof value}`);
}

function constBindingStatement(localName: string, value: ts.Expression): ts.Statement {
  return f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(f.createIdentifier(localName), undefined, undefined, value)],
      ts.NodeFlags.Const
    )
  );
}

function wcRegistrationStatement(prototypeImport: string, elementName: string): ts.Statement {
  return f.createExpressionStatement(
    f.createCallExpression(f.createIdentifier(getHostAdapterFactoryName('wc')), undefined, [
      f.createIdentifier(prototypeImport),
      f.createObjectLiteralExpression(
        [f.createPropertyAssignment('registerAs', f.createStringLiteral(elementName))],
        false
      ),
    ])
  );
}

function setElementPropsStatement(entry: {
  id: string;
  props: Record<string, unknown>;
}): ts.Statement {
  return f.createExpressionStatement(
    f.createCallExpression(f.createIdentifier('setElementProps'), undefined, [
      f.createNonNullExpression(
        f.createCallExpression(
          f.createPropertyAccessExpression(
            f.createIdentifier('document'),
            f.createIdentifier('getElementById')
          ),
          undefined,
          [f.createStringLiteral(entry.id)]
        )
      ),
      jsonValueExpression(entry.props),
    ])
  );
}

function mergeSetElementPropsImport(statement: ts.Statement): ts.Statement | null {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
    return null;
  }
  if (statement.moduleSpecifier.text !== '@proto.ui/adapter-web-component') return null;
  const clause = statement.importClause;
  if (!clause || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return null;
  return f.createImportDeclaration(
    statement.modifiers,
    f.createImportClause(
      clause.isTypeOnly,
      clause.name,
      f.createNamedImports([
        f.createImportSpecifier(false, undefined, f.createIdentifier('setElementProps')),
        ...clause.namedBindings.elements,
      ])
    ),
    statement.moduleSpecifier
  );
}

function withSetElementPropsImport(setupStatements: readonly ts.Statement[]): ts.Statement[] {
  for (let index = 0; index < setupStatements.length; index += 1) {
    const merged = mergeSetElementPropsImport(setupStatements[index]!);
    if (merged) {
      const next = [...setupStatements];
      next[index] = merged;
      return next;
    }
  }
  return [
    namedImportStatement('@proto.ui/adapter-web-component', ['setElementProps']),
    ...setupStatements,
  ];
}

function collectUsedItemIndices(nodes: readonly PrototypeUsageTreeNode[], into: Set<number>): void {
  for (const node of nodes) {
    if (node.kind === 'text') continue;
    if (node.isProto && node.itemIdx >= 0) into.add(node.itemIdx);
    collectUsedItemIndices(node.children, into);
  }
}

function reactAppStatement(
  nodes: readonly PrototypeUsageTreeNode[],
  tagOf: (i: number) => string
): ts.FunctionDeclaration {
  function jsxName(name: string): ts.Identifier {
    if (!/^[A-Za-z_$][\w$-]*$/.test(name)) {
      throw new Error(`[PrototypeUsage] Invalid JSX name: ${name}`);
    }
    return f.createIdentifier(name);
  }

  function attribute(name: string, value: unknown): ts.JsxAttribute {
    const initializer =
      typeof value === 'string' && !/[<>"\n\r{}&]/.test(value)
        ? f.createStringLiteral(value)
        : f.createJsxExpression(undefined, jsonValueExpression(value));
    return f.createJsxAttribute(jsxName(name), initializer);
  }

  function textChild(text: string): ts.JsxChild {
    if (/^\s|\s$|[<>{}&\r\n]/.test(text)) {
      return f.createJsxExpression(undefined, f.createStringLiteral(text));
    }
    return f.createJsxText(text);
  }

  function element(
    node: Extract<PrototypeUsageTreeNode, { kind: 'element' }>,
    depth: number
  ): ts.JsxElement | ts.JsxSelfClosingElement {
    const tag = jsxName(node.isProto ? tagOf(node.itemIdx) : node.tag);
    const attrs: ts.JsxAttribute[] = [];
    if (node.className) attrs.push(attribute('className', node.className));
    for (const [key, value] of Object.entries(node.props)) {
      if (node.isProto) {
        if (value !== undefined && value !== null) attrs.push(attribute(key, value));
      } else {
        attrs.push(attribute(key === 'tabindex' ? 'tabIndex' : key, String(value)));
      }
    }
    const attributes = f.createJsxAttributes(attrs);
    const children = childNodes(node.children, depth);
    if (!children.length) return f.createJsxSelfClosingElement(tag, undefined, attributes);
    return f.createJsxElement(
      f.createJsxOpeningElement(tag, undefined, attributes),
      children,
      f.createJsxClosingElement(tag)
    );
  }

  function childNodes(list: readonly PrototypeUsageTreeNode[], depth: number): ts.JsxChild[] {
    if (!list.length) return [];
    const children: ts.JsxChild[] = [];
    const indent = '\n' + '  '.repeat(depth + 1);
    let text = '';
    for (const child of list) {
      if (child.kind === 'text') {
        text = appendLabel(text, child.text);
        continue;
      }
      if (text) {
        children.push(f.createJsxText(indent, true), textChild(text));
        text = '';
      }
      children.push(f.createJsxText(indent, true), element(child, depth + 1));
    }
    if (!children.length) return text ? [textChild(text)] : [];
    if (text) children.push(f.createJsxText(indent, true), textChild(text));
    children.push(f.createJsxText('\n' + '  '.repeat(depth), true));
    return children;
  }

  const root = nodes[0];
  const body =
    root && nodes.length === 1
      ? root.kind === 'text'
        ? f.createStringLiteral(root.text)
        : element(root, 2)
      : f.createJsxFragment(
          f.createJsxOpeningFragment(),
          childNodes(nodes, 2),
          f.createJsxJsxClosingFragment()
        );
  return f.createFunctionDeclaration(
    [f.createModifier(ts.SyntaxKind.ExportKeyword), f.createModifier(ts.SyntaxKind.DefaultKeyword)],
    undefined,
    'App',
    undefined,
    [],
    undefined,
    f.createBlock([f.createReturnStatement(body)], true)
  );
}

type ElementProps = { id: string; props: Record<string, unknown> };

/** A WC has an explicit end tag and receives its typed props from the companion script. */
function markupNodes(
  nodes: readonly PrototypeUsageTreeNode[],
  tagOf: (i: number) => string,
  wcProps?: ElementProps[]
): ts.JsxChild[] {
  const vue = wcProps === undefined;
  function attribute(name: string, value: unknown) {
    if (typeof value === 'string' && (!vue || !/["'\n\r<>]|\{\{/.test(value)))
      return markupAttribute(name, value);
    return markupAttribute(':' + name, JSON.stringify(value));
  }

  function element(node: Extract<PrototypeUsageTreeNode, { kind: 'element' }>, depth: number) {
    const tag = node.isProto ? tagOf(node.itemIdx) : node.tag;
    const attrs: ts.JsxAttribute[] = [];
    if (node.className) attrs.push(attribute('class', node.className));
    if (node.isProto && wcProps) {
      const entries = Object.entries(node.props).filter(([, value]) => value != null);
      if (entries.length) {
        const id = 'example-node-' + (wcProps.length + 1);
        attrs.push(markupAttribute('id', id));
        wcProps.push({ id, props: Object.fromEntries(entries) });
      }
    } else {
      for (const [key, value] of Object.entries(node.props)) {
        if (!node.isProto) attrs.push(attribute(key, String(value)));
        else if (value != null) attrs.push(attribute(kebab(key), value));
      }
    }
    const attributes = f.createJsxAttributes(attrs);
    if (!node.children.length && vue)
      return f.createJsxSelfClosingElement(f.createIdentifier(tag), undefined, attributes);
    return markupElement(tag, attributes, children(node.children, depth + 1));
  }

  function children(list: readonly PrototypeUsageTreeNode[], depth: number): ts.JsxChild[] {
    const out: ts.JsxChild[] = [];
    const block = list.length > 0 && list.every((child) => child.kind === 'element');
    let text = '';
    const flush = () => {
      if (!text) return;
      // Vue 2 decodes entities before scanning for interpolation. A quoted expression
      // also keeps whitespace which the template compiler would otherwise collapse.
      if (vue && /\{\{|^\s|\s$|\s\s|[\r\n\t]/.test(text)) {
        const literal = JSON.stringify(text).replace(
          /[{}<>&]/g,
          (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
        );
        out.push(f.createJsxText('{{ '), f.createJsxText(literal), f.createJsxText(' }}'));
      } else out.push(f.createJsxText(escapeMarkup(text)));
      text = '';
    };
    for (const child of list) {
      if (child.kind === 'text') {
        text = appendLabel(text, child.text);
        continue;
      }
      flush();
      if (block && (depth || out.length))
        out.push(f.createJsxText('\n' + '  '.repeat(depth), true));
      out.push(element(child, depth));
    }
    flush();
    if (block && depth) out.push(f.createJsxText('\n' + '  '.repeat(depth - 1), true));
    return out;
  }
  return children(nodes, vue ? 1 : 0);
}

function renderWcFiles(
  nodes: readonly PrototypeUsageTreeNode[],
  tagOf: (i: number) => string,
  cssImportPath: string | null,
  setupStatements: readonly ts.Statement[]
): readonly CodeExampleFile[] {
  const propsNodes: ElementProps[] = [];
  const html = markupNodes(nodes, tagOf, propsNodes);
  const script = markupElement(
    'script',
    f.createJsxAttributes([
      markupAttribute('type', 'module'),
      markupAttribute('src', '/src/main.ts'),
    ]),
    []
  );
  const statements: ts.Statement[] = [];
  if (cssImportPath) statements.push(sideEffectImportStatement(cssImportPath));
  if (propsNodes.length > 0) {
    statements.push(...withSetElementPropsImport(setupStatements));
    for (const entry of propsNodes) {
      statements.push(setElementPropsStatement(entry));
    }
  } else {
    statements.push(...setupStatements);
  }

  return [
    { name: 'src/main.ts', lang: 'typescript', code: printStatements(statements) },
    {
      name: 'index.html',
      lang: 'html',
      code: printMarkupList([
        ...html,
        f.createJsxText('\n', true),
        script,
        f.createJsxText('\n', true),
      ]),
    },
  ];
}

/** Renders the page's validated composition tree into parallel per-host application files. */
export function renderPageAppFiles(
  spec: PrototypeUsagePageSpec
): Record<PublicRuntimeId, readonly CodeExampleFile[]> {
  const cssImportPath = spec.family === 'lucide' ? null : './styles/proto-ui-style.css';
  const out = {} as Record<PublicRuntimeId, readonly CodeExampleFile[]>;
  const used = new Set<number>();
  collectUsedItemIndices(spec.tree, used);
  const usedItems = spec.items.filter((_, index) => used.has(index));
  const protoImport =
    spec.mode === 'package'
      ? namedImportStatement(spec.packageImport, [
          ...new Set(usedItems.map((item) => item.prototypeImport)),
        ])
      : null;

  for (const host of HOSTS) {
    const facade = `../proto-ui/components/${host}`;
    if (host === 'wc') {
      const setup = protoImport
        ? [
            ...createHostImportStatements(host),
            protoImport,
            ...usedItems.map((item) =>
              wcRegistrationStatement(item.prototypeImport, item.elementName)
            ),
          ]
        : [sideEffectImportStatement(facade)];
      out.wc = renderWcFiles(spec.tree, (i) => spec.items[i]!.elementName, cssImportPath, setup);
      continue;
    }

    const binding = host === 'react' ? 'reactExport' : 'vueExport';
    const tagOf = (i: number) => spec.items[i]![binding];
    const scriptStatements: ts.Statement[] = [];
    const registrations: ts.ObjectLiteralElementLike[] | undefined =
      host === 'vue2' ? [] : undefined;
    if (cssImportPath) scriptStatements.push(sideEffectImportStatement(cssImportPath));
    if (protoImport) {
      scriptStatements.push(...createHostImportStatements(host), protoImport);
      const adapterStatement = createAppAdapterStatement(host);
      if (adapterStatement) scriptStatements.push(adapterStatement);
      for (const item of usedItems) {
        const component = f.createCallExpression(f.createIdentifier('adapt'), undefined, [
          f.createIdentifier(item.prototypeImport),
        ]);
        if (registrations)
          registrations.push(f.createPropertyAssignment(item.vueExport, component));
        else scriptStatements.push(constBindingStatement(item[binding], component));
      }
    } else {
      const names = usedItems.map((item) => item[binding]);
      scriptStatements.push(namedImportStatement(facade, names));
      if (registrations) {
        for (const name of names) registrations.push(f.createShorthandPropertyAssignment(name));
      }
    }
    if (host === 'react') {
      scriptStatements.push(reactAppStatement(spec.tree, tagOf));
      out.react = [{ name: 'src/App.tsx', lang: 'tsx', code: printStatements(scriptStatements) }];
      continue;
    }
    if (registrations) {
      const components = f.createPropertyAssignment(
        'components',
        f.createObjectLiteralExpression(registrations, true)
      );
      scriptStatements.push(
        f.createExportAssignment(
          undefined,
          false,
          f.createObjectLiteralExpression([components], true)
        )
      );
    }
    const scriptAttrs = [markupAttribute('lang', 'ts')];
    if (host === 'vue') scriptAttrs.unshift(markupAttribute('setup'));
    const script = markupElement('script', f.createJsxAttributes(scriptAttrs), [
      f.createJsxText('\n', true),
      f.createJsxText(printStatements(scriptStatements).trimEnd()),
      f.createJsxText('\n', true),
    ]);
    const template = markupElement(
      'template',
      f.createJsxAttributes([]),
      markupNodes(spec.tree, tagOf)
    );
    const code = printMarkupList([
      script,
      f.createJsxText('\n\n', true),
      template,
      f.createJsxText('\n', true),
    ]);
    out[host] = [{ name: 'src/App.vue', lang: 'vue', code }];
  }
  return out;
}

/** Builds a full PrototypeUsageDefinition from generated page data and real raw source strings. */
export function buildPagePrototypeUsage(
  spec: PrototypeUsagePageSpec,
  sourceCodeByPath: Readonly<Record<string, string>>
): PrototypeUsageDefinition {
  const mode: PrototypeUsageMode = spec.mode;
  let cliId: string | undefined;
  if (mode === 'cli' || mode === 'workspace-source') {
    if (!spec.cliComponent)
      throw new Error(`[PrototypeUsage] Page "${spec.key}" in ${mode} mode requires cliComponent.`);
    const entry = getComponentEntry(spec.cliComponent);
    if (!entry) throw new Error(`[PrototypeUsage] Unknown CLI component "${spec.cliComponent}".`);
    if (Boolean(entry.sourceOnly) !== (mode === 'workspace-source')) {
      throw new Error(
        `[PrototypeUsage] Mode "${mode}" disagrees with registry sourceOnly flag for "${spec.cliComponent}".`
      );
    }
    cliId = spec.cliComponent;
  }

  const readSource = (ref: { fileName: string; sourcePath: string }) => {
    const code = sourceCodeByPath[ref.sourcePath];
    if (typeof code !== 'string' || code.length === 0) {
      throw new Error(
        `[PrototypeUsage] Missing real source text for "${ref.sourcePath}" (page "${spec.key}").`
      );
    }
    return code;
  };

  const appFilesByHost = renderPageAppFiles(spec);
  const hosts: PrototypeUsageHostSource[] = HOSTS.map((host) => {
    const adapter = getAdapter(host)!;
    const targetExport =
      host === 'wc'
        ? mode === 'package'
          ? spec.items[0]!.prototypeImport
          : spec.items[0]!.wcExport
        : host === 'react'
          ? spec.items[0]!.reactExport
          : spec.items[0]!.vueExport;
    return {
      host,
      targetLabel: TARGET_LABELS[host],
      ...(cliId
        ? {
            facadeImport: `../proto-ui/components/${host}`,
            facadePath: `proto-ui/components/${host}/index.ts`,
            facadeCode: renderHostIndex(host, [cliId], {
              language: 'ts',
              sourceMode: mode === 'workspace-source' ? 'workspace' : 'installed',
            }),
          }
        : {}),
      adapterPackage: adapter.packageName,
      adapterFactory: getHostAdapterFactoryName(host),
      targetExport,
      elementTag: host === 'wc' ? spec.items[0]!.elementName : undefined,
      appFiles: appFilesByHost[host],
    };
  });

  return {
    mode,
    ...(cliId ? { cliComponent: cliId } : {}),
    cliVersion: '0.3.0',
    prototypeFileName: spec.primarySource.fileName,
    prototypeSourcePath: spec.primarySource.sourcePath,
    prototypeSourceHref: `https://github.com/Proto-UI/Proto-UI/blob/main/${spec.primarySource.sourcePath}`,
    prototypeCode: readSource(spec.primarySource),
    prototypeSources: spec.extraSources.map((ref) => ({
      fileName: ref.fileName,
      sourcePath: ref.sourcePath,
      code: readSource(ref),
    })),
    packageImport: spec.packageImport,
    prototypeExport: spec.prototypeExport,
    stylePreset: spec.stylePreset ?? null,
    hosts,
  };
}

function hostGuidance(
  h: PrototypeUsageHostSource,
  version: string,
  preset: string | null | undefined,
  locale: Locale,
  mode: PrototypeUsageMode,
  packageImport: string
): string {
  const zh = locale === 'zh-cn';
  let base: string;
  if (mode === 'package') {
    if (h.host === 'wc') {
      base = zh
        ? `引入样式表后用 \`${h.adapterFactory}\` 注册自定义元素，非字符串属性通过 \`setElementProps\` 传入。`
        : `Import the stylesheet and register custom elements with \`${h.adapterFactory}\`; pass non-string props via \`setElementProps\`.`;
    } else if (h.host === 'react') {
      base = zh
        ? `从 \`${packageImport}\` 导入原型，通过 \`${h.adapterFactory}\` 适配为 React 组件。`
        : `Import from \`${packageImport}\` and adapt for React with \`${h.adapterFactory}\`.`;
    } else if (h.host === 'vue') {
      base = zh
        ? `用 \`${h.adapterFactory}\` 适配 \`${packageImport}\` 中的原型，即可在 \`<script setup>\` 中使用。`
        : `Adapt prototypes from \`${packageImport}\` with \`${h.adapterFactory}\` for \`<script setup>\`.`;
    } else {
      base = zh
        ? `适用于 Vue \`2.6.x\`，用 \`${h.adapterFactory}\` 适配后在 \`components\` 中注册。`
        : `For Vue \`2.6.x\`; adapt with \`${h.adapterFactory}\` and register in \`components\`.`;
    }
    return base;
  }

  if (h.host === 'wc') {
    base = zh
      ? `在入口文件引入 \`./styles/proto-ui-style.css\` 和 \`${h.facadeImport}\`，非字符串属性使用 \`setElementProps\` 传入。`
      : `Import \`./styles/proto-ui-style.css\` and \`${h.facadeImport}\` in your entry file; pass non-string props with \`setElementProps\`.`;
  } else if (h.host === 'react') {
    base = zh
      ? `从 \`${h.facadeImport}\` 导入组件，props、事件与 \`ref\` 与常规 React 组件一致。`
      : `Import from \`${h.facadeImport}\`; props, events, and \`ref\` work like standard React components.`;
  } else if (h.host === 'vue') {
    base = zh
      ? `从 \`${h.facadeImport}\` 导入，可直接在 Vue 3 \`<script setup>\` 中使用。`
      : `Import from \`${h.facadeImport}\` for direct use in Vue 3 \`<script setup>\`.`;
  } else {
    base = zh
      ? `适用于 Vue \`2.6.x\`，从 \`${h.facadeImport}\` 导入并在 \`components\` 中注册。`
      : `For Vue \`2.6.x\`; import from \`${h.facadeImport}\` and register in \`components\`.`;
  }

  if (preset === 'brutalist') {
    base += zh
      ? ` 需启用 \`brutalist\` 样式预设（\`npx @proto.ui/cli@${version} init --prototypes brutalist\`）。`
      : ` Requires the \`brutalist\` style preset (\`npx @proto.ui/cli@${version} init --prototypes brutalist\`).`;
  }
  if (mode === 'workspace-source') {
    base += zh
      ? ` 当前组件位于工作区包 \`${packageImport}\`，需先构建工作区。`
      : ` Build the workspace package \`${packageImport}\` before importing.`;
  }
  return base;
}

function buildCompiledTarget(
  def: PrototypeUsageDefinition,
  target: 'gpui' | 'flutter',
  componentName: string,
  sourceFile: CodeExampleFile,
  extraSources: readonly CodeExampleFile[],
  locale: Locale
): {
  files: CodeExampleFile[];
  command: Readonly<{ label: string; code: string; heading: string }>;
  guidance: string;
} {
  const zh = locale === 'zh-cn';
  const isGpui = target === 'gpui';
  const ext = isGpui ? 'rs' : 'dart';
  const outFile = `${snakeCase(componentName)}.${ext}`;
  const langName = isGpui ? 'Rust' : 'Dart';

  return {
    files: [sourceFile, ...extraSources],
    command: {
      label: zh ? '终端' : 'Terminal',
      heading: zh ? '编译' : 'Compile',
      code: `node packages/compiler/src/cli-entry.mjs compile ${def.prototypeSourcePath} --target ${target} --name ${componentName} --out ${outFile}`,
    },
    guidance: zh
      ? `直接编译生成原生 ${langName} 文件 \`${outFile}\`（需 Node 24+），如需对接外部能力可附加 \`--bindings <file>\`。`
      : `Compiles to native ${langName} source \`${outFile}\` (Node 24+); pass \`--bindings <file>\` for app extern bindings.`,
  };
}

export function buildPrototypeUsage(
  def: PrototypeUsageDefinition,
  locale: Locale
): BuiltPrototypeUsage {
  const zh = locale === 'zh-cn';
  const mode: PrototypeUsageMode = def.mode ?? 'cli';
  if (mode === 'cli' && !def.cliComponent) {
    throw new Error('[PrototypeUsage] mode "cli" requires cliComponent.');
  }
  const version = def.cliVersion ?? '0.3.0';
  const files: CodeExamplesByHost = {};
  const commands: NonNullable<CodeExampleProps['commands']> = {};
  const guidance: NonNullable<CodeExampleProps['guidance']> = {};

  const defineLineIndex = def.prototypeCode
    .split('\n')
    .findIndex((line) => line.includes('definePrototype(') || line.includes('definePrototype<'));
  const defineLine = defineLineIndex >= 0 ? String(defineLineIndex + 1) : undefined;

  const seenSourceNames = new Set<string>([def.prototypeFileName]);
  for (const extra of def.prototypeSources ?? []) {
    if (seenSourceNames.has(extra.fileName)) {
      throw new Error(`[PrototypeUsage] Duplicate prototype source file name "${extra.fileName}".`);
    }
    seenSourceNames.add(extra.fileName);
  }

  const sourceFile: CodeExampleFile = {
    name: def.prototypeFileName,
    lang: 'typescript',
    code: def.prototypeCode,
    ...(defineLine ? { highlightLines: defineLine } : {}),
    sourceHref: def.prototypeSourceHref,
  };
  const extraSources: CodeExampleFile[] = (def.prototypeSources ?? []).map((s) => ({
    name: s.fileName,
    lang: 'typescript',
    code: s.code,
    sourceHref: `https://github.com/Proto-UI/Proto-UI/blob/main/${s.sourcePath}`,
  }));

  for (const h of def.hosts) {
    const facadeFile: CodeExampleFile | undefined =
      h.facadePath && h.facadeCode !== undefined
        ? {
            name: h.facadePath,
            lang: 'typescript',
            code: h.facadeCode,
          }
        : undefined;

    const hostFiles: CodeExampleFile[] = [
      ...h.appFiles,
      sourceFile,
      ...(facadeFile ? [facadeFile] : []),
      ...extraSources,
    ];
    const names = new Set<string>();
    for (const file of hostFiles) {
      if (names.has(file.name)) {
        throw new Error(
          `[PrototypeUsage] Duplicate displayed file "${file.name}" for host "${h.host}".`
        );
      }
      names.add(file.name);
    }
    files[h.host] = hostFiles;

    if (mode === 'cli' && def.cliComponent) {
      commands[h.host] = {
        label: zh ? '终端' : 'Terminal',
        code: `npx @proto.ui/cli@${version} add ${h.host} ${def.cliComponent}`,
      };
    }
    guidance[h.host] = hostGuidance(h, version, def.stylePreset, locale, mode, def.packageImport);
  }

  const reactTarget = def.hosts.find((h) => h.host === 'react')?.targetExport;
  const rawName = reactTarget ?? def.prototypeExport;
  const componentName = rawName.charAt(0).toUpperCase() + rawName.slice(1);

  for (const target of ['gpui', 'flutter'] as const) {
    const builtTarget = buildCompiledTarget(
      def,
      target,
      componentName,
      sourceFile,
      extraSources,
      locale
    );
    files[target] = builtTarget.files;
    commands[target] = builtTarget.command;
    guidance[target] = builtTarget.guidance;
  }

  return {
    files,
    commands,
    guidance,
    pendingHosts: [],
    layout: 'browser',
    labels: {
      install: zh ? '安装' : 'Install',
      compile: zh ? '编译' : 'Compile',
      usage: zh ? '示例' : 'Example',
      copy: zh ? '复制' : 'Copy',
      pending: zh ? '开发中' : 'WIP',
      files: zh ? '文件' : 'Files',
      sourceLink: 'GitHub',
    },
  };
}
