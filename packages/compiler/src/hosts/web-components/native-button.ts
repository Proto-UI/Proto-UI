/** Fast-path native button binding for a checked local-only custom element. */
import ts from 'typescript';
import type { LoweredUnit } from '../../middle.ts';
import type { LocalHostBinding } from '../../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../../emit/typescript-ast.ts';
import { tsParam as param, tsVariable as variable } from '../../emit/typescript-flow.ts';
import { arrow, assign, elementClass, field, leave, method, microtask, priv, stmt } from './ast.ts';

const nativeButtonUnsupported = (): never => {
  throw new TypeError('Unexpected nonlocal custom element operation.');
};

/** A checked local button owns a retained native button across connection moves. */
const bindNativeButton: LocalHostBinding = ({ names }) => {
  names.take('queueMicrotask');
  const button = id(names.take('button')),
    pending = id(names.take('pending')),
    label = id(names.take('label')),
    render = id(names.take('render')),
    invalidate = id(names.take('invalidate'));
  const self = f.createThis();
  const root = priv('#root');
  const rootRef = priv('#rootRef');
  const connected = member(self, 'isConnected');
  const stale = f.createStrictInequality(button, root);
  const setup: ts.Statement[] = [];
  return {
    inputAbsence: 'defined-value',
    input: nativeButtonUnsupported,
    signal: nativeButtonUnsupported,
    contextKey: nativeButtonUnsupported,
    contextRead: nativeButtonUnsupported,
    contextProvide: nativeButtonUnsupported,
    stable: nativeButtonUnsupported,
    styleProjection: nativeButtonUnsupported,
    slot: nativeButtonUnsupported,
    sync: nativeButtonUnsupported,
    get publicOwner(): never {
      return nativeButtonUnsupported();
    },
    inactive: f.createLogicalOr(stale, f.createLogicalNot(connected)),
    storage(name, type, writable) {
      const place = id(name);
      return {
        live: place,
        rendered: place,
        initialize: (value) => [variable(name, value, type, writable)],
        write: (value) => [assign(place, value)],
      };
    },
    notify: () => stmt(call(invalidate)),
    element(_tag, _svg, attributes, children) {
      const props = new Map(attributes);
      const click = props.get('onClick')!;
      const disabled = props.get('disabled');
      const ariaDisabled = props.get('aria-disabled');
      const update = [
        ...(disabled ? [assign(member(button, 'disabled'), disabled)] : []),
        ...(ariaDisabled
          ? [
              stmt(
                call(member(button, 'setAttribute'), [
                  f.createStringLiteral('aria-disabled'),
                  ariaDisabled,
                ])
              ),
            ]
          : []),
        assign(member(label, 'data'), children[0]!),
      ];
      const doc = member(self, 'ownerDocument');
      setup.push(
        variable(
          button.text,
          call(member(doc, 'createElement'), [f.createStringLiteral('button')])
        ),
        variable(label.text, call(member(doc, 'createTextNode'), [f.createStringLiteral('')])),
        assign(member(button, 'type'), props.get('type')!),
        ...['data-pui-root-layout', 'part'].flatMap((key) =>
          props.has(key)
            ? [
                stmt(
                  call(member(button, 'setAttribute'), [
                    f.createStringLiteral(key),
                    props.get(key)!,
                  ])
                ),
              ]
            : []
        ),
        assign(rootRef, props.get('ref')!),
        stmt(call(member(button, 'append'), [label])),
        variable(pending.text, f.createFalse(), undefined, true),
        variable(render.text, arrow(update)),
        variable(
          invalidate.text,
          arrow([
            leave(pending),
            assign(pending, f.createTrue()),
            microtask([
              assign(pending, f.createFalse()),
              f.createIfStatement(f.createStrictEquality(button, root), stmt(call(render))),
            ]),
          ])
        ),
        stmt(call(member(button, 'addEventListener'), [f.createStringLiteral('click'), click])),
        stmt(call(render))
      );
      return button;
    },
    module(body, view) {
      return [
        elementClass('$Element', [
          f.createPropertyDeclaration(
            undefined,
            f.createPrivateIdentifier('#root'),
            f.createToken(ts.SyntaxKind.QuestionToken),
            f.createTypeReferenceNode('HTMLButtonElement'),
            undefined
          ),
          f.createPropertyDeclaration(
            undefined,
            f.createPrivateIdentifier('#rootRef'),
            f.createToken(ts.SyntaxKind.QuestionToken),
            f.createFunctionTypeNode(
              undefined,
              [
                param(
                  'element',
                  f.createUnionTypeNode([
                    f.createTypeReferenceNode('HTMLElement'),
                    f.createLiteralTypeNode(f.createNull()),
                  ])
                ),
              ],
              f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
            ),
            undefined
          ),
          field(
            '#epoch',
            f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword),
            f.createNumericLiteral(0)
          ),
          method('connectedCallback', [
            leave(f.createLogicalNot(connected)),
            f.createIfStatement(
              root,
              f.createBlock(
                [
                  f.createIfStatement(rootRef, stmt(call(rootRef, [root]))),
                  f.createReturnStatement(),
                ],
                true
              )
            ),
            ...body,
            ...setup,
            assign(root, view),
            stmt(call(member(self, 'append'), [root])),
            stmt(call(rootRef, [root])),
          ]),
          method('disconnectedCallback', [
            variable(id('$epoch'), f.createPrefixIncrement(priv('#epoch'))),
            microtask([
              leave(
                f.createLogicalOr(
                  f.createStrictInequality(id('$epoch'), priv('#epoch')),
                  f.createLogicalOr(connected, f.createLogicalNot(root))
                )
              ),
              f.createIfStatement(rootRef, stmt(call(rootRef, [f.createNull()]))),
              assign(rootRef, id('undefined')),
              stmt(call(member(root, 'remove'))),
              assign(root, id('undefined')),
            ]),
          ]),
        ]),
      ];
    },
  };
};

export function nativeButtonLocalBinding(unit: LoweredUnit) {
  const { ir } = unit,
    view = ir.view;
  const surface = unit.bodies.get(ir.id)!.resolvedRootSurface;
  const children = view.kind === 'fragment' ? view.children : [view];
  // A local-only body can have no connection or a single checked button commit.
  if (
    !unit.bodies.get(ir.id)!.localOnly ||
    ir.connections?.length !== 1 ||
    surface.resolution.kind !== 'declared' ||
    surface.resolution.tag !== 'button' ||
    children.length !== 1 ||
    children[0]?.kind !== 'text' ||
    ir.externs.length ||
    ir.types.length ||
    ir.components.length ||
    ir.keys.length ||
    ir.families?.length
  )
    return;
  return { bind: bindNativeButton, localName: '$Element' };
}
