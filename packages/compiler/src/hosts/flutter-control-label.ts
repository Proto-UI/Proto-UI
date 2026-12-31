/**
 * Flutter side of a control-label association. The support library's render objects own the
 * runtime pairing; this prints the widget's part around its root content.
 */
import type { ControlLabelFact } from '../middle.ts';
import type { Arg, Expr, Member, Param, Stmt } from '../emit/dart-ast.ts';

/** The reserved widget parameter that carries the association, apart from authored inputs. */
const ASSOCIATIONS = 'instanceAssociations';

const name = (value: string): Expr => ({ kind: 'name', name: value });
const member = (on: Expr, key: string, nullAware = false): Expr => ({
  kind: 'member',
  on,
  name: key,
  nullAware,
});
const named = (key: string, value: Expr): Arg => ({ kind: 'named', name: key, value });
const bool = (value: boolean): Expr => ({ kind: 'bool', value });

export const associationsParam: Param = { name: ASSOCIATIONS, formal: 'this' };
export const associationsField = (support: (name: string) => string): Member => ({
  kind: 'field',
  final: true,
  type: { name: support('InstanceAssociations'), nullable: true },
  name: ASSOCIATIONS,
});

interface FlutterControlLabelInput {
  readonly fact: ControlLabelFact;
  /** The parts of the root whose family pairs the label with its target. */
  readonly pairIn?: Expr;
  /** The content that the root renders. */
  readonly content: Expr;
  readonly support: (name: string) => string;
  readonly framework: (name: string) => string;
  readonly value: (fn: string) => Expr;
  readonly texts: readonly Expr[];
  /** Text read from a slot child at build time, used when the view supplies one. */
  readonly runtimeText?: Expr;
  /** The root is announced as a button, so an associated name replaces its content. */
  readonly button: boolean;
  /** The target's activation after its own availability and focus checks. */
  readonly activate?: Expr;
}

export function presentControlLabel(input: FlutterControlLabelInput): Expr {
  const { fact, content, support, framework, value } = input;
  const { pair } = fact;
  const reference: Expr =
    pair && input.pairIn
      ? {
          kind: 'call',
          fn: name(support('protoLabelPair')),
          args: [
            input.pairIn,
            { kind: 'string', value: pair.labelRole },
            { kind: 'string', value: pair.targetRole },
          ],
        }
      : member(member(name('widget'), ASSOCIATIONS), 'controlLabel', true);
  const authored = fact.authoredName ? value(fact.authoredName) : undefined;
  if (fact.role === 'target')
    return {
      kind: 'call',
      fn: name(support('ProtoControlTarget')),
      args: [
        named('controlLabel', reference),
        ...(authored ? [named('authoredName', authored)] : []),
        ...(input.button ? [named('replacesContent', bool(true))] : []),
        ...(input.activate ? [named('onActivate', input.activate)] : []),
        named('child', content),
      ],
    };
  const option = (of: ControlLabelFact['naming']): Expr =>
    typeof of === 'object' ? value(of.fn) : bool(of);
  const staticText: Expr = !input.texts.length
    ? { kind: 'string', value: '' }
    : input.texts.reduce((left, right) => ({ kind: 'binary', op: '+', left, right }));
  const text: Expr = input.runtimeText
    ? input.texts.length
      ? { kind: 'binary', op: '+', left: staticText, right: input.runtimeText }
      : input.runtimeText
    : staticText;
  const tap = member(reference, 'activate', true);
  // The gesture arena already gives a nested control, a drag or a scroll the press it wins.
  const child: Expr = fact.activation
    ? {
        kind: 'call',
        fn: name(framework('GestureDetector')),
        args: [
          named('behavior', member(name(framework('HitTestBehavior')), 'opaque')),
          named(
            'onTapUp',
            typeof fact.activation === 'object'
              ? { kind: 'cond', test: option(fact.activation), then: tap, else: { kind: 'null' } }
              : tap
          ),
          named('child', content),
        ],
      }
    : content;
  return {
    kind: 'call',
    fn: name(support('ProtoControlLabel')),
    args: [
      named('controlLabel', reference),
      named('naming', option(fact.naming)),
      ...(authored ? [named('authoredName', authored)] : []),
      named('text', text),
      named('child', child),
    ],
  };
}

export const guardedActivation = (disabled: Expr | undefined, before: Stmt[], run: Expr): Expr =>
  disabled || before.length
    ? {
        kind: 'closure',
        params: [],
        body: [
          ...(disabled
            ? [{ kind: 'if' as const, cond: disabled, then: [{ kind: 'return' as const }] }]
            : []),
          ...before,
          { kind: 'expr', expr: { kind: 'call', fn: run, args: [] } },
        ],
      }
    : run;
