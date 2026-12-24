/** Flutter view tree rendering, capability wrappers, overlay portal, and build() method assembly. */
import type { ViewNode } from '../../ir.ts';
import { NameAllocator } from '../../emit/names.ts';
import type { Arg, Class, Expr, Member, Stmt } from '../../emit/dart-ast.ts';
import { CLASS_RESERVED, LOCAL_RESERVED } from '../../emit/dart-names.ts';
import { guardedActivation, presentControlLabel } from '../flutter-control-label.ts';
import { lowerFlutterSvg } from '../flutter-svg.ts';
import {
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
import { wrapFocusAndKeys, wrapLocalEvents } from './events.ts';

export interface FlutterViewResult {
  readonly build: Member;
  readonly painters: Class[];
  readonly shownPart?: { readonly family: string; readonly key: Expr };
  readonly controlTargets?: Expr;
}

export function buildViewAndMethod(ctx: FlutterBodyContext): FlutterViewResult {
  const {
    lib: {
      admitted,
      bodiesById,
      topNames,
      fw,
      shrink,
      flags,
      declarations,
      contextKey,
      topReserved,
    },
    body,
    widget,
    textCap,
    textCtrl,
    focusNode,
    roving,
    entryNode,
    syncFocus,
    overlayCtrl,
    joined,
    controls,
    controlsField,
    host,
    lowered,
  } = ctx;
  const { controlLabel } = lowered.info;
  const painters: Class[] = [];
  let controlTargets: Expr | undefined;
  let shownPart: { family: string; key: Expr } | undefined;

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
    if (node.tag === 'native-control') {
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
        const fit = capInputExpr(lowered, imageCap, 'fit');
        const alt = capInputExpr(lowered, imageCap, 'alt');
        const decorative = capInputExpr(lowered, imageCap, 'decorative');
        const args: Arg[] = [
          capInputExpr(lowered, imageCap, 'src') ?? { kind: 'string', value: '' },
        ];
        if (fit) args.push(named('fit', call(name(host.support('protoBoxFit')), [fit])));
        if (alt)
          args.push(
            named(
              'semanticLabel',
              decorative
                ? { kind: 'cond', test: decorative, then: { kind: 'null' }, else: alt }
                : alt
            )
          );
        if (decorative) args.push(named('excludeFromSemantics', decorative));
        return call(member(name(fw('Image')), 'network'), args);
      }
      throw new Error('Flutter native-control has no admitted capability');
    }
    const styleRules = root ? body.capabilities.filter((cap) => cap.kind === 'style-rule') : [];
    const restyled = styled || Boolean(node.style) || styleRules.length > 0;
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
    if (node.style || styleRules.length) {
      const tokens: Expr = !styleRules.length
        ? lowered.value(node.style!)
        : {
            kind: 'list',
            type: { name: 'String' },
            items: [
              ...(node.style ? [{ kind: 'spread' as const, expr: lowered.value(node.style) }] : []),
              ...styleRules.map(
                (rule): Expr => ({
                  kind: 'ifItem',
                  cond: capInputExpr(lowered, rule, 'when') ?? { kind: 'bool', value: false },
                  item: {
                    kind: 'spread',
                    expr: capInputExpr(lowered, rule, 'style') ?? {
                      kind: 'list',
                      const: true,
                      type: { name: 'String' },
                      items: [],
                    },
                  },
                })
              ),
            ],
          };
      w = {
        kind: 'call',
        fn: name(host.support('TokenStyle')),
        args: [named('tokens', tokens), named('child', w)],
      };
    }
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

  // Wrap the root widget with local event connections, view epoch, and Flutter capability bindings.
  const root = body.view.kind === 'element' ? body.view : undefined;
  const local = wrapLocalEvents(ctx, render(body.view, true), root);
  let tree = local.tree;

  // The accessible node holds the node of a focus entry, whichever was declared first.
  const wrappers = [...body.capabilities];
  const accessibleAt = wrappers.findIndex((cap) => cap.kind === 'accessible');
  const entryAt = wrappers.findIndex((cap) => cap.kind === 'focusEntry');
  if (accessibleAt >= 0 && entryAt > accessibleAt)
    wrappers.splice(accessibleAt, 0, ...wrappers.splice(entryAt, 1));
  for (const cap of wrappers) {
    switch (cap.kind) {
      case 'scroll':
        tree = call(name(fw('SingleChildScrollView')), [
          named(
            'scrollDirection',
            member(name(fw('Axis')), cap.mode === 'horizontal' ? 'horizontal' : 'vertical')
          ),
          named('child', tree),
        ]);
        break;
      case 'presence':
        if (cap.mode === 'immediate') {
          tree = {
            kind: 'cond',
            test: capInputExpr(lowered, cap, 'present')!,
            then: tree,
            else: shrink,
          };
          break;
        }
        tree = call(name(host.support('ProtoPresenceTransition')), [
          named('present', capInputExpr(lowered, cap, 'present') ?? { kind: 'bool', value: true }),
          named(
            'milliseconds',
            capInputExpr(lowered, cap, 'duration') ?? { kind: 'double', value: 0 }
          ),
          named('child', tree),
        ]);
        break;
      case 'accessible': {
        const args: Arg[] = [];
        const label = capInputExpr(lowered, cap, 'name');
        const toggled = capInputExpr(lowered, cap, 'pressed');
        const disabled = capInputExpr(lowered, cap, 'disabled');
        const checkedInput = cap.inputs.find((input) => input.name === 'checked');
        const checked = capInputExpr(lowered, cap, 'checked');
        const readOnly = capInputExpr(lowered, cap, 'readOnly');
        const expanded = capInputExpr(lowered, cap, 'expanded');
        const selected = capInputExpr(lowered, cap, 'selected');
        const valueText = capInputExpr(lowered, cap, 'valueText');
        if (cap.meta?.role === 'button') args.push(named('button', { kind: 'bool', value: true }));
        if (cap.meta?.role === 'group')
          args.push(
            named('container', { kind: 'bool', value: true }),
            named('explicitChildNodes', { kind: 'bool', value: true })
          );
        const semanticsRole = { tab: 'tab', tablist: 'tabBar', tabpanel: 'tabPanel' }[
          String(cap.meta?.role)
        ];
        if (semanticsRole) {
          flags.usesSemantics = true;
          args.push(named('role', member(name('SemanticsRole'), semanticsRole)));
        }
        if (cap.meta?.role === 'tablist' || cap.meta?.role === 'tabpanel')
          args.push(named('container', { kind: 'bool', value: true }));
        // A tab bar may only hold tabs, each in a node of its own.
        if (cap.meta?.role === 'tablist')
          args.push(named('explicitChildNodes', { kind: 'bool', value: true }));
        const keyValue = (key: string | { readonly fn: string }): Expr =>
          typeof key === 'string' ? { kind: 'string', value: key } : lowered.value(key.fn);
        // Validation refuses a node that asks for both.
        const hidden =
          capInputExpr(lowered, cap, 'hidden') ?? capInputExpr(lowered, cap, 'treeHidden');
        // The id is only worth printing when some part can refer to it.
        const ownPart = cap.meta?.parts?.[0];
        if (ownPart?.role && declarations.registers(ownPart.family, ownPart.role)) {
          const key = keyValue(ownPart.key);
          args.push(
            named(
              'identifier',
              call(member(ctx.roleParts(ownPart.family, ownPart.role), 'idOf'), [key])
            )
          );
          const shown = [
            capInputExpr(lowered, ctx.capOf('presence'), 'present'),
            hidden && ({ kind: 'unary', op: '!', expr: hidden } satisfies Expr),
          ].filter((test) => test !== undefined);
          shownPart = {
            family: ownPart.family,
            key: shown.length
              ? {
                  kind: 'cond',
                  test: shown.reduce((left, right) => bin('&&', left, right)),
                  then: key,
                  else: { kind: 'null' },
                }
              : key,
          };
        }
        if (controls.length) {
          args.push(named('controlsNodes', name(controlsField)));
          controlTargets = {
            kind: 'list',
            items: controls.map(({ target }) =>
              call(member(ctx.roleParts(target.family, target.role), 'controlled'), [
                keyValue(target.key),
              ])
            ),
          };
        }
        if (label) args.push(named('label', label));
        if (toggled) args.push(named('toggled', toggled));
        if (checked && checkedInput) {
          const checkedType = body.behaviors.find((fn) => fn.binding.id === checkedInput.fn)
            ?.binding.type;
          if (checkedType === 'bool') {
            args.push(named('checked', checked));
          } else {
            const isMixed: Expr = {
              kind: 'binary',
              op: '==',
              left: checked,
              right: { kind: 'string', value: 'mixed' },
            };
            const isTrue: Expr = {
              kind: 'binary',
              op: '==',
              left: checked,
              right: { kind: 'string', value: 'true' },
            };
            args.push(
              named('checked', {
                kind: 'cond',
                test: isMixed,
                then: { kind: 'null' },
                else: isTrue,
              }),
              named('mixed', isMixed)
            );
          }
        }
        if (readOnly) args.push(named('readOnly', readOnly));
        if (expanded) args.push(named('expanded', expanded));
        if (selected) args.push(named('selected', selected));
        if (valueText)
          args.push(
            named('value', {
              kind: 'cond',
              test: member(valueText, 'isEmpty'),
              then: { kind: 'null' },
              else: valueText,
            })
          );
        if (disabled) args.push(named('enabled', { kind: 'unary', op: '!', expr: disabled }));
        if (cap.callback)
          args.push(named('onTap', { kind: 'arrow', value: call(lowered.entry(cap.callback)) }));
        if (args.length || !hidden)
          tree = call(name(fw('Semantics')), [...args, named('child', tree)]);
        if (hidden)
          tree = call(name(fw('ExcludeSemantics')), [
            named('excluding', hidden),
            named('child', tree),
          ]);
        break;
      }
      case 'focusRoving':
        tree = call(name(host.support('ProtoFocus')), [
          named('focusNode', name(roving)),
          named('includeSemantics', { kind: 'bool', value: false }),
          named('child', tree),
        ]);
        break;
      case 'focusEntry': {
        // Without a fallback the region itself is never a stop.
        if (cap.policies?.fallback === 'none') break;
        const disabled = capInputExpr(lowered, cap, 'disabled');
        tree = call(name(host.support('ProtoFocus')), [
          ...(disabled
            ? [named('canRequestFocus', { kind: 'unary', op: '!', expr: disabled })]
            : []),
          ...(entryNode ? [named('focusNode', name(entryNode))] : []),
          named('child', tree),
        ]);
        break;
      }
      case 'focusScope':
        tree = call(name(fw('FocusScope')), [named('child', tree)]);
        break;
      case 'boundary': {
        const outside = capInputExpr(lowered, cap, 'closeOnOutsidePress');
        const cb = cap.callback
          ? body.behaviors.find((behavior) => behavior.binding.id === cap.callback)
          : undefined;
        const invoke: Expr = cb
          ? {
              kind: 'closure',
              params: [{ name: '_' }],
              body: call(
                lowered.entry(cb.binding.id),
                cb.params.length ? [{ kind: 'string', value: 'outside.press' }] : []
              ),
            }
          : { kind: 'closure', params: [{ name: '_' }], body: [] };
        tree = call(name(fw('TapRegion')), [
          named(
            'onTapOutside',
            outside ? { kind: 'cond', test: outside, then: invoke, else: { kind: 'null' } } : invoke
          ),
          named('child', tree),
        ]);
        break;
      }
    }
  }
  if (
    body.view.kind === 'svg' &&
    admitted.drawings.get(body.view)!.hidden &&
    ctx.capOf('accessible')
  )
    tree = call(name(fw('ExcludeSemantics')), [named('child', tree)]);
  tree = wrapFocusAndKeys(ctx, tree, root, local.pressGroups);
  // Focus, press and label of a tab belong to the one node its tab bar holds.
  if (ctx.capOf('accessible')?.meta?.role === 'tab')
    tree = call(name(fw('MergeSemantics')), [named('child', tree)]);
  const buildTree: Expr = overlayCtrl
    ? call(name(fw('OverlayPortal')), [
        named('controller', name(overlayCtrl)),
        named('overlayChildBuilder', { kind: 'closure', params: [{ name: '_' }], body: tree }),
        named('child', shrink),
      ])
    : tree;
  // Each provider publishes a build snapshot and reads live while mounted.
  const buildStmts: Stmt[] = [];
  const buildNames = new NameAllocator([
    ...LOCAL_RESERVED,
    ...CLASS_RESERVED,
    ...topReserved,
    ...lowered.memberNames(),
  ]);
  const provided = body.provides.map((prov, idx) => {
    const snap = buildNames.take(`p${idx}`);
    const value = lowered.value(prov.fn);
    buildStmts.push({ kind: 'final', name: snap, init: value });
    return { key: contextKey(prov.key), snap, value };
  });
  let providedTree = buildTree;
  for (const { at, root: isRoot } of joined)
    if (isRoot)
      providedTree = call(name(host.support('ProtoPartScope')), [
        named('parts', name(at)),
        named('child', providedTree),
      ]);
  for (const { key, snap, value } of [...provided].reverse()) {
    providedTree = call(member(name(key), 'provideValue'), [
      named('sourceToken', name('this')),
      named('value', name(snap)),
      named('read', {
        kind: 'closure',
        body: { kind: 'cond', test: name('mounted'), then: value, else: name(snap) },
      }),
      named('child', providedTree),
    ]);
  }
  buildStmts.push({ kind: 'return', value: providedTree });
  const build: Member = {
    kind: 'method',
    override: true,
    ret: { name: fw('Widget') },
    name: 'build',
    params: [{ name: 'context', type: { name: fw('BuildContext') } }],
    body: buildStmts,
  };
  return { build, painters, shownPart, controlTargets };
}
