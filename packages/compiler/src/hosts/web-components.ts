/** Custom-element binding for an already compiled local TypeScript module. */
import ts from 'typescript';
import { viewNodes, type ComponentBody } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { unsupportedHostName } from '../targets/validate.ts';
import {
  ownsInstance,
  supportsLocalModule,
  type LocalHost,
  type LocalHostContext,
  type NativeSignal,
} from '../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../emit/typescript-ast.ts';
import {
  tsVariable as variable,
  tsBlock as block,
  tsParam as param,
} from '../emit/typescript-flow.ts';

let cachedDomMembers: Set<string> | undefined;

function htmlElementMembers(): ReadonlySet<string> {
  if (cachedDomMembers) return cachedDomMembers;
  const opts: ts.CompilerOptions = {
    lib: ['lib.dom.d.ts', 'lib.es2022.d.ts'],
    types: [],
    noEmit: true,
  };
  const host = ts.createCompilerHost(opts);
  const probe = '__pui_el__.ts';
  const origGet = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...rest) =>
    name === probe
      ? ts.createSourceFile(probe, 'declare const el: HTMLElement;', ts.ScriptTarget.ES2022)
      : origGet(name, ...rest);
  const program = ts.createProgram([probe], opts, host);
  const checker = program.getTypeChecker();
  const decl = (program.getSourceFile(probe)!.statements[0] as ts.VariableStatement).declarationList
    .declarations[0]!;
  cachedDomMembers = new Set([
    'constructor',
    'connectedCallback',
    'disconnectedCallback',
    'connectedMoveCallback',
    'adoptedCallback',
    'attributeChangedCallback',
    ...checker.getPropertiesOfType(checker.getTypeAtLocation(decl.name)).map((sym) => sym.name),
  ]);
  return cachedDomMembers;
}

/** A public name may not reuse a built-in member, a callback or a reserved host property. */
export function checkWebComponentsName(
  name: string,
  reserved: readonly string[],
  source: ComponentBody['source'],
  binding: string,
  conflict = false
): void {
  if (
    conflict ||
    htmlElementMembers().has(name) ||
    name === 'appearance' ||
    reserved.includes(name)
  )
    unsupportedHostName(
      'web-components',
      name,
      source,
      'HTMLElement member, lifecycle callback, or reserved property already uses this name.',
      [binding]
    );
}

/** Inputs, projections and actions become members of the element. */
export function validateWebComponentsSurface(body: ComponentBody, reserved: readonly string[]) {
  const sourceOf = (fn: string) =>
    body.behaviors.find((b) => b.binding.id === fn)?.binding.source ?? body.source;
  const inputs = new Set(body.props.map((p) => p.name)),
    projected = new Set(body.projections.map((p) => p.name));
  for (const p of body.props) checkWebComponentsName(p.name, reserved, p.source, p.id);
  for (const p of body.projections) checkWebComponentsName(p.name, reserved, sourceOf(p.fn), p.fn);
  for (const a of body.actions)
    checkWebComponentsName(
      a.name,
      reserved,
      sourceOf(a.fn),
      a.fn,
      inputs.has(a.name) && !projected.has(a.name)
    );
}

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

/** This host keeps one view's state in its connection closure. It has no handle,
 * Context or slots, and its tree is HTML elements and text. Inputs are element
 * properties read on each render; events are declared, since nothing dispatches
 * one without a public owner. */
export function supportsWebComponentsLocal(unit: LoweredUnit): boolean {
  const { ir } = unit;
  return (
    (unit.bodies.get(ir.id)!.localOnly || !ownsInstance(ir)) &&
    !ir.keys.length &&
    !ir.consumes.length &&
    !ir.provides.length &&
    ir.view.kind === 'element' &&
    [...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        (node.kind === 'element' && (!node.disabled || node.tag === 'button'))
    ) &&
    supportsLocalModule(unit)
  );
}

/** Every identifier the generated shell leaves unbound. Module names may not shadow one. */
export const WEB_COMPONENT_GLOBALS = [
  'HTMLElement',
  'queueMicrotask',
  'String',
  'undefined',
  'globalThis',
];

const typeRef = (name: string | ts.EntityName, args?: readonly ts.TypeNode[]) =>
  f.createTypeReferenceNode(name, args);
const global = (name: string, args?: readonly ts.TypeNode[]) =>
  typeRef(f.createQualifiedName(id('globalThis'), name), args);
const optional = (type: ts.TypeNode) =>
  f.createUnionTypeNode([type, f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword)]);
const readonly = [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)];

