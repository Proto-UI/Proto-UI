/** Custom-element binding for an already compiled local TypeScript module. */
import ts from 'typescript';
import { viewNodes } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import {
  supportsLocalModule,
  type LocalHost,
  type LocalHostContext,
} from '../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../emit/typescript-ast.ts';
import { tsVariable as variable, tsBlock as block } from '../emit/typescript-flow.ts';

type Attributes = readonly [string, ts.Expression][];
const stmt = (value: ts.Expression) => f.createExpressionStatement(value);
const assign = (place: ts.Expression, value: ts.Expression) =>
  stmt(f.createAssignment(place, value));
const arrow = (statements: readonly ts.Statement[]) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, block(statements));
const priv = (name: string) =>
  f.createPropertyAccessExpression(f.createThis(), f.createPrivateIdentifier(name));
const leave = (condition: ts.Expression) =>
  f.createIfStatement(condition, f.createReturnStatement());
const either = (left: ts.Expression, right: ts.Expression) =>
  f.createBinaryExpression(left, ts.SyntaxKind.BarBarToken, right);
const microtask = (statements: readonly ts.Statement[]) =>
  stmt(call(id('queueMicrotask'), [arrow(statements)]));
const voidType = () => f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword);
const method = (name: string, statements: readonly ts.Statement[]) =>
  f.createMethodDeclaration(
    undefined,
    undefined,
    name,
    undefined,
    undefined,
    [],
    voidType(),
    block(statements)
  );

/** This host keeps one view's state in its connection closure. It has no public
 * inputs, handle, events or slots, and its tree is HTML elements and text. */
export function supportsWebComponentsLocal(unit: LoweredUnit): boolean {
  const { view } = unit.ir;
  return (
    unit.bodies.get(unit.ir.id)!.localOnly &&
    view.kind === 'element' &&
    [...viewNodes(view)].every(
      (node) => node.kind === 'text' || (node.kind === 'element' && node.tag !== 'native-control')
    ) &&
    supportsLocalModule(unit)
  );
}

/** Every identifier the generated shell leaves unbound. Module names may not shadow one. */
export const WEB_COMPONENT_GLOBALS = ['HTMLElement', 'queueMicrotask', 'String', 'undefined'];

