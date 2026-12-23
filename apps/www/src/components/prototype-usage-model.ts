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
  factory,
  printSourceFile,
} from '../../../../packages/cli/src/services/emission/typescript-printer';
import type { PublicRuntimeId } from './PrototypePreviewer/runtimes/ids';
import type {
  CodeExampleFile,
  CodeExampleProps,
  CodeExampleTargetMapping,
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
  mappings: NonNullable<CodeExampleProps['mappings']>;
  guidance: NonNullable<CodeExampleProps['guidance']>;
  pendingHosts: NonNullable<CodeExampleProps['pendingHosts']>;
  layout: 'browser';
  labels: NonNullable<CodeExampleProps['labels']>;
}

function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/_/g, '-')
    .toLowerCase();
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function indentBlock(value: string, pad = '  '): string {
  return value
    .split('\n')
    .map((line) => (line ? pad + line : line))
    .join('\n');
}

const f = factory;

function printStatements(statements: readonly ts.Statement[]): string {
  return printSourceFile(
    f.createSourceFile(
      [...statements],
      f.createToken(ts.SyntaxKind.EndOfFileToken),
      ts.NodeFlags.None
    )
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
  if (typeof value === 'number') {
    return value < 0
      ? f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(-value))
      : f.createNumericLiteral(value);
  }
  if (Array.isArray(value)) {
    return f.createArrayLiteralExpression(value.map(jsonValueExpression), false);
  }
  if (typeof value === 'object') {
    return f.createObjectLiteralExpression(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([key, v]) => {
          const name = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
            ? f.createIdentifier(key)
            : f.createStringLiteral(key);
          return f.createPropertyAssignment(name, jsonValueExpression(v));
        }),
      false
    );
  }
  throw new Error(
    `[PrototypeUsage] Cannot emit non-JSON prop value for setElementProps: ${typeof value}`
  );
}

