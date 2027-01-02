/** Recursive Flutter ViewNode lowering: text, slot, child, SVG painter, native-control, and element nodes. */
import type { CapabilityUse, MaterialCandidate, ViewNode } from '../../ir.ts';
import { styleRulesForTarget } from '../../middle/style-rules.ts';
import type { Arg, Class, Expr, Stmt } from '../../emit/dart-ast.ts';
import { guardedActivation, presentControlLabel } from '../flutter-control-label.ts';
import { lowerFlutterSvg } from '../flutter-svg.ts';
import {
  axisPressGuard,
  bin,
  call,
  capInputExpr,
  gateExpr,
  member,
  name,
  named,
  semanticsWidget,
  type FlutterBodyContext,
} from './ast.ts';
import { presenceAround, scrollSurface, surfaceLiesInside } from './view-wrappers.ts';

function renderNativeControlNode(ctx: FlutterBodyContext): Expr {
  const { textCap, textCtrl, host, lowered } = ctx;
  const { fw } = ctx.lib;
  if (textCap && textCtrl) {
    const multiline = textCap.mode === 'multiline';
    const disabled = capInputExpr(lowered, textCap, 'disabled');
    const readOnly = capInputExpr(lowered, textCap, 'readOnly');
    const placeholder = capInputExpr(lowered, textCap, 'placeholder');
    const required = capInputExpr(lowered, textCap, 'required');
    const nameInput = capInputExpr(lowered, textCap, 'name');
    const autoComplete = capInputExpr(lowered, textCap, 'autoComplete');
    const maxLength = capInputExpr(lowered, textCap, 'maxLength');
    const inputMode = capInputExpr(lowered, textCap, 'inputMode');
    const enterKeyHint = capInputExpr(lowered, textCap, 'enterKeyHint');
    const rows = capInputExpr(lowered, textCap, 'rows');
    const maxLines: Expr = rows
      ? call(name(host.support('protoLineCount')), [rows])
      : multiline
        ? { kind: 'null' }
        : { kind: 'int', value: 1 };
    const args: Arg[] = [named('controller', name(textCtrl)), named('maxLines', maxLines)];
    if (ctx.focusNode) args.push(named('focusNode', name(ctx.focusNode)));
    if (ctx.focusCap?.meta?.scopeEntry)
      args.push(named('autofocus', { kind: 'bool', value: true }));
    if (rows) args.push(named('minLines', { kind: 'int', value: 1 }));
    if (disabled) args.push(named('enabled', { kind: 'unary', op: '!', expr: disabled }));
    if (readOnly) args.push(named('readOnly', readOnly));
    if (maxLength)
      args.push(named('maxLength', call(name(host.support('protoMaxLength')), [maxLength])));
    if (autoComplete)
      args.push(
        named('autofillHints', call(name(host.support('protoAutofillHints')), [autoComplete]))
      );
    if (inputMode || multiline)
      args.push(
        named(
          'keyboardType',
          call(name(host.support('protoKeyboardType')), [
            inputMode ?? { kind: 'string', value: 'text' },
            { kind: 'bool', value: multiline },
          ])
        )
      );
    if (enterKeyHint || multiline)
      args.push(
        named(
          'textInputAction',
          call(name(host.support('protoTextInputAction')), [
            enterKeyHint ?? { kind: 'string', value: '' },
            { kind: 'bool', value: multiline },
          ])
        )
      );
    if (placeholder)
      args.push(
        named('decoration', call(name(fw('InputDecoration')), [named('hintText', placeholder)]))
      );
    let w: Expr = call(name(fw('TextField')), args);
    if (required || nameInput) {
      const semantics: Arg[] = [];
      if (required) semantics.push(named('isRequired', required));
      if (nameInput) semantics.push(named('identifier', nameInput));
      semantics.push(named('child', w));
      w = call(name(fw('Semantics')), semantics);
    }
    return w;
  }
  const imageCap = ctx.capOf('image-view');
  if (imageCap) {
    const args = (['src', 'alt', 'decorative', 'fit'] as const).flatMap((input): Arg[] => {
      const value = capInputExpr(lowered, imageCap, input);
      return value ? [named(input, value)] : [];
    });
    if (imageCap.callback) args.push(named('onStatus', lowered.entry(imageCap.callback)));
    return call(name(host.support('ProtoImage')), args);
  }
  throw new Error('Flutter native-control has no admitted capability');
}