export function webComponentsLocalBinding({ names, localName }: LocalHostContext): LocalHost {
  const refuse = (subject: string): never => {
    throw new TypeError(`The local Web Components host does not admit ${subject}.`);
  };
  for (const name of WEB_COMPONENT_GLOBALS) if (!names.has(name)) names.take(name);
  const root = names.take('_root'),
    render = names.take('$render'),
    invalidate = names.take('$invalidate'),
    stale = names.take('$stale');
  const mounted = priv('#root'),
    epoch = priv('#epoch'),
    document = member(f.createThis(), 'ownerDocument');
  const detached = f.createStrictInequality(mounted, id(root));
  const attached = f.createStrictEquality(mounted, id(root));
  // Children are lowered before their parent, so names wait for the known root.
  const elements = new Map<
    ts.Expression,
    { tag: string; attributes: Attributes; children: readonly ts.Expression[] }
  >();
  let invalidates = false;
  return {
    inputAbsence: 'defined-value',
    input: () => refuse('inputs'),
    signal: () => refuse('events'),
    contextKey: () => refuse('Context keys'),
    contextRead: () => refuse('Context reads'),
    contextProvide: () => refuse('Context providers'),
    appearance: () => refuse('appearance'),
    slot: () => refuse('slots'),
    stable: () => refuse('owned resources'),
    get publicOwner(): LocalHost['publicOwner'] {
      return refuse('a public owner');
    },
    storage(name, type, writable, _hint, select) {
      if (select) refuse('input-selected storage');
      const place = id(name);
      return {
        live: place,
        rendered: place,
        initialize: (value) => [variable(name, value, type, writable)],
        write: (value) => [assign(place, value)],
      };
    },
    inactive: detached,
    notify() {
      invalidates = true;
      return stmt(call(id(invalidate)));
    },
    element(tag, svg, attributes, children) {
      if (svg) refuse('SVG');
      const handle = f.createIdentifier(tag);
      elements.set(handle, { tag, attributes, children });
      return handle;
    },
    module(body, view, rootSlot, handle, lifecycle) {
      if (rootSlot || handle || lifecycle || !elements.has(view)) refuse('this module shell');
      const build: ts.Statement[] = [],
        patch: ts.Statement[] = [];
      const create = (handle: ts.Expression, name: string) => {
        const { tag, attributes, children } = elements.get(handle)!,
          node = id(name);
        const disabledNonButton =
          tag !== 'button' && attributes.some(([key]) => key === 'disabled');
        const nodeType = disabledNonButton
          ? f.createIntersectionTypeNode([
              f.createTypeReferenceNode('HTMLElement'),
              f.createTypeLiteralNode([
                f.createPropertySignature(
                  undefined,
                  'disabled',
                  f.createToken(ts.SyntaxKind.QuestionToken),
                  f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword)
                ),
              ]),
            ])
          : undefined;
        build.push(
          variable(
            name,
            call(member(document, 'createElement'), [f.createStringLiteral(tag)]),
            nodeType
          )
        );
        for (const [key, value] of attributes)
          if (key === 'type') build.push(assign(member(node, key), value));
          else if (key === 'onClick')
            build.push(
              stmt(call(member(node, 'addEventListener'), [f.createStringLiteral('click'), value]))
            );
          else if (key === 'className' || key === 'disabled')
            patch.push(assign(member(node, key), value));
          else if (key === 'tabIndex')
            patch.push(
              stmt(
                call(member(node, 'setAttribute'), [
                  f.createStringLiteral('tabindex'),
                  call(id('String'), [value]),
                ])
              )
            );
          else refuse(`the ${key} attribute`);
        for (const child of children)
          if (elements.has(child)) {
            const inner = names.take('node');
            create(child, inner);
            build.push(stmt(call(member(node, 'append'), [id(inner)])));
          } else {
            const text = names.take('text');
            build.push(
              variable(
                text,
                call(member(node, 'appendChild'), [
                  call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                ])
              )
            );
            patch.push(assign(member(id(text), 'data'), child));
          }
      };
      create(view, root);
      const draws = invalidates || patch.length > 0;
      if (invalidates)
        build.push(
          variable(stale, f.createFalse(), undefined, true),
          variable(
            invalidate,
            arrow([
              leave(either(id(stale), detached)),
              assign(id(stale), f.createTrue()),
              microtask([
                assign(id(stale), f.createFalse()),
                f.createIfStatement(attached, stmt(call(id(render)))),
              ]),
            ])
          )
        );
      if (draws) build.push(variable(render, arrow(patch)));
      const pending = names.take('$epoch');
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
              undefined,
              f.createUnionTypeNode([
                f.createTypeReferenceNode('HTMLElement'),
                f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
              ]),
              undefined
            ),
            f.createPropertyDeclaration(
              undefined,
              f.createPrivateIdentifier('#epoch'),
              undefined,
              undefined,
              f.createNumericLiteral(0)
            ),
            // One view owns its state. A move keeps both; retirement drops both.
            method('connectedCallback', [
              leave(either(f.createLogicalNot(member(f.createThis(), 'isConnected')), mounted)),
              ...body,
              ...build,
              assign(mounted, id(root)),
              stmt(call(member(f.createThis(), 'append'), [id(root)])),
              ...(draws ? [stmt(call(id(render)))] : []),
            ]),
            method('disconnectedCallback', [
              variable(root, mounted),
              leave(f.createLogicalNot(id(root))),
              variable(pending, f.createPrefixIncrement(epoch)),
              microtask([
                leave(
                  either(
                    f.createStrictInequality(id(pending), epoch),
                    member(f.createThis(), 'isConnected')
                  )
                ),
                assign(mounted, id('undefined')),
                stmt(call(member(id(root), 'remove'))),
              ]),
            ]),
          ]
        ),
      ];
    },
  };
}
