import ts from 'typescript';
import { buttonCommit, type LoweredUnit } from '../middle.ts';
import { call, factory as f, identifier as id, member } from '../emit/typescript-ast.ts';
import { tsBlock as block, tsVariable as variable } from '../emit/typescript-flow.ts';
import { lowerLocalModule, type LocalHostBinding } from '../emit/typescript-local.ts';

const unsupported = (): never => {
  throw new TypeError('Unexpected nonlocal custom element operation.');
};
const stmt = f.createExpressionStatement;
const set = (place: ts.Expression, value: ts.Expression) => stmt(f.createAssignment(place, value));
const arrow = (statements: readonly ts.Statement[]) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, block(statements));
const method = (name: string, body: readonly ts.Statement[]) =>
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

/** A local owner is the lifetime of its retained button, not a connection callback. */
const bindButton: LocalHostBinding = ({ names, localName }) => {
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
    input: unsupported,
    signal: unsupported,
    contextKey: unsupported,
    contextRead: unsupported,
    contextProvide: unsupported,
    stable: unsupported,
    appearance: unsupported,
    slot: unsupported,
    get publicOwner(): never {
      return unsupported();
    },
    inactive: f.createLogicalOr(stale, f.createLogicalNot(connected)),
    storage(name, type, writable) {
      const place = id(name);
      return {
        live: place,
        rendered: place,
        initialize: (value) => [variable(name, value, type, writable)],
        write: (value) => [set(place, value)],
      };
    },
    notify: () => stmt(call(invalidate)),
    element(_tag, _svg, attributes, children) {
      const props = new Map(attributes);
      const click = props.get('onClick')!;
      const disabled = props.get('disabled');
      const update = [
        ...(disabled ? [set(member(button, 'disabled'), disabled)] : []),
        set(member(label, 'data'), children[0]!),
      ];
      const doc = member(self, 'ownerDocument');
      setup.push(
        variable(
          button.text,
          call(member(doc, 'createElement'), [f.createStringLiteral('button')])
        ),
        variable(label.text, call(member(doc, 'createTextNode'), [f.createStringLiteral('')])),
        set(member(button, 'type'), props.get('type')!),
        stmt(call(member(button, 'append'), [label])),
        variable(pending.text, f.createFalse(), undefined, true),
        variable(render.text, arrow(update)),
        variable(
          invalidate.text,
          arrow([
            f.createIfStatement(pending, f.createReturnStatement()),
            set(pending, f.createTrue()),
            enqueue([
              set(pending, f.createFalse()),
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
          localName,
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
            method('connectedCallback', [
              f.createIfStatement(
                f.createLogicalOr(root, f.createLogicalNot(connected)),
                f.createReturnStatement()
              ),
              ...body,
              ...setup,
              set(root, view),
              stmt(call(member(self, 'append'), [root])),
            ]),
            method('disconnectedCallback', [
              enqueue([
                f.createIfStatement(
                  f.createLogicalOr(connected, f.createLogicalNot(root)),
                  f.createReturnStatement()
                ),
                stmt(call(member(root, 'remove'))),
                set(root, id('undefined')),
              ]),
            ]),
          ]
        ),
      ];
    },
  };
};

export function nativeButtonModule(unit: LoweredUnit, publicName?: string) {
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
  const file = lowerLocalModule(unit, bindButton, {
    ...(publicName === undefined ? {} : { publicName }),
    localName: '$Element',
  });
  if (!file) return unsupported();
  return file;
}