export function createFlutterViewRenderer(
  ctx: FlutterBodyContext,
  painters: Class[]
): (node: ViewNode, root?: boolean, styled?: boolean) => Expr {
  const { lowered } = ctx;
  const { controlLabel } = lowered.info;
  const { body, widget, focusNode, syncFocus, host } = ctx;
  const { admitted, bodiesById, topNames, fw, shrink } = ctx.lib;
  const motion = ctx.capOf('motion');
  const hasTouchLight = motion?.inputs.some((input) => input.name === 'light');
  const motionStyle: Arg[] = motion?.inputs.some((input) => input.name === 'opacity')
    ? [named('motionRoot', { kind: 'bool', value: true })]
    : [];
  /** The widget under the tokens of its node and of the rules that hold. */
  const styleTokens = (
    style: string | undefined,
    rules: readonly CapabilityUse[]
  ): Expr | undefined => {
    if (!style && !rules.length) return undefined;
    const ruleItems = rules.flatMap((rule): Expr[] => {
      const cond = capInputExpr(lowered, rule, 'when') ?? { kind: 'bool' as const, value: false };
      if (cond.kind === 'bool' && !cond.value) return [];
      const item = capInputExpr(lowered, rule, 'style') ?? {
        kind: 'list' as const,
        const: true,
        type: { name: 'String' },
        items: [],
      };
      if (cond.kind === 'bool' && cond.value) return [{ kind: 'spread', expr: item }];
      return [{ kind: 'ifItem', cond, item: { kind: 'spread', expr: item } }];
    });
    const items: Expr[] = [
      ...(style ? [{ kind: 'spread' as const, expr: lowered.value(style) }] : []),
      ...ruleItems,
    ];
    const [first] = items;
    let tokens: Expr =
      items.length === 1 && first?.kind === 'spread'
        ? first.expr
        : { kind: 'list', type: { name: 'String' }, items };
    const variables = ctx.lib.unit.styleVariables.get(body.id) ?? [];
    if (variables.length)
      tokens = call(name(host.support('protoStyleTokens')), [
        tokens,
        {
          kind: 'list',
          items: variables.map(({ name: variableName, fn }) => ({
            kind: 'record',
            items: [
              { kind: 'string', value: variableName },
              call(name(host.support('protoFormatNumber')), [lowered.value(fn)]),
            ],
          })),
        },
      ]);
    return tokens;
  };
  const styledWidget = (
    style: string | undefined,
    rules: readonly CapabilityUse[],
    child: Expr,
    root = false
  ): Expr => {
    const tokens = styleTokens(style, rules);
    if (root && hasTouchLight)
      return call(name(host.support('ProtoSurfaceLight')), [
        ...(tokens ? [named('tokens', tokens)] : []),
        named('child', child),
      ]);
    return tokens
      ? call(name(host.support('TokenStyle')), [
          named('tokens', tokens),
          ...(root ? motionStyle : []),
          named('child', child),
        ])
      : child;
  };
  /**
   * Glass replaces only the style fill of the root: its content keeps its layout tokens and the
   * plain styled box stands in whenever glass refuses or candidates do not match one at a time.
   */
  const materialWidget = (
    rules: readonly CapabilityUse<'material-rule'>[],
    tokens: Expr,
    inner: Expr,
    plain: Expr
  ): Expr => {
    ctx.lib.flags.usesGlass = true;
    const support = (n: string) => name(host.support(n));
    const candidates: MaterialCandidate[] = rules.map(
      (rule) => rule.meta?.candidate ?? { intent: 'liquid-glass' as const }
    );
    const whens = rules.map(
      (rule) => capInputExpr(lowered, rule, 'when') ?? { kind: 'bool' as const, value: true }
    );
    const glasses = candidates.map((candidate) =>
      candidate.intent === 'liquid-glass' ? candidate : undefined
    );
    type Glass = Extract<MaterialCandidate, { intent: 'liquid-glass' }>;
    /** The fact of the one candidate that holds, without a choice where all say the same. */
    const chosen = <T>(of: (glass: Glass | undefined) => T, print: (fact: T) => Expr): Expr => {
      const facts = glasses.map(of);
      const same = facts.every((fact) => JSON.stringify(fact) === JSON.stringify(facts[0]));
      if (same) return print(facts[0]!);
      return whens.slice(0, -1).reduceRight<Expr>(
        (rest, when, index) => ({
          kind: 'cond',
          test: when,
          then: print(facts[index]!),
          else: rest,
        }),
        print(facts.at(-1)!)
      );
    };
    const numbers = (record: Readonly<Record<string, number>> | undefined): Expr =>
      record
        ? {
            kind: 'call',
            fn: name(''),
            args: Object.entries(record).map(([key, value]) =>
              named(key, { kind: 'double', value })
            ),
          }
        : { kind: 'null' };
    const variant = chosen(
      (glass) => glass?.variant ?? 'regular',
      (value) => member(name('ProtoGlassVariant'), value)
    );
    const orAll = (items: Expr[]): Expr =>
      items.length === 1 ? items[0]! : items.slice(1).reduce((a, b) => bin('||', a, b), items[0]!);
    const args: Arg[] = [
      named('variant', variant),
      named('scheme', member(name('puiGlassSurface'), 'scheme')),
      named('radius', member(name('puiGlassSurface'), 'radius')),
      named('fallback', name('puiGlassFill')),
    ];
    const tinted = candidates.flatMap((candidate, i) =>
      'tint' in candidate && candidate.tint === 'style-fill' ? [whens[i]!] : []
    );
    if (tinted.length)
      args.push(
        named('tint', {
          kind: 'cond',
          test: orAll(tinted),
          then: name('puiGlassFill'),
          else: { kind: 'null' },
        })
      );
    const pressed = candidates.flatMap((candidate, i) =>
      'deformation' in candidate && candidate.deformation?.phase === 'pressed' ? [whens[i]!] : []
    );
    if (pressed.length) {
      args.push(named('pressed', orAll(pressed)));
      if (hasTouchLight) args.push(named('motionLight', { kind: 'bool', value: true }));
    }
    if (glasses.some((glass) => glass?.thickness))
      args.push(
        named(
          'thin',
          chosen(
            (glass) => glass?.thickness === 'thin',
            (value) => ({ kind: 'bool', value })
          )
        )
      );
    if (glasses.some((glass) => glass?.minify))
      args.push(
        named(
          'minify',
          chosen((glass) => glass?.minify, numbers)
        )
      );
    const content = call(support('TokenStyle'), [
      named('tokens', member(name('puiGlassSurface'), 'contentTokens')),
      ...motionStyle,
      named('child', inner),
    ]);
    const lit = hasTouchLight
      ? call(support('ProtoSurfaceLight'), [
          named('surface', name('puiGlassSurface')),
          ...(tinted.length ? [named('tinted', orAll(tinted))] : []),
          named('child', content),
        ])
      : content;
    /** The place and size of the part lie around its glass, which fills the box that they give. */
    const placed = (parts: Arg[]) =>
      call(support('TokenStyle'), [
        named('tokens', member(name('puiGlassTokens'), 'place')),
        named('child', call(name('ProtoGlassFade'), parts)),
      ]);
    const alone = (op: '==' | '!=') =>
      bin(op, member(name('puiGlassMatches'), 'length'), { kind: 'int', value: 1 });
    // The style stays in the tree and covers the glass, so nothing of the content starts anew.
    const fading = glasses.some((glass) => glass?.fade);
    if (!fading) args.push(named('child', lit));
    const body: Stmt[] = [
      ...(fading
        ? [
            {
              kind: 'final' as const,
              name: 'puiGlassTokens',
              init: call(support('ProtoPlacedTokens'), [tokens]),
            },
          ]
        : []),
      {
        kind: 'final',
        name: 'puiGlassSurface',
        init: call(member(support('TokenTheme'), 'surfaceOf'), [
          name('puiGlassContext'),
          fading ? member(name('puiGlassTokens'), 'look') : tokens,
        ]),
      },
      { kind: 'final', name: 'puiGlassFill', init: member(name('puiGlassSurface'), 'fill', true) },
      {
        kind: 'if',
        cond: bin(
          '||',
          bin('==', name('puiGlassSurface'), { kind: 'null' }),
          bin('==', name('puiGlassFill'), { kind: 'null' })
        ),
        then: [{ kind: 'return', value: plain }],
      },
      {
        kind: 'final',
        name: 'puiGlassMatches',
        init: {
          kind: 'list',
          type: { name: 'int' },
          items: whens.map((cond, index) => ({
            kind: 'ifItem' as const,
            cond,
            item: { kind: 'int' as const, value: index },
          })),
        },
      },
      ...(fading
        ? [
            {
              kind: 'return' as const,
              value: placed([
                named('glass', {
                  kind: 'cond',
                  test: alone('=='),
                  then: call(name('ProtoGlass'), args),
                  else: { kind: 'null' },
                }),
                named(
                  'enter',
                  chosen((glass) => glass?.fade?.in, numbers)
                ),
                named(
                  'leave',
                  chosen((glass) => glass?.fade?.out, numbers)
                ),
                ...(pressed.length && hasTouchLight
                  ? [named('motionLight', { kind: 'bool' as const, value: true })]
                  : []),
                named(
                  'style',
                  call(support('TokenStyle'), [
                    named('tokens', member(name('puiGlassTokens'), 'look')),
                    named('child', shrink),
                  ])
                ),
                named('child', lit),
              ]),
            },
          ]
        : [
            {
              kind: 'if' as const,
              cond: alone('!='),
              then: [{ kind: 'return' as const, value: plain }],
            },
            { kind: 'return' as const, value: call(name('ProtoGlass'), args) },
          ]),
    ];
    return call(name(fw('Builder')), [
      named('builder', { kind: 'closure', params: [{ name: 'puiGlassContext' }], body }),
    ]);
  };
  const render = (node: ViewNode, root = false, styled = false): Expr => {
    if (node.kind === 'text') return call(name(fw('Text')), [lowered.value(node.value)]);
    if (node.kind === 'slot')
      return { kind: 'binary', op: '??', left: member(name('widget'), 'child'), right: shrink };
    if (node.kind === 'child') {
      const targetName = bodiesById.get(node.component)?.name ?? node.component;
      return call(name(targetName), [
        named(
          'key',
          call({ kind: 'name', name: fw('ValueKey'), types: [{ name: 'String' }] }, [
            lowered.value(node.key),
          ])
        ),
        ...node.props.map((prop) => named(prop.name, lowered.value(prop.fn))),
      ]);
    }
    const drawing = node.kind === 'svg' ? admitted.drawings.get(node) : undefined;
    if (drawing) {
      const { painter, widget: drawn } = lowerFlutterSvg(
        drawing,
        `_${topNames.take(`${widget}Painter`)}`,
        { fw, support: host.support, value: lowered.value },
        styled
      );
      painters.push(painter);
      return drawn;
    }
    if (node.kind !== 'element') throw new Error(`${node.kind} views are not admitted to Flutter`);
    const rules =
      root || node.decoration ? styleRulesForTarget(body.capabilities, node.decoration) : [];
    if (node.decoration) {
      return call(name(host.support('ProtoOwnedDecoration')), [
        named('tokens', styleTokens(undefined, rules)!),
      ]);
    }
    const restyled = styled || Boolean(node.style) || rules.length > 0;
    const flex = (tag: string) => (tag === 'div' || tag === 'section' ? 'Column' : 'Row');
    const collectItems = (child: ViewNode, cond: Expr | undefined): Expr[] => {
      if (child.kind !== 'view-choice') {
        const item = render(child, false, restyled);
        return cond ? [{ kind: 'ifItem', cond, item }] : [item];
      }
      const test = lowered.value(child.selector);
      const branch = (parent: Expr | undefined, next: Expr): Expr =>
        parent ? { kind: 'binary', op: '&&', left: parent, right: next } : next;
      const trueCond = branch(cond, test);
      const falseCond = branch(cond, { kind: 'unary', op: '!', expr: test });
      return [
        ...child.whenTrue.flatMap((item) => collectItems(item, trueCond)),
        ...child.whenFalse.flatMap((item) => collectItems(item, falseCond)),
      ];
    };
    const renderChildren = (children: readonly ViewNode[], tag: string): Expr => {
      const decoration = (child: ViewNode) =>
        child.kind === 'element' && child.decoration !== undefined;
      if (children.some(decoration)) {
        // Admission proved that absolute layers precede or follow one contiguous content group.
        const first = children.findIndex((child) => !decoration(child));
        const last = children.findLastIndex((child) => !decoration(child));
        const items = [
          ...children.slice(0, first).map((child) => render(child, false, restyled)),
          renderChildren(children.slice(first, last + 1), tag),
          ...children.slice(last + 1).map((child) => render(child, false, restyled)),
        ];
        return call(name(fw('Stack')), [
          named('fit', member(name(fw('StackFit')), 'passthrough')),
          named('clipBehavior', member(name(fw('Clip')), 'none')),
          named('children', { kind: 'list', items }),
        ]);
      }
      if (children.length === 1 && children[0]!.kind === 'view-choice') {
        const choice = children[0]!;
        return {
          kind: 'cond',
          test: lowered.value(choice.selector),
          then: renderChildren(choice.whenTrue, tag),
          else: renderChildren(choice.whenFalse, tag),
        };
      }
      const hasChoice = children.some((child) => child.kind === 'view-choice');
      if (hasChoice) {
        const items = children.flatMap((child) => collectItems(child, undefined));
        return call(name(fw(flex(tag))), [
          named('mainAxisSize', member(name(fw('MainAxisSize')), 'min')),
          named('children', { kind: 'list', items }),
        ]);
      }
      const kids = children.map((child) => render(child, false, restyled));
      if (kids.length === 0) return shrink;
      if (kids.length === 1) return kids[0]!;
      return call(name(fw(flex(tag))), [
        named('mainAxisSize', member(name(fw('MainAxisSize')), 'min')),
        named('children', { kind: 'list', items: kids }),
      ]);
    };
    const content =
      node.tag === 'native-control'
        ? renderNativeControlNode(ctx)
        : renderChildren(node.children, node.tag);
    // The style belongs to the surface, and what scrolls lies in it.
    const scroll = root ? ctx.capOf('scroll') : undefined;
    let w: Expr =
      scroll && surfaceLiesInside(ctx, scroll) ? scrollSurface(ctx, scroll, content) : content;
    const matRules: readonly CapabilityUse<'material-rule'>[] =
      root && ctx.capOf('material')
        ? body.capabilities.filter(
            (cap): cap is CapabilityUse<'material-rule'> => cap.kind === 'material-rule'
          )
        : [];
    if (matRules.length) {
      const tokens = styleTokens(node.style, rules) ?? {
        kind: 'list' as const,
        const: true,
        type: { name: 'String' },
        items: [],
      };
      w = materialWidget(matRules, tokens, w, styledWidget(node.style, rules, w, root));
    } else {
      w = styledWidget(node.style, rules, w, root);
    }
    if (root && controlLabel) {
      const disabled = node.disabled
        ? lowered.value(node.disabled)
        : capInputExpr(lowered, ctx.capOf('accessible'), 'disabled');
      const runtimeText =
        controlLabel.opaqueText?.kind === 'slot'
          ? call(name(host.support('protoWidgetText')), [content])
          : undefined;
      w = presentControlLabel({
        fact: controlLabel,
        ...(controlLabel.pair ? { pairIn: ctx.familyParts(controlLabel.pair.family) } : {}),
        content: w,
        support: host.support,
        framework: fw,
        value: (fn) => lowered.value(fn),
        texts: controlLabel.text.map((text) => lowered.value(text.value)),
        ...(runtimeText ? { runtimeText } : {}),
        button: node.tag === 'button' || ctx.capOf('accessible')?.meta?.role === 'button',
        activate: controlLabel.activate
          ? guardedActivation(
              disabled,
              // An authored request belongs to its own commit, including its guard.
              focusNode &&
                !lowered.info.behaviors.get(controlLabel.activate)?.capOps.has('focus.focusSelf')
                ? [
                    { kind: 'expr', expr: call(member(name(focusNode), 'requestFocus')) },
                    ...(syncFocus ? [{ kind: 'expr' as const, expr: call(name(syncFocus)) }] : []),
                  ]
                : [],
              lowered.entry(controlLabel.activate)
            )
          : undefined,
      });
    }
    if (node.tag === 'native-control') return w;
    // An activated element takes its own taps; the root's press gate announces the root's own
    // availability.
    if (node.activate) {
      const tap = axisPressGuard(ctx, lowered.entry(node.activate));
      w = call(name(fw('GestureDetector')), [
        named('behavior', member(name(fw('HitTestBehavior')), 'opaque')),
        named('onTap', gateExpr(lowered, node.disabled, tap)),
        named('child', w),
      ]);
      w = semanticsWidget(fw, lowered, node.tag === 'button', node.disabled, w);
    } else if (node.disabled && !root)
      w = semanticsWidget(fw, lowered, node.tag === 'button', node.disabled, w);
    return w;
  };
  // Keep focus, semantics and local events outside the painted transform.
  return (node, root, styled) => {
    const tree = render(node, root, styled);
    if (!root || !motion) return tree;
    const args: Arg[] = motion.inputs.map(({ name, fn }) => named(name, lowered.value(fn)));
    const presence = ctx.capOf('presence');
    if (
      !presenceAround(ctx) &&
      presence?.mode === 'transition' &&
      presence.policies?.until === 'motion'
    )
      args.push(named('present', capInputExpr(lowered, presence, 'present')!));
    const child =
      node.kind !== 'element' && hasTouchLight
        ? call(name(host.support('ProtoSurfaceLight')), [named('child', tree)])
        : tree;
    return call(name(host.support('ProtoRootMotion')), [...args, named('child', child)]);
  };
}
