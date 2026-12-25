/** Fast-path native button binding for a checked local-only custom element. */
import ts from 'typescript';
import { buttonCommit } from '../../middle/body-facts.ts';
import type { LoweredUnit } from '../../middle.ts';
import type { LocalHostBinding } from '../../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../../emit/typescript-ast.ts';
import { tsBlock as block, tsVariable as variable } from '../../emit/typescript-flow.ts';
import { arrow, assign, priv, stmt } from './ast.ts';

const nativeButtonUnsupported = (): never => {
  throw new TypeError('Unexpected nonlocal custom element operation.');
};

const nativeButtonMethod = (name: string, body: readonly ts.Statement[]) =>
  f.createMethodDeclaration(
    undefined,
    undefined,
    name,
    undefined,
    undefined,
    [],
    undefined,
    block(body)
  );

/** A checked local button owns a retained native button across connection moves. */
const bindNativeButton: LocalHostBinding = ({ names }) => {
  names.take('queueMicrotask');
  const button = id(names.take('button')),
    pending = id(names.take('pending')),
    label = id(names.take('label')),
    render = id(names.take('render')),
    invalidate = id(names.take('invalidate'));
  const self = f.createThis();
  const root = f.createPropertyAccessExpression(self, f.createPrivateIdentifier('#root'));
  const connected = member(self, 'isConnected');
  const stale = f.createStrictInequality(button, root);
  const enqueue = (body: ts.Statement[]) => stmt(call(id('queueMicrotask'), [arrow(body)]));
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
      const update = [
        ...(disabled ? [assign(member(button, 'disabled'), disabled)] : []),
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
        stmt(call(member(button, 'append'), [label])),
        variable(pending.text, f.createFalse(), undefined, true),
        variable(render.text, arrow(update)),
        variable(
          invalidate.text,
          arrow([
            f.createIfStatement(pending, f.createReturnStatement()),
            assign(pending, f.createTrue()),
            enqueue([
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
        f.createClassDeclaration(
          undefined,
          '$Element',
          undefined,
          [
            f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
              f.createExpressionWithTypeArguments(id('HTMLElement'), undefined),
            ]),
          ],
          [
            f.createPropertyDeclaration(
              undefined,
              f.createPrivateIdentifier('#root'),
              f.createToken(ts.SyntaxKind.QuestionToken),
              f.createTypeReferenceNode('HTMLButtonElement'),
              undefined
            ),
            f.createPropertyDeclaration(
              undefined,
              f.createPrivateIdentifier('#epoch'),
              undefined,
              f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword),
              f.createNumericLiteral(0)
            ),
            nativeButtonMethod('connectedCallback', [
              f.createIfStatement(
                f.createLogicalOr(root, f.createLogicalNot(connected)),
                f.createReturnStatement()
              ),
              ...body,
              ...setup,
              assign(root, view),
              stmt(call(member(self, 'append'), [root])),
            ]),
            nativeButtonMethod('disconnectedCallback', [
              variable(id('$epoch'), f.createPrefixIncrement(priv('#epoch'))),
              enqueue([
                f.createIfStatement(
                  f.createLogicalOr(
                    f.createStrictInequality(
                      id('$epoch'),
                      f.createPropertyAccessExpression(self, f.createPrivateIdentifier('#epoch'))
                    ),
                    f.createLogicalOr(connected, f.createLogicalNot(root))
                  ),
                  f.createReturnStatement()
                ),
                stmt(call(member(root, 'remove'))),
                assign(root, id('undefined')),
              ]),
            ]),
          ]
        ),
      ];
    },
  };
};

export function nativeButtonLocalBinding(unit: LoweredUnit) {
  const { ir } = unit,
    view = ir.view;
  if (
    !unit.bodies.get(ir.id)!.localOnly ||
    !buttonCommit(ir) ||
    view.kind !== 'element' ||
    view.tag !== 'button' ||
    view.style ||
    view.tabIndex ||
    view.activate ||
    view.children.length !== 1 ||
    view.children[0]?.kind !== 'text' ||
    ir.externs.length ||
    ir.types.length ||
    ir.components.length ||
    ir.keys.length ||
    ir.families?.length
  )
    return;
  return { bind: bindNativeButton, localName: '$Element' };
}
