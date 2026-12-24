/** Finite selector-range analysis, view node validation, and extern reachability collection. */
import { isSvgAttribute, isSvgTag, SVG_REQUIRED } from '../../capabilities.ts';
import {
  HTML_TAGS,
  walkReachable,
  type ComponentBody,
  type Expr,
  type ExternIR,
  type Stmt,
  type ViewNode,
} from '../../ir.ts';
import type { ReachedExtern } from './diagnostic.ts';
import { displayKind, repeatCheck, sourceSpanOf } from './shape.ts';
import type { BodyValidationContext, UnitValidationContext } from './types-and-bindings.ts';

export function createChoiceKeysAnalyzer(
  unit: UnitValidationContext,
  ctx: BodyValidationContext
): (id: string) => ReadonlySet<string> | undefined {
  const { dtOf } = unit;
  const { fns, props } = ctx;
  // Geometry selectors and child enum inputs need a finite range for every returned value.
  // A behavior without parameters has one range: every cycle through it was rejected above.
  const ranges = new Map<string, ReadonlySet<string> | undefined>();
  return (id: string): ReadonlySet<string> | undefined => {
    function keysOfBehavior(
      fnId: string,
      params: ReadonlyMap<string, ReadonlySet<string>>,
      active: ReadonlySet<string>
    ): ReadonlySet<string> | undefined {
      if (fns.get(fnId)?.params.length) return readRange(fnId, params, active);
      if (!ranges.has(fnId)) ranges.set(fnId, readRange(fnId, params, active));
      return ranges.get(fnId);
    }

    function readRange(
      fnId: string,
      params: ReadonlyMap<string, ReadonlySet<string>>,
      active: ReadonlySet<string>
    ): ReadonlySet<string> | undefined {
      const fn = fns.get(fnId);
      if (!fn || fn.phase !== 'pure' || active.has(fnId)) return undefined;
      const resultType = dtOf(fn.binding.type);
      if (resultType?.kind === 'text-literal') return new Set([resultType.value]);
      const nextActive = new Set(active).add(fnId);
      const keys = new Set<string>();
      /** Whether the statements can complete; undefined when a value they return is not known. */
      function keysOfStmts(
        stmts: readonly Stmt[],
        locals: ReadonlyMap<string, Expr>
      ): boolean | undefined {
        let current = locals;
        for (const stmt of stmts) {
          if (stmt.kind === 'let') {
            current = new Map(current).set(stmt.binding.id, stmt.value);
          } else if (stmt.kind === 'return') {
            const value =
              stmt.value && keysOfExpr(stmt.value, current, params, nextActive, new Set());
            value?.forEach((key) => keys.add(key));
            return value && false;
          } else if (stmt.kind === 'fail') return false;
          else if (stmt.kind === 'if' || stmt.kind === 'match') {
            const arms =
              stmt.kind === 'if' ? [stmt.then, stmt.else] : stmt.cases.map((arm) => arm.body);
            if (!arms.length) return undefined;
            let completes = false;
            for (const arm of arms) {
              const armCompletes = keysOfStmts(arm, current);
              if (armCompletes === undefined) return undefined;
              completes ||= armCompletes;
            }
            if (!completes) return false;
          } else return undefined;
        }
        return true;
      }
      return keysOfStmts(fn.body, new Map()) === false && keys.size ? keys : undefined;
    }

    function keysOfExpr(
      expr: Expr,
      locals: ReadonlyMap<string, Expr>,
      params: ReadonlyMap<string, ReadonlySet<string>>,
      active: ReadonlySet<string>,
      seenLocals: ReadonlySet<string>
    ): ReadonlySet<string> | undefined {
      if (expr.kind === 'lit')
        return expr.value.kind === 'text' ? new Set([expr.value.value]) : undefined;
      if (expr.kind === 'prop') {
        const prop = props.get(expr.id);
        const type = dtOf(prop?.type);
        if (type?.kind === 'text-literal') return new Set([type.value]);
        return prop?.options ? new Set(prop.options) : undefined;
      }
      if (expr.kind === 'ref') {
        const local = locals.get(expr.id);
        if (local) {
          if (seenLocals.has(expr.id)) return undefined;
          return keysOfExpr(local, locals, params, active, new Set(seenLocals).add(expr.id));
        }
        const param = params.get(expr.id);
        return param ? new Set(param) : undefined;
      }
      if (expr.kind === 'derived')
        return keysOfBehavior(expr.id, new Map<string, ReadonlySet<string>>(), active);
      if (expr.kind === 'call') {
        const callee = fns.get(expr.fn);
        const argKeys = new Map<string, ReadonlySet<string>>();
        if (callee) {
          for (let i = 0; i < callee.params.length && i < expr.args.length; i++) {
            const keys = keysOfExpr(expr.args[i]!, locals, params, active, seenLocals);
            if (keys) argKeys.set(callee.params[i]!.id, keys);
          }
        }
        return keysOfBehavior(expr.fn, argKeys, active);
      }
      if (expr.kind === 'cond') {
        const thenKeys = keysOfExpr(expr.then, locals, params, active, seenLocals);
        if (!thenKeys) return undefined;
        const elseKeys = keysOfExpr(expr.else, locals, params, active, seenLocals);
        if (!elseKeys) return undefined;
        return new Set([...thenKeys, ...elseKeys]);
      }
      return undefined;
    }

    return keysOfBehavior(id, new Map<string, ReadonlySet<string>>(), new Set<string>());
  };
}

export function validateBodyViewNodes(
  unit: UnitValidationContext,
  ctx: BodyValidationContext,
  bodies: readonly ComponentBody[],
  nodes: readonly ViewNode[],
  choiceKeys: (id: string) => ReadonlySet<string> | undefined
): void {
  const { isText } = unit;
  const { body, bodySource, fail, pureRef, actionRef } = ctx;
  if (!['element', 'svg', 'slot'].includes(body.view.kind))
    fail('ir-shape', body.view.source ?? bodySource, 'Invalid root view kind.');
  let slots = 0;
  for (const node of nodes) {
    const nodeSource = node.source ?? bodySource;
    if (!['element', 'text', 'slot', 'child', 'svg', 'geometry-choice'].includes(node.kind))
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
    if (node.kind === 'slot' && ++slots > 1) fail('ir-shape', nodeSource, 'Duplicate slot node.');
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
