/** Root accessibility attributes, style-rule class merging, and style variables for local TypeScript views. */
import { getSemanticGroupKeyV0 } from '@proto.ui/core';
import ts from 'typescript';
import { createExposeStateWebNameMap } from '@proto.ui/core/internal';
import {
  AUTHORING_ACCESSIBLE_ARIA,
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  type AuthoringAccessibleStateKey,
} from '@proto.ui/core/internal';
import { trivialPureValue, type CapabilityUse, type Expr, type ValueType } from '../../ir.ts';
import type { StylePlanNode, StyleRulePlan, StyleSwitchTable } from '../../middle.ts';
import { call, factory as f, identifier as id, member } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import { invokeBehavior, lowerBodyExpression, readBehavior } from './expressions.ts';
import { capInputFn, exprStmt, type LowerBodyContext } from './types.ts';

/** Root accessibility attributes derived from the shared typed accessible state contract. */
export type RootA11yFact = {
  name: string;
  text?: string;
  fn?: string;
  whenFn?: string;
  mode?:
    | 'text'
    | 'nonempty-text'
    | 'bool'
    | 'flag'
    | 'finite-number'
    | 'table-count'
    | 'positive-int';
};

export function rootA11yFacts(
  acc: CapabilityUse<'accessible'> | undefined,
  behaviors: readonly { binding: { id: string; type: ValueType } }[]
): RootA11yFact[] {
  if (!acc) return [];
  const out: RootA11yFact[] = [];
  if (acc.meta?.id !== undefined) out.push({ name: 'id', text: acc.meta.id });
  else {
    const idFn = capInputFn(acc, 'id');
    if (idFn) out.push({ name: 'id', fn: idFn, mode: 'nonempty-text' });
  }
  if (acc.meta?.role !== undefined) {
    out.push({ name: 'role', text: acc.meta.role });
  } else {
    const roleFn = capInputFn(acc, 'role');
    if (roleFn) out.push({ name: 'role', fn: roleFn, mode: 'nonempty-text' });
  }
  const nameFn = capInputFn(acc, 'name');
  if (nameFn) out.push({ name: 'aria-label', fn: nameFn, mode: 'nonempty-text' });
  const treeHiddenFn = capInputFn(acc, 'treeHidden');
  if (treeHiddenFn) out.push({ name: 'aria-hidden', fn: treeHiddenFn, mode: 'bool' });
  for (const [key, spec] of Object.entries(AUTHORING_ACCESSIBLE_STATE_SPECS) as [
    AuthoringAccessibleStateKey,
    (typeof AUTHORING_ACCESSIBLE_STATE_SPECS)[AuthoringAccessibleStateKey],
  ][]) {
    const fn = capInputFn(acc, key);
    if (!fn) continue;
    const aria = AUTHORING_ACCESSIBLE_ARIA[key];
    if (spec.kind === 'boolean') {
      const whenFn = key === 'multiSelectable' ? capInputFn(acc, 'multiSelectableWhen') : undefined;
      out.push({ name: aria, fn, mode: 'bool', ...(whenFn ? { whenFn } : {}) });
      // Hiding is meaning, so it cannot depend on a stylesheet.
      if (key === 'hidden') out.push({ name: 'hidden', fn, mode: 'flag' });
    } else if (spec.kind === 'bool-or-enum') {
      const fnType = behaviors.find((behavior) => behavior.binding.id === fn)?.binding.type;
      out.push({
        name: aria,
        fn,
        mode: fnType === 'bool' ? 'bool' : key === 'expanded' ? 'nonempty-text' : 'text',
      });
    } else if (spec.kind === 'enum') {
      out.push({
        name: aria,
        fn,
        mode: aria === 'aria-orientation' ? 'nonempty-text' : 'text',
      });
    } else if (spec.kind === 'text') {
      out.push({ name: aria, fn, mode: 'nonempty-text' });
    } else if (spec.kind === 'finite-number') {
      out.push({ name: aria, fn, mode: 'finite-number' });
    } else if (spec.kind === 'table-count') {
      out.push({ name: aria, fn, mode: 'table-count' });
    } else {
      out.push({ name: aria, fn, mode: 'positive-int' });
    }
  }
  if (acc.callback) out.push({ name: 'data-pui-a11y-actions', text: 'activate' });
  return out;
}