function constAdaptBindingStatement(localName: string, prototypeImport: string): ts.Statement {
  return f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [
        f.createVariableDeclaration(
          f.createIdentifier(localName),
          undefined,
          undefined,
          f.createCallExpression(f.createIdentifier('adapt'), undefined, [
            f.createIdentifier(prototypeImport),
          ])
        ),
      ],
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

function renderJsxTree(
  nodes: readonly PrototypeUsageTreeNode[],
  tagOf: (i: number) => string
): string {
  return nodes
    .map((node) => {
      if (node.kind === 'text') {
        const text = node.text.trim();
        return /[{}]/.test(text) ? `{${JSON.stringify(text)}}` : escapeText(text);
      }
      const tag = node.isProto ? tagOf(node.itemIdx) : node.tag;
      const attrs: string[] = [];
      if (node.className) attrs.push(`className="${escapeAttr(node.className)}"`);
      if (node.isProto) {
        for (const [key, value] of Object.entries(node.props)) {
          if (value === undefined || value === null) continue;
          if (typeof value === 'string' && !/[<>"\n\r{}&]/.test(value)) {
            attrs.push(`${key}="${value}"`);
          } else {
            attrs.push(`${key}={${JSON.stringify(value)}}`);
          }
        }
      } else {
        for (const [key, value] of Object.entries(node.props)) {
          const name = key === 'tabindex' ? 'tabIndex' : key;
          attrs.push(`${name}="${escapeAttr(String(value))}"`);
        }
      }
      const attrText = attrs.length ? ` ${attrs.join(' ')}` : '';
      const children = node.children.filter(
        (child) => !(child.kind === 'text' && !child.text.trim())
      );
      if (children.length === 0) return `<${tag}${attrText} />`;
      if (children.every((child) => child.kind === 'text')) {
        const text = children
          .map((child) => (child.kind === 'text' ? child.text.trim() : ''))
          .filter(Boolean)
          .join(' ');
        if (!/[{}]/.test(text)) return `<${tag}${attrText}>${escapeText(text)}</${tag}>`;
        return `<${tag}${attrText}>${children
          .map((child) =>
            child.kind === 'text' && child.text.trim()
              ? `{${JSON.stringify(child.text.trim())}}`
              : ''
          )
          .join('')}</${tag}>`;
      }
      const body = children.map((child) => indentBlock(renderJsxTree([child], tagOf))).join('\n');
      return `<${tag}${attrText}>\n${body}\n</${tag}>`;
    })
    .join('\n');
}

function renderTemplateTree(
  nodes: readonly PrototypeUsageTreeNode[],
  tagOf: (i: number) => string
): string {
  return nodes
    .map((node) => {
      if (node.kind === 'text') return escapeText(node.text.trim());
      const tag = node.isProto ? tagOf(node.itemIdx) : node.tag;
      const attrs: string[] = [];
      if (node.className) attrs.push(`class="${escapeAttr(node.className)}"`);
      if (node.isProto) {
        for (const [key, value] of Object.entries(node.props)) {
          if (value === undefined || value === null) continue;
          if (typeof value === 'string' && !/["'\n<>]/.test(value)) {
            attrs.push(`${kebab(key)}="${value}"`);
          } else {
            attrs.push(`:${kebab(key)}="${escapeAttr(JSON.stringify(value))}"`);
          }
        }
      } else {
        for (const [key, value] of Object.entries(node.props)) {
          attrs.push(`${key}="${escapeAttr(String(value))}"`);
        }
      }
      const attrText = attrs.length ? ` ${attrs.join(' ')}` : '';
      const children = node.children.filter(
        (child) => !(child.kind === 'text' && !child.text.trim())
      );
      if (children.length === 0) return `<${tag}${attrText} />`;
      if (children.every((child) => child.kind === 'text')) {
        const text = children
          .map((child) => (child.kind === 'text' ? child.text.trim() : ''))
          .filter(Boolean)
          .join(' ');
        return `<${tag}${attrText}>${escapeText(text)}</${tag}>`;
      }
      const body = children
        .map((child) => indentBlock(renderTemplateTree([child], tagOf)))
        .join('\n');
      return `<${tag}${attrText}>\n${body}\n</${tag}>`;
    })
    .join('\n');
}

function renderWcFiles(
  nodes: readonly PrototypeUsageTreeNode[],
  tagOf: (i: number) => string,
  cssImportPath: string | null,
  setupStatements: readonly ts.Statement[]
): readonly CodeExampleFile[] {
  const propsNodes: { id: string; props: Record<string, unknown> }[] = [];
  let counter = 0;
  const renderHtml = (list: readonly PrototypeUsageTreeNode[]): string =>
    list
      .map((node) => {
        if (node.kind === 'text') return escapeText(node.text.trim());
        const tag = node.isProto ? tagOf(node.itemIdx) : node.tag;
        const attrs: string[] = [];
        if (node.className) attrs.push(`class="${escapeAttr(node.className)}"`);
        if (!node.isProto) {
          for (const [key, value] of Object.entries(node.props)) {
            attrs.push(`${key}="${escapeAttr(String(value))}"`);
          }
        }
        if (node.isProto) {
          const clean: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(node.props)) {
            if (value !== undefined && value !== null) clean[key] = value;
          }
          if (Object.keys(clean).length > 0) {
            const id = `example-node-${++counter}`;
            attrs.push(`id="${id}"`);
            propsNodes.push({ id, props: clean });
          }
        }
        const attrText = attrs.length ? ` ${attrs.join(' ')}` : '';
        const children = node.children.filter(
          (child) => !(child.kind === 'text' && !child.text.trim())
        );
        // Custom elements always use explicit closing tags in HTML documents.
        if (children.length === 0) return `<${tag}${attrText}></${tag}>`;
        if (children.every((child) => child.kind === 'text')) {
          const text = children
            .map((child) => (child.kind === 'text' ? child.text.trim() : ''))
            .filter(Boolean)
            .join(' ');
          return `<${tag}${attrText}>${escapeText(text)}</${tag}>`;
        }
        const body = children.map((child) => indentBlock(renderHtml([child]))).join('\n');
        return `<${tag}${attrText}>\n${body}\n</${tag}>`;
      })
      .join('\n');

  const htmlBody = renderHtml(nodes);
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
      code: `${htmlBody}\n<script type="module" src="/src/main.ts"></script>\n`,
    },
  ];
}