/** Typed CustomEvent members merged into the element's listener methods. */
function eventDeclarations(
  element: string,
  map: string,
  key: string,
  signals: readonly NativeSignal[]
): ts.Statement[] {
  const indexed = (on: ts.TypeNode, k: ts.TypeNode) => f.createIndexedAccessTypeNode(on, k);
  const K = typeRef('K'),
    keyOf = (type: ts.TypeNode) => f.createTypeOperatorNode(ts.SyntaxKind.KeyOfKeyword, type),
    dom = global('HTMLElementEventMap'),
    pick = (on: ts.TypeNode) =>
      f.createConditionalTypeNode(
        K,
        keyOf(on),
        indexed(on, K),
        f.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword)
      ),
    event = f.createUnionTypeNode([pick(typeRef(map)), pick(dom)]),
    voidType = f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
    handler = (type: ts.TypeNode) =>
      f.createTypeLiteralNode([
        f.createPropertySignature(
          readonly,
          'handleEvent',
          undefined,
          f.createFunctionTypeNode(undefined, [param('event', type)], voidType)
        ),
      ]),
    nullable = (...types: ts.TypeNode[]) =>
      f.createUnionTypeNode([...types, f.createLiteralTypeNode(f.createNull())]),
    typeParam = (constraint: ts.TypeNode) => [
      f.createTypeParameterDeclaration(undefined, 'K', constraint),
    ];
  const members = (['add', 'remove'] as const).flatMap((verb) => {
    const name = `${verb}EventListener`,
      options = f.createParameterDeclaration(
        undefined,
        undefined,
        'options',
        f.createToken(ts.SyntaxKind.QuestionToken),
        f.createUnionTypeNode([
          f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword),
          global(verb === 'add' ? 'AddEventListenerOptions' : 'EventListenerOptions'),
        ])
      ),
      signature = (
        types: ts.TypeParameterDeclaration[] | undefined,
        type: ts.TypeNode,
        listener: ts.TypeNode
      ) =>
        f.createMethodSignature(
          undefined,
          name,
          undefined,
          types,
          [param('type', type), param('listener', listener), options],
          voidType
        );
    return [
      signature(
        typeParam(typeRef(key)),
        K,
        nullable(
          f.createParenthesizedType(
            f.createFunctionTypeNode(
              undefined,
              [param('this', typeRef(element)), param('event', event)],
              voidType
            )
          ),
          handler(event)
        )
      ),
      signature(
        typeParam(f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)),
        f.createConditionalTypeNode(
          K,
          typeRef(key),
          f.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword),
          K
        ),
        nullable(global('EventListenerOrEventListenerObject'))
      ),
      signature(
        undefined,
        f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
        nullable(global('EventListener'), handler(global('Event')))
      ),
    ];
  });
  return [
    f.createInterfaceDeclaration(
      undefined,
      map,
      undefined,
      undefined,
      signals.map(({ name, type, unit }) =>
        f.createPropertySignature(
          readonly,
          name,
          undefined,
          global('CustomEvent', [unit ? f.createLiteralTypeNode(f.createNull()) : type])
        )
      )
    ),
    f.createTypeAliasDeclaration(
      undefined,
      key,
      undefined,
      f.createUnionTypeNode([keyOf(typeRef(map)), keyOf(dom)])
    ),
    f.createInterfaceDeclaration(undefined, element, undefined, undefined, members),
  ];
}

export function webComponentsLocalBinding({
  names,
  imports,
  localName,
}: LocalHostContext): LocalHost {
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
  // Inputs are element properties. A write schedules a render of the mounted view.
  const inputs: { name: string; type: ts.TypeNode; field: string }[] = [],
    signals: NativeSignal[] = [],
    renderSetup: ts.Statement[] = [],
    scheduler = priv('#invalidate');
  return {
    inputAbsence: 'defined-value',
    input({ name, type }) {
      inputs.push({ name, type, field: `#in_${name}` });
      return priv(`#in_${name}`);
    },
    // Only a public owner dispatches; without one the events are declared.
    signal(spec, _component) {
      signals.push(spec);
      return undefined;
    },
    render(setup, view) {
      renderSetup.push(...setup);
      return view;
    },
    declarations: () =>
      signals.length
        ? eventDeclarations(
            localName,
            names.take(`${localName}Events`),
            names.take(`${localName}Key`),
            signals
          )
        : [],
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
        build.push(
          variable(name, call(member(document, 'createElement'), [f.createStringLiteral(tag)]))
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
      patch.unshift(...renderSetup);
      if (inputs.length) invalidates = true;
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
          ),
          ...(inputs.length ? [assign(scheduler, id(invalidate))] : [])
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
            ...(inputs.length
              ? [
                  f.createConstructorDeclaration(
                    undefined,
                    [],
                    block([
                      stmt(call(f.createSuper())),
                      stmt(
                        call(
                          id(
                            imports.add('@proto.ui/compiler/support/elements', 'upgradeProperties')
                          ),
                          [
                            f.createThis(),
                            f.createArrayLiteralExpression(
                              inputs.map(({ name }) => f.createStringLiteral(name))
                            ),
                          ]
                        )
                      ),
                    ])
                  ),
                  f.createPropertyDeclaration(
                    undefined,
                    f.createPrivateIdentifier('#invalidate'),
                    undefined,
                    optional(
                      f.createParenthesizedType(f.createFunctionTypeNode(undefined, [], voidType()))
                    ),
                    undefined
                  ),
                ]
              : []),
            ...inputs.flatMap(({ name, type, field }) => [
              f.createPropertyDeclaration(
                undefined,
                f.createPrivateIdentifier(field),
                undefined,
                optional(type),
                undefined
              ),
              f.createGetAccessorDeclaration(
                undefined,
                name,
                [],
                optional(type),
                block([f.createReturnStatement(priv(field))])
              ),
              f.createSetAccessorDeclaration(
                undefined,
                name,
                [param('value', optional(type))],
                block([
                  assign(priv(field), id('value')),
                  stmt(
                    f.createCallChain(
                      scheduler,
                      f.createToken(ts.SyntaxKind.QuestionDotToken),
                      undefined,
                      []
                    )
                  ),
                ])
              ),
            ]),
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