function isSimpleMergePlan(plan: StyleRulePlan): boolean {
  if (plan.nodes.length > 4) return false;
  return plan.nodes.every((node) => {
    if (node.kind === 'static' || node.kind === 'dynamic') return true;
    if (node.kind === 'guard')
      return (
        node.body.length === 1 &&
        (node.body[0]!.kind === 'static' || node.body[0]!.kind === 'dynamic')
      );
    return false;
  });
}

// Runtime tokens can collide with any literal group, even across branches.
function hasRuntimeTokens(nodes: readonly StylePlanNode[]): boolean {
  return nodes.some(
    (node) =>
      node.kind === 'dynamic' ||
      (node.kind === 'guard' && hasRuntimeTokens(node.body)) ||
      (node.kind === 'exclusive' && node.branches.some((branch) => hasRuntimeTokens(branch.body)))
  );
}

function createSwitchMap(
  ctx: LowerBodyContext,
  table: StyleSwitchTable,
  index?: (t: string) => ts.NumericLiteral
): string {
  const mapName = ctx.names.take('$tw');
  const entries = table.cases.map(({ key, tokens }) =>
    f.createArrayLiteralExpression([
      f.createStringLiteral(key),
      index
        ? f.createArrayLiteralExpression(tokens.map(index))
        : f.createStringLiteral(tokens.join(' ')),
    ])
  );
  ctx.declarations.push(
    variable(
      mapName,
      f.createNewExpression(
        id('Map'),
        [
          f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
          index
            ? f.createArrayTypeNode(f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword))
            : f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
        ],
        [f.createArrayLiteralExpression(entries)]
      )
    )
  );
  return mapName;
}