/** Renders the page's validated composition tree into parallel per-host application files. */
export function renderPageAppFiles(
  spec: PrototypeUsagePageSpec
): Record<PublicRuntimeId, readonly CodeExampleFile[]> {
  const cssImportPath = spec.family === 'lucide' ? null : './styles/proto-ui-style.css';
  const out = {} as Record<PublicRuntimeId, readonly CodeExampleFile[]>;

  if (spec.mode !== 'package') {
    for (const host of HOSTS) {
      const used = new Set<number>();
      collectUsedItemIndices(spec.tree, used);
      const usedItems = spec.items.filter((_, index) => used.has(index));
      if (host === 'react') {
        const tagOf = (i: number) => spec.items[i]!.reactExport;
        const names = usedItems.map((item) => item.reactExport);
        const scriptStatements: ts.Statement[] = [];
        if (cssImportPath) scriptStatements.push(sideEffectImportStatement(cssImportPath));
        scriptStatements.push(namedImportStatement('../proto-ui/components/react', names));
        const script = printStatements(scriptStatements).trimEnd();
        const code = `${script}\n\nexport default function App() {\n  return (\n${indentBlock(
          renderJsxTree(spec.tree, tagOf),
          '    '
        )}\n  );\n}\n`;
        out[host] = [{ name: 'src/App.tsx', lang: 'tsx', code }];
      } else if (host === 'vue') {
        const tagOf = (i: number) => spec.items[i]!.vueExport;
        const names = usedItems.map((item) => item.vueExport);
        const scriptStatements: ts.Statement[] = [];
        if (cssImportPath) scriptStatements.push(sideEffectImportStatement(cssImportPath));
        scriptStatements.push(namedImportStatement('../proto-ui/components/vue', names));
        const script = printStatements(scriptStatements).trimEnd();
        const tpl = indentBlock(renderTemplateTree(spec.tree, tagOf));
        out[host] = [
          {
            name: 'src/App.vue',
            lang: 'vue',
            code: `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n${tpl}\n</template>\n`,
          },
        ];
      } else if (host === 'vue2') {
        const tagOf = (i: number) => spec.items[i]!.vueExport;
        const names = usedItems.map((item) => item.vueExport);
        const scriptStatements: ts.Statement[] = [];
        if (cssImportPath) scriptStatements.push(sideEffectImportStatement(cssImportPath));
        scriptStatements.push(namedImportStatement('../proto-ui/components/vue2', names));
        const script = printStatements(scriptStatements).trimEnd();
        const tpl = indentBlock(renderTemplateTree(spec.tree, tagOf));
        const components = names.map((name) => `    ${name},`).join('\n');
        out[host] = [
          {
            name: 'src/App.vue',
            lang: 'vue',
            code: `<script lang="ts">\n${script}\n\nexport default {\n  components: {\n${components}\n  },\n};\n</script>\n\n<template>\n${tpl}\n</template>\n`,
          },
        ];
      } else {
        const tagOf = (i: number) => spec.items[i]!.elementName;
        out[host] = renderWcFiles(spec.tree, tagOf, cssImportPath, [
          sideEffectImportStatement('../proto-ui/components/wc'),
        ]);
      }
    }
    return out;
  }

  // Direct package mode: bind prototypes through shared adapter AST helpers.
  for (const host of HOSTS) {
    const used = new Set<number>();
    collectUsedItemIndices(spec.tree, used);
    const usedItems = spec.items.filter((_, index) => used.has(index));
    const importNames = [...new Set(usedItems.map((item) => item.prototypeImport))];
    const protoImport = namedImportStatement(spec.packageImport, importNames);
    if (host === 'react' || host === 'vue') {
      const tagOf = (i: number) => spec.items[i]!.reactExport;
      const scriptStatements: ts.Statement[] = [];
      if (cssImportPath) scriptStatements.push(sideEffectImportStatement(cssImportPath));
      scriptStatements.push(...createHostImportStatements(host), protoImport);
      const adapterStatement = createAppAdapterStatement(host);
      if (adapterStatement) scriptStatements.push(adapterStatement);
      for (const item of usedItems) {
        scriptStatements.push(constAdaptBindingStatement(item.reactExport, item.prototypeImport));
      }
      const script = printStatements(scriptStatements).trimEnd();
      if (host === 'react') {
        const jsx = renderJsxTree(spec.tree, tagOf);
        out[host] = [
          {
            name: 'src/App.tsx',
            lang: 'tsx',
            code: `${script}\n\nexport default function App() {\n  return (\n${indentBlock(
              jsx,
              '    '
            )}\n  );\n}\n`,
          },
        ];
      } else {
        const tpl = indentBlock(renderTemplateTree(spec.tree, tagOf));
        out[host] = [
          {
            name: 'src/App.vue',
            lang: 'vue',
            code: `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n${tpl}\n</template>\n`,
          },
        ];
      }
    } else if (host === 'vue2') {
      const tagOf = (i: number) => spec.items[i]!.vueExport;
      const scriptStatements: ts.Statement[] = [];
      if (cssImportPath) scriptStatements.push(sideEffectImportStatement(cssImportPath));
      scriptStatements.push(...createHostImportStatements(host), protoImport);
      const adapterStatement = createAppAdapterStatement(host);
      if (adapterStatement) scriptStatements.push(adapterStatement);
      const script = printStatements(scriptStatements).trimEnd();
      const compLines = usedItems.map(
        (item) => `    ${item.vueExport}: adapt(${item.prototypeImport}),`
      );
      const tpl = indentBlock(renderTemplateTree(spec.tree, tagOf));
      out[host] = [
        {
          name: 'src/App.vue',
          lang: 'vue',
          code: `<script lang="ts">\n${script}\n\nexport default {\n  components: {\n${compLines.join(
            '\n'
          )}\n  },\n};\n</script>\n\n<template>\n${tpl}\n</template>\n`,
        },
      ];
    } else {
      const tagOf = (i: number) => spec.items[i]!.elementName;
      const setupStatements: ts.Statement[] = [...createHostImportStatements(host), protoImport];
      for (const item of usedItems) {
        setupStatements.push(wcRegistrationStatement(item.prototypeImport, item.elementName));
      }
      out[host] = renderWcFiles(spec.tree, tagOf, cssImportPath, setupStatements);
    }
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
        ? spec.items[0]!.wcExport
        : host === 'react'
          ? spec.items[0]!.reactExport
          : spec.items[0]!.vueExport;
    const packageTargetExport =
      host === 'wc' ? spec.items[0]!.prototypeImport : spec.items[0]!.reactExport;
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
      targetExport: mode === 'package' ? packageTargetExport : targetExport,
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

function appFileHint(
  h: PrototypeUsageHostSource,
  file: CodeExampleFile,
  locale: Locale,
  mode: PrototypeUsageMode,
  packageImport: string
): string {
  if (file.hint) return file.hint;
  const zh = locale === 'zh-cn';
  if (file.name === 'src/main.ts') {
    if (mode === 'package') {
      const tagPhrase = h.elementTag ? `（如 \`<${h.elementTag}>\`）` : '';
      const tagPhraseEn = h.elementTag ? ` (such as \`<${h.elementTag}>\`)` : '';
      return zh
        ? `应用入口：导入样式表后通过 \`AdaptToWebComponent\` 注册来自 \`${packageImport}\` 的自定义元素${tagPhrase}，并用 \`setElementProps\` 传入原型 props。`
        : `Application entry: imports the stylesheet, registers custom elements from \`${packageImport}\` with \`AdaptToWebComponent\`${tagPhraseEn}, and passes prototype props with \`setElementProps\`.`;
    }
    return zh
      ? `应用入口：导入一次生成的样式表并加载本地封装 \`${h.facadeImport}\`，注册该组件所需的自定义元素标签。`
      : `Application entry: imports the generated stylesheet once and loads \`${h.facadeImport}\`, registering the custom element tags used by this component.`;
  }
  if (file.lang === 'html') {
    return zh
      ? `页面标记：使用自定义元素标签组合原型部件，模块脚本 \`/src/main.ts\` 负责注册元素并设置对应 props。`
      : `Page markup: composes custom-element tags for the prototype parts while the module entry \`/src/main.ts\` registers elements and applies their props.`;
  }
  if (file.lang === 'css') {
    return zh
      ? `应用自有样式：用普通 CSS 类补充示例布局与组件外观。`
      : `Application-owned CSS: plain classes style the example layout and component appearance.`;
  }
  if (mode === 'package') {
    if (h.host === 'react') {
      return zh
        ? `React 应用代码：从 \`${packageImport}\` 导入原型并用 \`${h.adapterPackage}\` 的 \`${h.adapterFactory}\` 适配为 React 组件后渲染。`
        : `React app code: imports prototypes from \`${packageImport}\`, adapts them into React components with \`${h.adapterFactory}\` from \`${h.adapterPackage}\`, and renders them.`;
    }
    if (h.host === 'vue') {
      return zh
        ? `Vue 3 应用代码：在 \`<script setup>\` 中用 \`${h.adapterFactory}\` 适配 \`${packageImport}\` 的原型导出，并在模板中绑定 props 与事件。`
        : `Vue 3 app code: adapts prototype exports from \`${packageImport}\` with \`${h.adapterFactory}\` in \`<script setup>\` and binds props and events in the template.`;
    }
    return zh
      ? `Vue 2.6 应用代码：用 \`${h.adapterFactory}\` 适配 \`${packageImport}\` 的原型导出并通过组件选项注册，在模板中绑定属性与事件。`
      : `Vue 2.6 app code: adapts prototype exports from \`${packageImport}\` with \`${h.adapterFactory}\`, registers them in component options, and binds attributes and events in the template.`;
  }
  if (h.host === 'react') {
    return zh
      ? `React 应用代码：从本地封装 \`${h.facadeImport}\` 导入组件，以 JSX 属性传入原型 props，并使用 React 事件监听。`
      : `React app code: imports components from the local facade \`${h.facadeImport}\`, passes prototype props as JSX attributes, and handles React events.`;
  }
  if (h.host === 'vue') {
    return zh
      ? `Vue 3 应用代码：从本地封装 \`${h.facadeImport}\` 导入组件，在模板中绑定 props 与事件。`
      : `Vue 3 app code: imports components from the local facade \`${h.facadeImport}\` and binds props and events in the template.`;
  }
  return zh
    ? `Vue 2.6 应用代码：从本地封装 \`${h.facadeImport}\` 导入并注册组件，在模板中绑定属性与事件。`
    : `Vue 2.6 app code: imports and registers components from the local facade \`${h.facadeImport}\` and binds attributes and events in the template.`;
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
        ? `适用于带打包器的 Web 应用：在入口模块加载样式并用 \`${h.adapterFactory}\` 注册标签后，在 HTML 中使用自定义元素，并用 \`setElementProps\`（来自 \`${h.adapterPackage}\`）传入复杂属性。`
        : `For bundled web apps: load the stylesheet in your entry module, register tags with \`${h.adapterFactory}\`, render the custom elements in HTML, and pass complex props with \`setElementProps\` from \`${h.adapterPackage}\`.`;
    } else if (h.host === 'react') {
      base = zh
        ? `在应用模块中从 \`${packageImport}\` 导入原型并调用一次 \`${h.adapterFactory}\`（来自 \`${h.adapterPackage}\`）即可复用适配后的组件；props、事件与 \`ref\` 按 React 惯例传入。`
        : `Import prototypes from \`${packageImport}\` in an application module and call \`${h.adapterFactory}\` from \`${h.adapterPackage}\` once to reuse the adapted components. Props, events, and \`ref\` follow React conventions.`;
    } else if (h.host === 'vue') {
      base = zh
        ? `在 Vue 3 SFC（\`<script setup>\`）中导入原型并用 \`${h.adapterFactory}\`（来自 \`${h.adapterPackage}\`）适配后，即可在模板中直接以组件标签使用。`
        : `In a Vue 3 SFC (\`<script setup>\`), import prototypes and adapt them with \`${h.adapterFactory}\` from \`${h.adapterPackage}\`, then use them directly as component tags in the template.`;
    } else {
      base = zh
        ? `需要 Vue \`>=2.6.0 <2.7\`。用 \`${h.adapterFactory}\`（来自 \`${h.adapterPackage}\`）适配原型后，在组件选项 \`components\` 中注册使用（非 \`<script setup>\`）。`
        : `Requires Vue \`>=2.6.0 <2.7\`. Adapt prototypes with \`${h.adapterFactory}\` from \`${h.adapterPackage}\` and register them in the \`components\` option (not \`<script setup>\`).`;
    }
    return base;
  }

  if (h.host === 'wc') {
    base = zh
      ? `适用于带打包器的 Web 应用：在 \`src/main.ts\` 中加载一次 \`./styles/proto-ui-style.css\` 与 \`${h.facadeImport}\`，再在 HTML 中使用对应自定义元素；布尔、数字或对象 props 可通过 \`@proto.ui/adapter-web-component\` 的 \`setElementProps\` 传入。`
      : `For bundled web apps: load \`./styles/proto-ui-style.css\` and \`${h.facadeImport}\` once in \`src/main.ts\`, then render the custom elements in HTML. Pass booleans, numbers, or rich object props with \`setElementProps\` from \`@proto.ui/adapter-web-component\`.`;
  } else if (h.host === 'react') {
    base = zh
      ? `导入路径 \`${h.facadeImport}\` 相对于 \`src/\` 目录指向 \`${h.facadePath}\`；props、事件与 \`ref\` 按 React 组件惯例传入。`
      : `\`${h.facadeImport}\` resolves from \`src/\` to \`${h.facadePath}\`. Props, events, and \`ref\` follow normal React conventions.`;
  } else if (h.host === 'vue') {
    base = zh
      ? `导入路径 \`${h.facadeImport}\` 相对于 \`src/\` 目录指向 \`${h.facadePath}\`；使用 Vue 3 SFC（\`<script setup>\`）与模板事件语法。`
      : `\`${h.facadeImport}\` resolves from \`src/\` to \`${h.facadePath}\`. Use a Vue 3 SFC (\`<script setup>\`) with template bindings.`;
  } else {
    base = zh
      ? `需要 Vue \`>=2.6.0 <2.7\`。导入路径 \`${h.facadeImport}\` 相对于 \`src/\` 目录指向 \`${h.facadePath}\`；使用组件选项注册（非 \`<script setup>\`）。`
      : `Requires Vue \`>=2.6.0 <2.7\`. \`${h.facadeImport}\` resolves from \`src/\` to \`${h.facadePath}\`. Register with component options (not \`<script setup>\`).`;
  }

  if (preset === 'brutalist') {
    base += zh
      ? ` Brutalist 组件要求 \`proto-ui/config.json\` 的样式预设为 \`brutalist\`（初始化时用 \`npx @proto.ui/cli@${version} init --prototypes brutalist\`，或关闭预设后自行提供完整 token）。`
      : ` Brutalist components require the \`brutalist\` preset in \`proto-ui/config.json\` (initialize with \`npx @proto.ui/cli@${version} init --prototypes brutalist\`, or disable presets and supply the full token set).`;
  }
  if (mode === 'workspace-source') {
    base += zh
      ? ` 该组件由工作区源码提供（\`${packageImport}\`），下方本地封装对应工作区生成结果；请在同一源码工作区构建原型包与适配器后使用。`
      : ` This component is provided from workspace source (\`${packageImport}\`), and the local facade below matches workspace generation; build the prototype package and adapter from the same source checkout before use.`;
  }
  return base;
}

