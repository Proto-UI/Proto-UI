/** Finite selector-range analysis, view node validation, and extern reachability collection. */
import { isSvgAttribute, isSvgTag, SVG_REQUIRED } from '../../capabilities.ts';
import {
  HTML_TAGS,
  walkReachable,
  type ComponentBody,
  type ExternIR,
  type ViewNode,
} from '../../ir.ts';
import type { ReachedExtern } from './diagnostic.ts';
import { displayKind, repeatCheck, sourceSpanOf } from './shape.ts';
import type { BodyValidationContext, UnitValidationContext } from './types-and-bindings.ts';

export function validateBodyViewNodes(
  unit: UnitValidationContext,
  ctx: BodyValidationContext,
  bodies: readonly ComponentBody[],
  nodes: readonly ViewNode[],
  choiceKeys: (id: string) => ReadonlySet<string> | undefined
): void {
  const { isText } = unit;
  const { body, bodySource, fail, pureRef, actionRef } = ctx;
  if (!['empty', 'fragment', 'element', 'svg', 'slot'].includes(body.view.kind))
    fail('ir-shape', body.view.source ?? bodySource, 'Invalid root view kind.');
  const duplicateSlot = (
    node: ViewNode,
    active: number
  ): { count: number; duplicate?: ViewNode } => {
    if (node.kind === 'slot')
      return active >= 1 ? { count: active + 1, duplicate: node } : { count: 1 };
    if (node.kind === 'element' || node.kind === 'svg' || node.kind === 'fragment') {
      let count = active;
      for (const child of node.children) {
        const next = duplicateSlot(child, count);
        if (next.duplicate) return next;
        count = next.count;
      }
      return { count };
    }
    if (node.kind === 'view-choice') {
      let count = active;
      for (const branch of [node.whenTrue, node.whenFalse]) {
        let branchCount = active;
        for (const child of branch) {
          const next = duplicateSlot(child, branchCount);
          if (next.duplicate) return next;
          branchCount = next.count;
        }
        count = Math.max(count, branchCount);
      }
      return { count };
    }
    return { count: active };
  };
  const duplicate = duplicateSlot(body.view, 0).duplicate;
  if (duplicate)
    fail('ir-shape', duplicate.source ?? body.view.source ?? bodySource, 'Duplicate slot node.');
  const decorations = new Set<string>();
  for (const node of nodes) {
    if (!('decoration' in node)) continue;
    const key = node.decoration;
    if (
      node.kind !== 'element' ||
      node.tag !== 'span' ||
      node.children.length ||
      node.activate !== undefined ||
      node.disabled !== undefined ||
      node.tabIndex !== undefined ||
      node.style !== undefined ||
      body.view.kind !== 'element' ||
      body.view.tag === 'native-control' ||
      !body.view.children.includes(node) ||
      typeof key !== 'string' ||
      !key ||
      decorations.has(key)
    )
      return fail('ir-shape', node.source ?? bodySource, 'Invalid or duplicate decoration leaf.');
    decorations.add(key);
  }
  for (const cap of body.capabilities) {
    if (cap.kind === 'style-rule' && cap.meta && !decorations.has(cap.meta.target))
      fail('ir-shape', cap.source ?? bodySource, 'Unknown decoration target.');
  }
  for (const node of nodes) {
    const nodeSource = node.source ?? bodySource;
    if ((node.kind === 'empty' || node.kind === 'fragment') && node !== body.view)
      fail(
        'ir-shape',
        nodeSource,
        'Empty/fragment TemplateChildren must be the outer template result.'
      );
    if (
      ![
        'empty',
        'fragment',
        'element',
        'text',
        'slot',
        'child',
        'svg',
        'geometry-choice',
        'view-choice',
      ].includes(node.kind)
    )
      fail('ir-shape', nodeSource, `Unknown view node ${displayKind(node.kind)}.`);
    if (node.kind === 'element') {
      if (!HTML_TAGS.includes(node.tag))
        fail('ir-shape', nodeSource, `Invalid element tag ${node.tag}.`);
      if (node.style) pureRef(node.style, nodeSource, 'tokens');
      if (node.disabled) pureRef(node.disabled, nodeSource, 'bool');
      if (node.tabIndex) pureRef(node.tabIndex, nodeSource, 'number');
      if (node.activate) actionRef(node.activate, nodeSource, true);
    }
    if (node.kind === 'text') {
      if (typeof node.value !== 'string')
        fail('ir-shape', nodeSource, 'Text view requires a string value.');
      pureRef(node.value, nodeSource, 'text');
    }
    if (node.kind === 'child') {
      const child =
        bodies.find((component) => component.id === node.component) ??
        fail('unknown-binding', nodeSource, `Unknown component ${node.component}.`);
      pureRef(node.key, nodeSource, 'text');
      const isRepeatedProp = repeatCheck();
      for (const input of node.props) {
        const inputSource = input.source ?? nodeSource;
        const prop =
          child.props.find((prop) => prop.name === input.name) ??
          fail('unknown-binding', inputSource, `Unknown child prop ${input.name}.`);
        if (isRepeatedProp(input.name))
          fail('ir-shape', inputSource, `Duplicate child prop ${input.name}.`);
        pureRef(input.fn, inputSource, prop.type);
        const allowed = prop.options;
        if (Array.isArray(allowed)) {
          const values = choiceKeys(input.fn);
          if (!values?.size || [...values].some((value) => !allowed.includes(value)))
            fail(
              'type-mismatch',
              inputSource,
              `Child prop ${input.name} must stay within its declared enum options.`
            );
        }
      }
    }
    if (node.kind === 'svg') {
      if (!isSvgTag(node.tag)) fail('ir-shape', nodeSource, `Invalid SVG tag ${node.tag}.`);
      if (node.tag !== 'svg' && node.tag !== 'g' && node.children.length > 0)
        fail('ir-shape', nodeSource, `SVG ${node.tag} cannot have children.`);
      for (const child of node.children)
        if (child.kind !== 'svg' && child.kind !== 'geometry-choice')
          fail(
            'ir-shape',
            sourceSpanOf((child as ViewNode).source) ?? nodeSource,
            `Invalid SVG child ${displayKind((child as ViewNode).kind)}.`
          );
      if (node.tag !== 'svg')
        for (const req of SVG_REQUIRED[node.tag])
          if (!node.attributes.some((a) => a.name === req))
            fail('ir-shape', nodeSource, `SVG ${node.tag} requires ${req}.`);
      for (const attr of node.attributes) {
        const attrSource = attr.source ?? nodeSource;
        const fn = pureRef(attr.fn, attrSource);
        if (
          !isSvgAttribute(node.tag, attr.name, isText(fn.binding.type) ? 'text' : fn.binding.type)
        )
          fail('type-mismatch', attrSource, `Invalid SVG attr ${attr.name}.`);
      }
    }
    if (node.kind === 'geometry-choice') {
      const keys = node.cases.map((c) => c.key);
      if (!keys.length || new Set(keys).size !== keys.length)
        fail('ir-shape', nodeSource, 'Duplicate or empty geometry choice case.');
      pureRef(node.selector, nodeSource, 'text');
      const options = choiceKeys(node.selector);
      if (!options || keys.length !== options.size || keys.some((key) => !options.has(key))) {
        fail('ir-shape', nodeSource, 'Geometry choice cases do not match selector values.');
      }
    }
    if (node.kind === 'view-choice') pureRef(node.selector, nodeSource, 'bool');
  }
}

export function collectReachedExterns(
  body: ComponentBody,
  externs: ReadonlyMap<string, ExternIR>,
  externalCount: number,
  reached: Map<string, ReachedExtern>
): void {
  // Every await was checked above. Only the first path to each external binding is needed.
  if (reached.size === externalCount) return;
  walkReachable(body, (stmt, callPath) => {
    if (stmt.kind !== 'await') return;
    const ext = externs.get(stmt.extern)!;
    if (!ext.intrinsic && !reached.has(stmt.extern)) {
      reached.set(stmt.extern, {
        extern: ext,
        source: stmt.source,
        callPath: [...callPath, stmt.extern],
      });
    }
  });
}