export function lowerStyleRuleClassName(
  ctx: LowerBodyContext,
  nodeStyle: string | undefined,
  rules: readonly CapabilityUse<'style-rule'>[]
): ts.Expression {
  const style = trivialPureValue(ctx.functions.get(nodeStyle ?? ''));
  if (!rules.length) {
    return style?.kind === 'lit' && style.value.kind === 'tokens'
      ? f.createStringLiteral(style.value.values.join(' '))
      : call(member(readBehavior(ctx, nodeStyle!), 'join'), [f.createStringLiteral(' ')]);
  }

  const plan = rules[0]?.meta?.target ? undefined : ctx.info.styleRulePlan;
  if (!plan) {
    const input = (rule: CapabilityUse<'style-rule'>, name: string) =>
      readBehavior(ctx, rule.inputs.find((item) => item.name === name)!.fn);
    const tokens = member(
      call(id(ctx.imports.add('@proto.ui/compiler/support/traits', 'mergeTwTokensV0')), [
        f.createArrayLiteralExpression([
          ...(nodeStyle ? [f.createSpreadElement(readBehavior(ctx, nodeStyle))] : []),
          ...rules.map((rule) =>
            f.createSpreadElement(
              f.createParenthesizedExpression(
                f.createConditionalExpression(
                  input(rule, 'when'),
                  undefined,
                  input(rule, 'style'),
                  undefined,
                  f.createArrayLiteralExpression()
                )
              )
            )
          ),
        ]),
      ]),
      'tokens'
    );
    return call(member(tokens, 'join'), [f.createStringLiteral(' ')]);
  }

  if (plan.staticClassName !== undefined) return f.createStringLiteral(plan.staticClassName);

  const derivedOverrides = new Map<string, ts.Expression>();
  for (const derivedId of plan.hoistedDerived) {
    const local = ctx.names.take('$s');
    ctx.renderPreamble.push(
      variable(
        local,
        invokeBehavior(ctx, derivedId, [], ctx.rendered, ctx.bodyParts, derivedOverrides)
      )
    );
    derivedOverrides.set(derivedId, id(local));
  }
  const lowerExpr = (expr: Expr) =>
    lowerBodyExpression(
      ctx,
      expr,
      ctx.rendered,
      new Map(),
      ctx.bodyParts,
      undefined,
      derivedOverrides
    );

  // Conflict-free path: emit pure string expressions with zero mergeTwTokensV0 runtime cost.
  if (!plan.needsMerge) {
    const lowerNodeToString = (node: StylePlanNode): ts.Expression => {
      if (node.kind === 'static') return f.createStringLiteral(node.tokens.join(' '));
      if (node.kind === 'dynamic')
        return call(member(readBehavior(ctx, node.fn), 'join'), [f.createStringLiteral(' ')]);
      if (node.kind === 'guard')
        return f.createConditionalExpression(
          lowerExpr(node.test),
          undefined,
          lowerNodesToString(node.body),
          undefined,
          f.createStringLiteral('')
        );
      if (node.switchOn && node.switchOn.cases.length >= 4) {
        const mapName = createSwitchMap(ctx, node.switchOn);
        return f.createBinaryExpression(
          call(member(id(mapName), 'get'), [lowerExpr(node.switchOn.expr)]),
          ts.SyntaxKind.QuestionQuestionToken,
          f.createStringLiteral('')
        );
      }
      let acc: ts.Expression = f.createStringLiteral('');
      for (let i = node.branches.length - 1; i >= 0; i--) {
        const branch = node.branches[i]!;
        if (!branch.test) {
          acc = lowerNodesToString(branch.body);
        } else {
          acc = f.createConditionalExpression(
            lowerExpr(branch.test),
            undefined,
            lowerNodesToString(branch.body),
            undefined,
            acc
          );
        }
      }
      return acc;
    };

    const lowerNodesToString = (nodes: readonly StylePlanNode[]): ts.Expression => {
      if (nodes.length === 0) return f.createStringLiteral('');
      if (nodes.length === 1) return lowerNodeToString(nodes[0]!);
      return call(
        member(
          call(member(f.createArrayLiteralExpression(nodes.map(lowerNodeToString)), 'filter'), [
            id('Boolean'),
          ]),
          'join'
        ),
        [f.createStringLiteral(' ')]
      );
    };

    return lowerNodesToString(plan.nodes);
  }

  // Conflicting rules: preserve exact mergeTwTokensV0 semantics without Object.freeze or when_N bloat.
  const mergeFn = () => id(ctx.imports.add('@proto.ui/compiler/support/traits', 'mergeTwTokensV0'));

  if (isSimpleMergePlan(plan)) {
    const elements: ts.Expression[] = [];
    for (const node of plan.nodes) {
      if (node.kind === 'static') {
        for (const tok of node.tokens) elements.push(f.createStringLiteral(tok));
      } else if (node.kind === 'dynamic') {
        elements.push(f.createSpreadElement(readBehavior(ctx, node.fn)));
      } else if (node.kind === 'guard') {
        const inner = node.body[0]!;
        const rhs =
          inner.kind === 'static'
            ? f.createArrayLiteralExpression(inner.tokens.map((t) => f.createStringLiteral(t)))
            : readBehavior(ctx, (inner as Extract<StylePlanNode, { kind: 'dynamic' }>).fn);
        elements.push(
          f.createSpreadElement(
            f.createParenthesizedExpression(
              f.createConditionalExpression(
                lowerExpr(node.test),
                undefined,
                rhs,
                undefined,
                f.createArrayLiteralExpression()
              )
            )
          )
        );
      }
    }
    return call(
      member(member(call(mergeFn(), [f.createArrayLiteralExpression(elements)]), 'tokens'), 'join'),
      [f.createStringLiteral(' ')]
    );
  }

  // Structured decision-tree merge for large rule sets: only active branches push tokens.
  const tokensVar = ctx.names.take('$t');
  // Intern literal tokens only if every reachable branch has a closed vocabulary.
  const literals = new Map<string, number>();
  const index = hasRuntimeTokens(plan.nodes)
    ? undefined
    : (token: string) => {
        if (!literals.has(token)) literals.set(token, literals.size);
        return f.createNumericLiteral(literals.get(token)!);
      };
  const pushStatic = (tokens: readonly string[]): ts.Statement => {
    if (index) return exprStmt(call(member(id(tokensVar), 'push'), tokens.map(index)));
    const args =
      tokens.length >= 4
        ? [
            f.createSpreadElement(
              call(member(f.createStringLiteral(tokens.join(' ')), 'split'), [
                f.createStringLiteral(' '),
              ])
            ),
          ]
        : tokens.map((t) => f.createStringLiteral(t));
    return exprStmt(call(member(id(tokensVar), 'push'), args));
  };

  const emitNodes = (nodes: readonly StylePlanNode[]): ts.Statement[] => {
    const out: ts.Statement[] = [];
    for (const node of nodes) {
      if (node.kind === 'static') {
        out.push(pushStatic(node.tokens));
      } else if (node.kind === 'dynamic') {
        out.push(
          exprStmt(
            call(member(id(tokensVar), 'push'), [f.createSpreadElement(readBehavior(ctx, node.fn))])
          )
        );
      } else if (node.kind === 'guard') {
        const bodyStmts = emitNodes(node.body);
        out.push(
          f.createIfStatement(
            lowerExpr(node.test),
            bodyStmts.length === 1 && !ts.isIfStatement(bodyStmts[0]!)
              ? bodyStmts[0]!
              : block(bodyStmts)
          )
        );
      } else if (node.switchOn && node.switchOn.cases.length >= 4) {
        const mapName = createSwitchMap(ctx, node.switchOn, index);
        const matchVar = ctx.names.take('$m');
        const singleToken = node.switchOn.cases.every((c) => c.tokens.length <= 1);
        out.push(
          variable(matchVar, call(member(id(mapName), 'get'), [lowerExpr(node.switchOn.expr)])),
          f.createIfStatement(
            id(matchVar),
            exprStmt(
              call(member(id(tokensVar), 'push'), [
                index
                  ? f.createSpreadElement(id(matchVar))
                  : singleToken
                    ? id(matchVar)
                    : f.createSpreadElement(
                        call(member(id(matchVar), 'split'), [f.createStringLiteral(' ')])
                      ),
              ])
            )
          )
        );
      } else {
        let chain: ts.Statement | undefined;
        for (let i = node.branches.length - 1; i >= 0; i--) {
          const branch = node.branches[i]!;
          const bodyStmts = emitNodes(branch.body);
          const branchStmt =
            bodyStmts.length === 1 && !ts.isIfStatement(bodyStmts[0]!)
              ? bodyStmts[0]!
              : block(bodyStmts);
          if (!branch.test) {
            chain = branchStmt;
          } else {
            chain = f.createIfStatement(lowerExpr(branch.test), branchStmt, chain);
          }
        }
        if (chain) out.push(chain);
      }
    }
    return out;
  };

  const number = f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword);
  const string = f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
  ctx.renderPreamble.push(
    variable(
      tokensVar,
      f.createArrayLiteralExpression([]),
      f.createArrayTypeNode(index ? number : string)
    ),
    ...emitNodes(plan.nodes)
  );
  if (!index)
    return call(member(member(call(mergeFn(), [id(tokensVar)]), 'tokens'), 'join'), [
      f.createStringLiteral(' '),
    ]);
  return mergeLiteralTokens(ctx, tokensVar, [...literals.keys()]);
}

