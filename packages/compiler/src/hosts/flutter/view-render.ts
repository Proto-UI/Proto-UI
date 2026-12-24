/** Recursive Flutter ViewNode lowering: text, slot, child, SVG painter, native-control, and element nodes. */
import type { CapabilityUse, ViewNode } from '../../ir.ts';
import type { Arg, Class, Expr } from '../../emit/dart-ast.ts';
import { guardedActivation, presentControlLabel } from '../flutter-control-label.ts';
import { lowerFlutterSvg } from '../flutter-svg.ts';
import {
  call,
  capInputExpr,
  gateExpr,
  member,
  name,
  named,
  semanticsWidget,
  type FlutterBodyContext,
} from './ast.ts';

function renderNativeControlNode(
  ctx: FlutterBodyContext,
  node: Extract<ViewNode, { kind: 'element' }>
): Expr {
  const { textCap, textCtrl, host, lowered } = ctx;
  const { fw } = ctx.lib;
  if (textCap && textCtrl) {
    const disabled = capInputExpr(lowered, textCap, 'disabled');
    const readOnly = capInputExpr(lowered, textCap, 'readOnly');
    const placeholder = capInputExpr(lowered, textCap, 'placeholder');
    const maxLength = capInputExpr(lowered, textCap, 'maxLength');
    const args: Arg[] = [
      named('controller', name(textCtrl)),
      named(
        'maxLines',
        textCap.mode === 'multiline' ? { kind: 'null' } : { kind: 'int', value: 1 }
      ),
    ];
    if (disabled) args.push(named('enabled', { kind: 'unary', op: '!', expr: disabled }));
    if (readOnly) args.push(named('readOnly', readOnly));
    if (maxLength) args.push(named('maxLength', call(member(maxLength, 'toInt'))));
    if (placeholder)
      args.push(
        named('decoration', call(name(fw('InputDecoration')), [named('hintText', placeholder)]))
      );
    return call(name(fw('TextField')), args);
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
  /** The widget under the tokens of its node and of the rules that hold. */
  const styledWidget = (
    style: string | undefined,
    rules: readonly CapabilityUse[],
    child: Expr
  ): Expr => {
    if (!style && !rules.length) return child;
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
    const tokens: Expr = !rules.length
      ? lowered.value(style!)
      : {
          kind: 'list',
          type: { name: 'String' },
          items: [
            ...(style ? [{ kind: 'spread' as const, expr: lowered.value(style) }] : []),
            ...ruleItems,
          ],
        };
    return call(name(host.support('TokenStyle')), [named('tokens', tokens), named('child', child)]);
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
    const rules = root ? body.capabilities.filter((cap) => cap.kind === 'style-rule') : [];
    if (node.tag === 'native-control')
      return styledWidget(node.style, rules, renderNativeControlNode(ctx, node));
    const restyled = styled || Boolean(node.style) || rules.length > 0;
    const kids = node.children.map((child) => render(child, false, restyled));
    let w: Expr =
      kids.length === 0
        ? shrink
        : kids.length === 1
          ? kids[0]!
          : {
              kind: 'call',
              fn: name(fw(node.tag === 'div' || node.tag === 'section' ? 'Column' : 'Row')),
              args: [
                named('mainAxisSize', member(name(fw('MainAxisSize')), 'min')),
                named('children', { kind: 'list', items: kids }),
              ],
            };
    w = styledWidget(node.style, rules, w);
    if (root && controlLabel) {
      const disabled = node.disabled
        ? lowered.value(node.disabled)
        : capInputExpr(lowered, ctx.capOf('accessible'), 'disabled');
      w = presentControlLabel({
        fact: controlLabel,
        content: w,
        support: host.support,
        framework: fw,
        value: (fn) => lowered.value(fn),
        texts: controlLabel.text.map((text) => lowered.value(text.value)),
        button: node.tag === 'button' || ctx.capOf('accessible')?.meta?.role === 'button',
        activate: controlLabel.activate
          ? guardedActivation(
              disabled,
              focusNode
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
    // An activated element takes its own taps; the root's press gate announces the root's own
    // availability.
    if (node.activate) {
      const tap = lowered.entry(node.activate);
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
  return render;
}