function buildTargetMapping(
  def: PrototypeUsageDefinition,
  h: PrototypeUsageHostSource,
  version: string,
  locale: Locale,
  mode: PrototypeUsageMode
): CodeExampleTargetMapping {
  const zh = locale === 'zh-cn';
  const chainRole =
    mode === 'package'
      ? zh
        ? `${h.host === 'wc' ? `注册自定义元素标签 \`<${h.elementTag}>\`` : `封装为本地组件 \`${h.targetExport}\``}`
        : `${h.host === 'wc' ? `registers custom element \`<${h.elementTag}>\`` : `produces local component \`${h.targetExport}\``}`
      : h.elementTag
        ? zh
          ? `导出自定义元素注册项 \`${h.targetExport}\`（标签 \`<${h.elementTag}>\`）等部件入口`
          : `exports \`${h.targetExport}\` (registering \`<${h.elementTag}>\`) and sibling part entries`
        : zh
          ? `导出组件 \`${h.targetExport}\` 等目标入口`
          : `exports \`${h.targetExport}\` and sibling target entries`;

  const sourceClause = zh
    ? `\`${def.packageImport}\` 以 \`${def.prototypeExport}\` 导出原型定义（下方展示 \`${def.prototypeFileName}\` 的真实源码）`
    : `\`${def.packageImport}\` exports the prototype definition as \`${def.prototypeExport}\` (its real source in \`${def.prototypeFileName}\` is shown below)`;

  let summary: string;
  if (mode === 'cli') {
    summary = zh
      ? `${sourceClause}。运行 \`npx @proto.ui/cli@${version} add ${h.host} ${def.cliComponent}\` 后，\`@proto.ui/cli\` 安装原型包与 \`${h.adapterPackage}\` 并生成 \`${h.facadePath}\`（下方封装文件由工作区 \`renderHostIndex\` 实时生成，遵循 0.4 源码发射契约），其中用 \`${h.adapterFactory}\` 把原型适配为 ${h.targetLabel} 入口（${chainRole}）。\`.proto.ts\` 也可由 \`@proto.ui/compiler\` 静态降低为目标代码；当前页面展示已发布的 0.3.0 CLI 本地封装接入路径，浏览器内在线重编译尚未在文档页开放。点击文件步骤或适配步骤即可逐项对照。`
      : `${sourceClause}. Running \`npx @proto.ui/cli@${version} add ${h.host} ${def.cliComponent}\` installs the prototype package and \`${h.adapterPackage}\` and writes \`${h.facadePath}\` (the file below is rendered live by workspace \`renderHostIndex\` under the 0.4 source emission contract), which calls \`${h.adapterFactory}\` to adapt the prototype for ${h.targetLabel} (${chainRole}). The \`.proto.ts\` prototype can also be statically lowered by \`@proto.ui/compiler\`; this page shows the published 0.3.0 CLI local-facade path, and in-browser online recompilation is not yet enabled on these docs pages. Select any file step or the adapter step above to compare them one by one.`;
  } else if (mode === 'workspace-source') {
    summary = zh
      ? `${sourceClause}。该组件属于 workspace-source-only 包，安装版 \`@proto.ui/cli@${version} add\` 不支持此组件，因此这里不展示 \`add\` 命令；下方 \`${h.facadePath}\` 来自 \`@proto.ui/cli\` \`renderHostIndex\` 的 workspace 模式真实生成结果，用 \`${h.adapterFactory}\` 把原型适配为 ${h.targetLabel} 入口（${chainRole}）。\`.proto.ts\` 也可由 \`@proto.ui/compiler\` 静态降低为目标代码；点击源码、封装或应用文件步骤可在下方文件树中直接对照。`
      : `${sourceClause}. This component is workspace-source-only, so the installed \`@proto.ui/cli@${version} add\` command does not support it and no add command is shown; \`${h.facadePath}\` below is the real output of \`@proto.ui/cli\` \`renderHostIndex\` in workspace mode, calling \`${h.adapterFactory}\` to adapt the prototype for ${h.targetLabel} (${chainRole}). The \`.proto.ts\` prototype can also be statically lowered by \`@proto.ui/compiler\`; select the source, facade, or app file steps to compare them in the file tree below.`;
  } else {
    summary = zh
      ? `${sourceClause}。此原型直接从包入口导入，不经过独立 CLI \`add\` 目标；应用代码用 \`${h.adapterPackage}\` 的 \`${h.adapterFactory}\` 将它适配为 ${h.targetLabel} 代码（${chainRole}）。这种包导入加 Adapter 运行时适配与 \`@proto.ui/compiler\` 对 \`.proto.ts\` 的静态降低是两条目标生成路径；点击源码、应用文件步骤或部件源码标签即可在文件树中对照查看。`
      : `${sourceClause}. This prototype is imported directly from its package entry rather than a dedicated CLI add target; the app code adapts it for ${h.targetLabel} with \`${h.adapterFactory}\` from \`${h.adapterPackage}\` (${chainRole}). This package-plus-Adapter runtime binding and static lowering of \`.proto.ts\` by \`@proto.ui/compiler\` are two distinct target paths; select the source, app file steps, or part source labels to compare them in the file tree.`;
  }

  const steps: {
    label: string;
    value: string;
    fileName?: string;
    commandAnchor?: boolean;
  }[] = [
    {
      label: zh ? '原型源码' : 'Proto source',
      value: def.prototypeFileName,
      fileName: def.prototypeFileName,
    },
    {
      label:
        mode === 'cli'
          ? 'CLI + Adapter'
          : mode === 'workspace-source'
            ? zh
              ? '工作区 + Adapter'
              : 'Workspace + Adapter'
            : zh
              ? '包 + Adapter'
              : 'Package + Adapter',
      value: `${h.adapterPackage} (${h.adapterFactory})`,
      ...(mode === 'cli' ? { commandAnchor: true } : {}),
    },
  ];
  if (mode !== 'package' && h.facadePath) {
    steps.push({
      label:
        mode === 'workspace-source'
          ? zh
            ? '工作区封装'
            : 'Workspace facade'
          : zh
            ? '本地封装'
            : 'Local facade',
      value: h.facadePath,
      fileName: h.facadePath,
    });
  }
  steps.push({
    label: zh ? '应用文件' : 'App file',
    value: h.appFiles[0]!.name,
    fileName: h.appFiles[0]!.name,
  });

  const sourceFiles = (def.prototypeSources ?? []).map((s) => ({
    label: s.fileName,
    fileName: s.fileName,
  }));

  return {
    title: `${def.prototypeFileName} → ${h.targetLabel}`,
    summary,
    steps,
    ...(sourceFiles.length > 0 ? { sourceFiles } : {}),
    concepts: [
      {
        slug: 'prototype',
        label: zh ? 'Prototype（原型）' : 'Prototype',
        summary: zh
          ? `\`${def.prototypeFileName}\` 中的原型定义（导出 \`${def.prototypeExport}\`）只声明一次结构、props 与交互，在 ${h.targetLabel} 页签中对应 \`${h.targetExport}\` 等目标入口。`
          : `The prototype defined in \`${def.prototypeFileName}\` (exporting \`${def.prototypeExport}\`) declares structure, props, and interactions once and maps to target entries such as \`${h.targetExport}\` in ${h.targetLabel}.`,
      },
      {
        slug: 'adapter',
        label: zh ? 'Adapter（适配器）' : 'Adapter',
        summary: zh
          ? `\`${h.adapterPackage}\` 的 \`${h.adapterFactory}\` 负责把原型协议翻译成 ${h.targetLabel} 的 props、事件与挂载方式；切换上方目标页签可比较不同 Adapter 的生成结果。`
          : `\`${h.adapterFactory}\` from \`${h.adapterPackage}\` translates prototype contracts into ${h.targetLabel} props, events, and mounting; switch target tabs above to compare adapters.`,
      },
      {
        slug: 'host',
        label: zh ? 'Host（宿主）' : 'Host',
        summary: zh
          ? `当前目标宿主为 ${h.targetLabel}：应用代码使用 \`${h.targetExport}\` 等入口${h.elementTag ? `，对应自定义元素标签 \`<${h.elementTag}>\`` : ''}。`
          : `The selected target host is ${h.targetLabel}: application code consumes \`${h.targetExport}\` and its sibling entries${h.elementTag ? `, rendered through custom element tags such as \`<${h.elementTag}>\`` : ''}.`,
      },
    ],
    sourceHref: def.prototypeSourceHref,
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
  const mappings: NonNullable<CodeExampleProps['mappings']> = {};
  const guidance: NonNullable<CodeExampleProps['guidance']> = {};

  const defineLineIndex = def.prototypeCode
    .split('\n')
    .findIndex((line) => line.includes('definePrototype(') || line.includes('definePrototype<'));
  const defineLine = defineLineIndex >= 0 ? String(defineLineIndex + 1) : undefined;
  const primaryIsProtoFile = def.prototypeFileName.endsWith('.proto.ts');

  const seenSourceNames = new Set<string>([def.prototypeFileName]);
  for (const extra of def.prototypeSources ?? []) {
    if (seenSourceNames.has(extra.fileName)) {
      throw new Error(`[PrototypeUsage] Duplicate prototype source file name "${extra.fileName}".`);
    }
    seenSourceNames.add(extra.fileName);
  }

  for (const h of def.hosts) {
    const appFiles = h.appFiles.map((file) => ({
      ...file,
      hint: appFileHint(h, file, locale, mode, def.packageImport),
    }));
    const sourceFile: CodeExampleFile = {
      name: def.prototypeFileName,
      lang: 'typescript',
      code: def.prototypeCode,
      ...(defineLine ? { highlightLines: defineLine } : {}),
      hint: primaryIsProtoFile
        ? zh
          ? `共享原型源码（仓库路径 \`${def.prototypeSourcePath}\`）：声明 props、状态、事件、组合与样式规则，与目标框架无关；各目标页签中这份源码完全相同。`
          : `Shared prototype source (repo path \`${def.prototypeSourcePath}\`): declares props, state, events, composition, and style rules independently of any framework. Identical across all target tabs.`
        : zh
          ? `原型源码入口（仓库路径 \`${def.prototypeSourcePath}\`）：绑定并导出该组件的原型定义，与对应工厂源码一起构成完整定义；各目标页签展示同一份真实文件。`
          : `Prototype source entry (repo path \`${def.prototypeSourcePath}\`): binds and exports this component's prototype definitions together with its factory source below. The same real file appears in every target tab.`,
    };
    const extraSources: CodeExampleFile[] = (def.prototypeSources ?? []).map((s) => ({
      name: s.fileName,
      lang: 'typescript',
      code: s.code,
      hint: zh
        ? `关联原型源码（仓库路径 \`${s.sourcePath}\`）：部件原型定义或共享工厂实现，与主原型文件共同解释上方应用的部件组合。`
        : `Related prototype source (repo path \`${s.sourcePath}\`): part prototype definition or shared factory implementation behind the composition used by the app files above.`,
    }));
    const facadeFile: CodeExampleFile | undefined =
      h.facadePath && h.facadeCode !== undefined
        ? {
            name: h.facadePath,
            lang: 'typescript',
            code: h.facadeCode,
            hint:
              mode === 'workspace-source'
                ? zh
                  ? `CLI workspace 模式生成的本地封装：调用 \`${h.adapterPackage}\` 的 \`${h.adapterFactory}\` 绑定 \`${def.packageImport}\` 中的原型导出，产出 \`${h.targetExport}\` 等组件入口。`
                  : `Local facade from CLI workspace-mode generation: calls \`${h.adapterFactory}\` from \`${h.adapterPackage}\` to bind prototype exports from \`${def.packageImport}\` into \`${h.targetExport}\` and sibling entries.`
                : zh
                  ? `CLI 生成的本地封装（请勿手改）：调用 \`${h.adapterPackage}\` 的 \`${h.adapterFactory}\` 绑定原型导出，产出 \`${h.targetExport}\` 等入口。切换上方目标页签可对比不同 Adapter 的生成结果。`
                  : `Generated by the CLI (do not edit): calls \`${h.adapterFactory}\` from \`${h.adapterPackage}\` to bind prototype exports into \`${h.targetExport}\` and sibling entries. Switch target tabs above to compare adapters.`,
          }
        : undefined;

    const hostFiles: CodeExampleFile[] = [
      ...appFiles,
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
    mappings[h.host] = buildTargetMapping(def, h, version, locale, mode);
    guidance[h.host] = hostGuidance(h, version, def.stylePreset, locale, mode, def.packageImport);
  }

  const pendingHosts: NonNullable<CodeExampleProps['pendingHosts']> = [
    {
      id: 'gpui',
      label: 'GPUI',
      message: zh
        ? '编译器已支持 GPUI 目标，但 GPUI 尚不是已发布的官方 Adapter 包，也没有稳定的 CLI add 目标，因此这里只标注 WIP 状态而不编造本地封装文件。'
        : 'WIP. The compiler supports the GPUI target, but GPUI is not a published official Adapter package and has no stable CLI add target, so only its status is shown without invented local facade files.',
    },
    {
      id: 'qt',
      label: 'Qt',
      message: zh
        ? 'Qt 尚未列入当前编译器支持的目标，也没有官方 Adapter 包或 CLI add 目标；此处仅说明支持状态，不提供虚构代码或命令。'
        : 'WIP. Qt is not among the compiler’s current targets and has no official Adapter package or CLI add target; only its status is stated here, without invented code or commands.',
    },
    {
      id: 'flutter',
      label: 'Flutter',
      message: zh
        ? '编译器已支持 Flutter 目标，但尚没有已发布的 Flutter Adapter 包或 CLI add 目标来生成应用内本地封装，因此这里只标注 WIP 状态而不编造封装或安装命令。'
        : 'WIP. The compiler supports the Flutter target, but there is no published Flutter Adapter package or CLI add target generating local app facades yet, so no facade files or install commands are invented.',
    },
  ];

  return {
    files,
    commands,
    mappings,
    guidance,
    pendingHosts,
    layout: 'browser',
    labels: {
      install: zh ? '安装命令' : 'Install command',
      usage: zh ? '用法文件' : 'Usage files',
      copy: zh ? '复制' : 'Copy',
      pending: zh ? '开发中' : 'WIP',
      overflow: zh ? '横向滚动查看所有目标 →' : 'Scroll to see all targets →',
      files: zh ? '相关文件' : 'Files',
      mapping: zh ? '原型到目标映射' : 'Source-to-target mapping',
      sourceLink: zh ? '在 GitHub 查看原型源码 ↗' : 'View prototype source on GitHub ↗',
      partSources: zh ? '部件与关联源码' : 'Part and related sources',
    },
  };
}