// The two module tables share a token index. Only the active indices and the
// last value per group are local to a render. Replacing a Map value preserves
// the first active position of that group, including after a rule withdraws.
function mergeLiteralTokens(
  ctx: LowerBodyContext,
  tokensVar: string,
  tokens: readonly string[]
): ts.Expression {
  const values = ctx.names.take('$tokens'),
    keys = ctx.names.take('$groups');
  const groups = new Map<string, number>();
  const number = f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword);
  const string = f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
  ctx.declarations.push(
    variable(
      values,
      f.createArrayLiteralExpression(tokens.map((token) => f.createStringLiteral(token)))
    ),
    variable(
      keys,
      f.createArrayLiteralExpression(
        tokens.map((token) => {
          const group = getSemanticGroupKeyV0(token);
          if (!groups.has(group)) groups.set(group, groups.size);
          return f.createNumericLiteral(groups.get(group)!);
        })
      )
    )
  );
  const merged = ctx.names.take('$merged'),
    item = ctx.names.take('$i');
  const at = (name: string) =>
    f.createNonNullExpression(f.createElementAccessExpression(id(name), id(item)));
  ctx.renderPreamble.push(
    variable(merged, f.createNewExpression(id('Map'), [number, string], [])),
    f.createForOfStatement(
      undefined,
      f.createVariableDeclarationList([f.createVariableDeclaration(item)], ts.NodeFlags.Const),
      id(tokensVar),
      exprStmt(call(member(id(merged), 'set'), [at(keys), at(values)]))
    )
  );
  const result = f.createArrayLiteralExpression([
    f.createSpreadElement(call(member(id(merged), 'values'))),
  ]);
  return call(member(result, 'join'), [f.createStringLiteral(' ')]);
}

