/** Root accessibility attributes, style-rule class merging, and style variables for local TypeScript views. */
import ts from 'typescript';
import {
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  type AuthoringAccessibleStateKey,
} from '@proto.ui/core/internal';
import { trivialPureValue, type CapabilityUse, type ValueType } from '../../ir.ts';
import { call, factory as f, identifier as id, member } from '../typescript-ast.ts';
import { tsParam as param } from '../typescript-flow.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import { capInputFn, type LowerBodyContext } from './types.ts';

/** Root accessibility attributes derived from the shared typed accessible state contract. */
export type RootA11yFact = {
  name: string;
  text?: string;
  fn?: string;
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
    if (spec.kind === 'boolean') {
      out.push({ name: spec.aria, fn, mode: 'bool' });
      // Hiding is meaning, so it cannot depend on a stylesheet.
      if (key === 'hidden') out.push({ name: 'hidden', fn, mode: 'flag' });
    } else if (spec.kind === 'bool-or-enum') {
      const fnType = behaviors.find((behavior) => behavior.binding.id === fn)?.binding.type;
      out.push({ name: spec.aria, fn, mode: fnType === 'bool' ? 'bool' : 'text' });
    } else if (spec.kind === 'enum') {
      out.push({
        name: spec.aria,
        fn,
        mode: spec.aria === 'aria-orientation' ? 'nonempty-text' : 'text',
      });
    } else if (spec.kind === 'text') {
      out.push({ name: spec.aria, fn, mode: 'nonempty-text' });
    } else if (spec.kind === 'finite-number') {
      out.push({ name: spec.aria, fn, mode: 'finite-number' });
    } else if (spec.kind === 'table-count') {
      out.push({ name: spec.aria, fn, mode: 'table-count' });
    } else {
      out.push({ name: spec.aria, fn, mode: 'positive-int' });
    }
  }
  if (acc.callback) out.push({ name: 'data-pui-a11y-actions', text: 'activate' });
  return out;
}

export function lowerStyleRuleClassName(
  ctx: LowerBodyContext,
  nodeStyle: string | undefined,
  rules: readonly CapabilityUse<'style-rule'>[]
): ts.Expression {
  const style = trivialPureValue(ctx.functions.get(nodeStyle ?? ''));
  const input = (rule: CapabilityUse<'style-rule'>, name: string) =>
    readBehavior(ctx, rule.inputs.find((item) => item.name === name)!.fn);
  const tokens = rules.length
    ? member(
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
      )
    : readBehavior(ctx, nodeStyle!);
  return !rules.length && style?.kind === 'lit' && style.value.kind === 'tokens'
    ? f.createStringLiteral(style.value.values.join(' '))
    : call(member(tokens, 'join'), [f.createStringLiteral(' ')]);
}

export function lowerRootA11yAttributes(ctx: LowerBodyContext): [string, ts.Expression][] {
  const out: [string, ts.Expression][] = [];
  for (const { name, text, fn, mode } of rootA11yFacts(ctx.accessible, ctx.ir.behaviors)) {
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
      expr = ts.isStringLiteral(value) ? value : f.createLogicalOr(value, id('undefined'));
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
    out.push([name, expr]);
  }
  return out;
}

/** The number states a style reads, as text. A `--*` attribute is a custom property. */
export function lowerStyleVariables(ctx: LowerBodyContext): [string, ts.Expression][] {
  return ctx.unit.styleVariables
    .get(ctx.ir.id)!
    .map(({ name, fn }) => [name, call(id('String'), [invokeBehavior(ctx, fn, [], ctx.rendered)])]);
}
