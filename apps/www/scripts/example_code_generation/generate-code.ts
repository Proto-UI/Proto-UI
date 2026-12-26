import ts from 'typescript';
import {
  factory as f,
  numberExpression,
} from '../../../../packages/cli/src/services/emission/typescript-printer.js';
import type { DemoChild, DemoSpec } from '../../src/components/PrototypePreviewer/demo-types.js';
import { generatePrototypeMapping, getPrefix, resolveImportPath } from './generate-prototype.js';
import { formatSource, namedImport, printStatements } from './source.js';

type Components = ReadonlyMap<string, string>;
type HostImports = { components: Components; path: string };
type Target = { runtime: 'wc' } | { runtime: 'react' | 'vue'; components: Components };

const markupPrinter = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
const markupFile = f.createSourceFile(
  [],
  f.createToken(ts.SyntaxKind.EndOfFileToken),
  ts.NodeFlags.None
);

function printMarkup(node: ts.JsxChild | ts.JsxAttributes): string {
  return markupPrinter.printNode(ts.EmitHint.Unspecified, node, markupFile);
}

function escapeMarkup(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function jsonExpression(value: unknown): ts.Expression {
  if (value === null) return f.createNull();
  if (typeof value === 'string') return f.createStringLiteral(value);
  if (typeof value === 'number') {
    return Number.isFinite(value) ? numberExpression(value) : f.createNull();
  }
  if (typeof value === 'boolean') return value ? f.createTrue() : f.createFalse();
  if (Array.isArray(value)) return f.createArrayLiteralExpression(value.map(jsonExpression));
  if (typeof value !== 'object') throw new Error('[generate-code] Expected a JSON prop value.');
  return f.createObjectLiteralExpression(
    Object.entries(value).map(([key, item]) => {
      const name = f.createStringLiteral(key);
      return f.createPropertyAssignment(
        key === '__proto__' ? f.createComputedPropertyName(name) : name,
        jsonExpression(item)
      );
    })
  );
}

function attributes(runtime: Target['runtime'], props: Record<string, unknown>) {
  const result: ts.JsxAttribute[] = [];
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol') continue;
    if (runtime === 'wc' && value === false) continue;
    if (!/^[A-Za-z_$][\w$-]*$/.test(key)) {
      throw new Error(`[generate-code] Invalid attribute name: ${key}`);
    }
    let name = runtime === 'wc' ? key.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase() : key;
    let initializer: ts.JsxAttributeValue | undefined;
    if (value !== true) {
      if (runtime === 'react' && (typeof value !== 'string' || /["\r\n]/.test(value))) {
        initializer = f.createJsxExpression(undefined, jsonExpression(value));
      } else {
        const bound = runtime === 'vue' && typeof value !== 'string';
        if (bound) name = ':' + name;
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        const singleQuote = bound && text.includes('"') && !text.includes("'");
        initializer = f.createStringLiteral(escapeMarkup(text), singleQuote);
      }
    }
    result.push(f.createJsxAttribute(f.createIdentifier(name), initializer));
  }
  return f.createJsxAttributes(result);
}

export function propsToVueAttrs(props: Record<string, unknown>): string {
  return printMarkup(attributes('vue', props));
}

export function propsToReactProps(props: Record<string, unknown>): string {
  return printMarkup(attributes('react', props));
}

export function propsToHtmlAttrs(props: Record<string, unknown>): string {
  return printMarkup(attributes('wc', props));
}

function element(name: string, attrs: ts.JsxAttributes, children: ts.JsxChild[]) {
  const tag = f.createIdentifier(name);
  return f.createJsxElement(
    f.createJsxOpeningElement(tag, undefined, attrs),
    children,
    f.createJsxClosingElement(tag)
  );
}

function componentName(id: string, target: Target): string {
  if (target.runtime === 'wc') {
    if (!/^[\w-]+$/.test(id)) throw new Error(`[generate-code] Invalid WC tag suffix: ${id}`);
    return 'wc-' + id;
  }
  const name = target.components.get(id);
  if (!name) throw new Error(`[generate-code] Missing component mapping for ${id}.`);
  return name;
}

function renderTree(
  node: DemoChild,
  target: Target,
  depth = 0
): ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxText {
  if (typeof node === 'string' || node.kind === 'text') {
    const text = escapeMarkup((typeof node === 'string' ? node : node.text).trim());
    return f.createJsxText(
      target.runtime === 'wc' ? text : text.replaceAll('{', '&#123;').replaceAll('}', '&#125;')
    );
  }
  return renderElement(node, target, depth);
}

function renderElement(
  node: Extract<DemoChild, { kind: 'box' | 'proto' }>,
  target: Target,
  depth: number
): ts.JsxElement | ts.JsxSelfClosingElement {
  const { runtime } = target;
  let tag = 'div';
  let props: Record<string, unknown>;
  if (node.kind === 'proto') {
    tag = componentName(node.prototypeId, target);
    props = node.props ?? {};
  } else {
    props = node.className ? { [runtime === 'react' ? 'className' : 'class']: node.className } : {};
  }
  const attrs = attributes(runtime, props);
  const kids = node.children ?? [];
  const block =
    runtime !== 'react' &&
    (kids.length > 1 || (typeof kids[0] === 'object' && kids[0].kind === 'proto'));
  const children: ts.JsxChild[] = [];
  for (const child of kids) {
    const rendered = renderTree(child, target, depth + 1);
    if (ts.isJsxText(rendered) && !rendered.text) continue;
    if (block) children.push(f.createJsxText('\n' + '  '.repeat(depth + 1)));
    children.push(rendered);
  }
  if (children.length === 0 && node.kind === 'proto' && runtime !== 'wc') {
    return f.createJsxSelfClosingElement(f.createIdentifier(tag), undefined, attrs);
  }
  if (block && children.length) children.push(f.createJsxText('\n' + '  '.repeat(depth)));
  return element(tag, attrs, children);
}

// CLI examples consume one host facade. Standalone examples import each family separately.
function buildImports(components: Components, path?: string): ts.ImportDeclaration[] {
  const groups = new Map<string, Set<string>>();
  for (const [id, name] of components) {
    const from = path ?? resolveImportPath(getPrefix(id));
    let names = groups.get(from);
    if (!names) {
      names = new Set();
      groups.set(from, names);
    }
    names.add(name);
  }
  return Array.from(groups, ([from, names]) => namedImport(from, [...names].sort()));
}

export function generateVueCode(demo: DemoSpec, host?: HostImports): Promise<string> {
  const components = host?.components ?? generatePrototypeMapping(demo.root);
  const imports = printStatements(buildImports(components, host?.path));
  const script = element('script', attributes('vue', { setup: true, lang: 'ts' }), [
    f.createJsxText(imports),
  ]);
  const template = element('template', f.createJsxAttributes([]), [
    renderTree(demo.root, { runtime: 'vue', components }),
  ]);
  return formatSource([printMarkup(script), printMarkup(template)].join('\n\n'), 'demo.vue');
}

export function generateWebComponentCode(demo: DemoSpec): string {
  return printMarkup(renderTree(demo.root, { runtime: 'wc' }));
}

export function generateReactCode(
  demo: DemoSpec,
  name = 'DemoComponent',
  host?: HostImports
): Promise<string> {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) {
    throw new Error(`[generate-code] Invalid React component name: ${name}`);
  }
  const components = host?.components ?? generatePrototypeMapping(demo.root);
  const body =
    demo.root.kind === 'text'
      ? f.createStringLiteral(demo.root.text.trim())
      : renderElement(demo.root, { runtime: 'react', components }, 0);
  const component = f.createFunctionDeclaration(
    [f.createModifier(ts.SyntaxKind.ExportKeyword)],
    undefined,
    name,
    undefined,
    [],
    undefined,
    f.createBlock([f.createReturnStatement(body)], true)
  );
  return formatSource(
    printStatements([...buildImports(components, host?.path), component]),
    'demo.tsx'
  );
}