export function lowerRootA11yAttributes(ctx: LowerBodyContext): [string, ts.Expression][] {
  const out: [string, ts.Expression][] = [];
  for (const { name, text, fn, mode, whenFn } of rootA11yFacts(ctx.accessible, ctx.ir.behaviors)) {
    let expr: ts.Expression;
    if (!fn) {
      expr = f.createStringLiteral(text!);
    } else if (mode === 'bool') {
      expr = f.createConditionalExpression(
        readBehavior(ctx, fn),
        undefined,
        f.createStringLiteral('true'),
        undefined,
        f.createStringLiteral('false')
      );
    } else if (mode === 'nonempty-text') {
      const value = readBehavior(ctx, fn);
      if (ts.isStringLiteral(value) && !value.text) continue;
      const alwaysNonEmpty = (node: ts.Expression): boolean =>
        (ts.isStringLiteral(node) && node.text.length > 0) ||
        (ts.isParenthesizedExpression(node) && alwaysNonEmpty(node.expression)) ||
        (ts.isConditionalExpression(node) &&
          alwaysNonEmpty(node.whenTrue) &&
          alwaysNonEmpty(node.whenFalse));
      expr = alwaysNonEmpty(value) ? value : f.createLogicalOr(value, id('undefined'));
    } else if (mode === 'finite-number') {
      const v = id('v');
      expr = call(
        f.createParenthesizedExpression(
          f.createArrowFunction(
            undefined,
            undefined,
            [param('v', f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword))],
            undefined,
            undefined,
            f.createConditionalExpression(
              call(member(id('Number'), 'isFinite'), [v]),
              undefined,
              v,
              undefined,
              id('undefined')
            )
          )
        ),
        [readBehavior(ctx, fn)]
      );
    } else if (mode === 'table-count' || mode === 'positive-int') {
      const v = id('v');
      const isInt = call(member(id('Number'), 'isSafeInteger'), [v]);
      const positive = f.createBinaryExpression(
        v,
        ts.SyntaxKind.GreaterThanToken,
        f.createNumericLiteral(0)
      );
      const inRange =
        mode === 'table-count'
          ? f.createParenthesizedExpression(
              f.createBinaryExpression(
                positive,
                ts.SyntaxKind.BarBarToken,
                f.createBinaryExpression(
                  v,
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(1))
                )
              )
            )
          : positive;
      expr = call(
        f.createParenthesizedExpression(
          f.createArrowFunction(
            undefined,
            undefined,
            [param('v', f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword))],
            undefined,
            undefined,
            f.createConditionalExpression(
              f.createBinaryExpression(isInt, ts.SyntaxKind.AmpersandAmpersandToken, inRange),
              undefined,
              v,
              undefined,
              id('undefined')
            )
          )
        ),
        [readBehavior(ctx, fn)]
      );
    } else {
      expr = readBehavior(ctx, fn);
    }
    if (whenFn) {
      expr = f.createConditionalExpression(
        readBehavior(ctx, whenFn),
        undefined,
        expr,
        undefined,
        id('undefined')
      );
    }
    out.push([name, expr]);
  }
  return out;
}

/**
 * The number states a style reads, as text. A `--*` attribute is a custom property. Beside the
 * Adapters' style sheet the caller's own style sheet may read any of them, so all are written.
 */
export function lowerStyleVariables(ctx: LowerBodyContext): [string, ts.Expression][] {
  const read = new Map(
    ctx.unit.styleVariables.get(ctx.ir.id)!.map(({ name, fn }) => [name, fn] as const)
  );
  if (ctx.styleKey === 'data-pui-style' && ctx.ir.view.kind !== 'slot')
    for (const { name, fn } of ctx.ir.projections)
      if (ctx.functions.get(fn)?.binding.type === 'number')
        read.set(createExposeStateWebNameMap(name).cssVar, fn);
  return [...read].map(([name, fn]) => [
    name,
    call(id('String'), [invokeBehavior(ctx, fn, [], ctx.rendered)]),
  ]);
}
