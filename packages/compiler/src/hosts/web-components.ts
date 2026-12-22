/** Custom-element binding for an already compiled local TypeScript module. */
import ts from 'typescript';
import { viewNodes, type ComponentBody } from '../ir.ts';
import { buttonCommit, type LoweredUnit } from '../middle.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { checkViewChildParents } from '../targets/host-props.ts';
import { svgAttributeName } from '../capabilities.ts';
import {
  supportsLocalModule,
  lowerLocalModule,
  ownsPublicInstance,
  type LocalHost,
  type LocalHostBinding,
  type LocalHostContext,
  type NativeInput,
  type NativeSignal,
} from '../emit/typescript-local.ts';
import {
  call,
  factory as f,
  getOrigin,
  identifier as id,
  member,
  propertyName,
  withOrigin,
} from '../emit/typescript-ast.ts';
import {
  tsVariable as variable,
  tsBlock as block,
  tsParam as param,
} from '../emit/typescript-flow.ts';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const NATIVE_CONTROL_CAPABILITIES = ['file-picker', 'image-view', 'text-control'] as const;
export const WEB_COMPONENTS_ADMITTED_CAPABILITIES = [
  'accessible',
  'focusRoving',
  'focusEntry',
  'axis',
  'boundary',
  'control-label',
  ...NATIVE_CONTROL_CAPABILITIES,
  'focusScope',
  'geometry',
  'hitParticipation',
  'material',
  'material-rule',
  'overlay',
  'positioning',
  'preferences',
  'presence',
  'scroll',
  'window',
] as const;
let cachedDomMembers: Set<string> | undefined;
const contextKeyTypes = new WeakMap<ts.Expression, ts.TypeNode>();
const anatomyDomainTypes = new WeakMap<ts.Expression, ts.TypeNode>();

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
    name === 'setProps' ||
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
  checkViewChildParents(
    body.view,
    (_, child) =>
      reject(
        'host-lowering',
        body.source,
        `Web Components cannot compose ${JSON.stringify(child.component)} under two host elements.`,
        [body.id]
      ),
    true
  );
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
  const picker = body.capabilities.find((c) => c.kind === 'file-picker');
  const resetCmd = picker?.meta?.reset;
  if (picker && resetCmd !== undefined)
    checkWebComponentsName(resetCmd, reserved, picker.source, body.id, inputs.has(resetCmd));
  const focus = body.capabilities.find((c) => c.kind === 'focus');
  const focusCmd = focus?.meta?.command;
  if (focus && focusCmd !== undefined)
    checkWebComponentsName(focusCmd, reserved, focus.source, body.id, inputs.has(focusCmd));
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
const thunk = () => f.createFunctionTypeNode(undefined, [], voidType());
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

const nativeButtonUnsupported = (): never => {
  throw new TypeError('Unexpected nonlocal custom element operation.');
};
const nativeButtonStmt = (value: ts.Expression) => f.createExpressionStatement(value);
const nativeButtonSet = (place: ts.Expression, value: ts.Expression) =>
  nativeButtonStmt(f.createAssignment(place, value));
const nativeButtonArrow = (statements: readonly ts.Statement[]) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, block(statements));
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
  const enqueue = (body: ts.Statement[]) =>
    nativeButtonStmt(call(id('queueMicrotask'), [nativeButtonArrow(body)]));
  const setup: ts.Statement[] = [];
  return {
    inputAbsence: 'defined-value',
    input: nativeButtonUnsupported,
    signal: nativeButtonUnsupported,
    contextKey: nativeButtonUnsupported,
    contextRead: nativeButtonUnsupported,
    contextProvide: nativeButtonUnsupported,
    stable: nativeButtonUnsupported,
    appearance: nativeButtonUnsupported,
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
        write: (value) => [nativeButtonSet(place, value)],
      };
    },
    notify: () => nativeButtonStmt(call(invalidate)),
    element(_tag, _svg, attributes, children) {
      const props = new Map(attributes);
      const click = props.get('onClick')!;
      const disabled = props.get('disabled');
      const update = [
        ...(disabled ? [nativeButtonSet(member(button, 'disabled'), disabled)] : []),
        nativeButtonSet(member(label, 'data'), children[0]!),
      ];
      const doc = member(self, 'ownerDocument');
      setup.push(
        variable(
          button.text,
          call(member(doc, 'createElement'), [f.createStringLiteral('button')])
        ),
        variable(label.text, call(member(doc, 'createTextNode'), [f.createStringLiteral('')])),
        nativeButtonSet(member(button, 'type'), props.get('type')!),
        nativeButtonStmt(call(member(button, 'append'), [label])),
        variable(pending.text, f.createFalse(), undefined, true),
        variable(render.text, nativeButtonArrow(update)),
        variable(
          invalidate.text,
          nativeButtonArrow([
            f.createIfStatement(pending, f.createReturnStatement()),
            nativeButtonSet(pending, f.createTrue()),
            enqueue([
              nativeButtonSet(pending, f.createFalse()),
              f.createIfStatement(
                f.createStrictEquality(button, root),
                nativeButtonStmt(call(render))
              ),
            ]),
          ])
        ),
        nativeButtonStmt(
          call(member(button, 'addEventListener'), [f.createStringLiteral('click'), click])
        ),
        nativeButtonStmt(call(render))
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
              nativeButtonSet(root, view),
              nativeButtonStmt(call(member(self, 'append'), [root])),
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
                nativeButtonStmt(call(member(root, 'remove'))),
                nativeButtonSet(root, id('undefined')),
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
  const file = lowerLocalModule(unit, bindNativeButton, {
    ...(publicName === undefined ? {} : { publicName }),
    localName: '$Element',
  });
  if (!file) return nativeButtonUnsupported();
  return file;
}

/** Inputs are element properties and handle members are element members. A view
 * without a public owner lives in its connection; a public owner opens one view
 * that outlives moves and serves the handle before the first connection. Root
 * accessible, control-label, focus, preferences, scroll, style-rule, trigger,
 * native-control capabilities and static prop-free child composition, including
 * composed Context graphs, lower natively; other capabilities, Context watched
 * by observers, and inputs published into local state with observers stay on
 * the existing emitter. */
export function supportsWebComponentsLocal(unit: LoweredUnit): boolean {
  const { ir } = unit;
  const bodies = [ir, ...ir.components];
  return (
    bodies.every((body) => {
      const info = unit.bodies.get(body.id)!,
        inputIds = new Set(body.props.map((input) => input.id)),
        contextIds = new Set(body.consumes.map((item) => item.binding.id)),
        nativeControls = body.capabilities.filter((cap) =>
          NATIVE_CONTROL_CAPABILITIES.includes(
            cap.kind as (typeof NATIVE_CONTROL_CAPABILITIES)[number]
          )
        );
      return (
        body.capabilities.every(
          (use) =>
            use.kind === 'accessible' ||
            use.kind === 'anatomy' ||
            use.kind === 'axis' ||
            use.kind === 'boundary' ||
            use.kind === 'control-label' ||
            use.kind === 'focus' ||
            use.kind === 'focusRoving' ||
            use.kind === 'focusEntry' ||
            use.kind === 'focusScope' ||
            use.kind === 'geometry' ||
            use.kind === 'hitParticipation' ||
            use.kind === 'material' ||
            use.kind === 'material-rule' ||
            use.kind === 'overlay' ||
            use.kind === 'positioning' ||
            use.kind === 'preferences' ||
            use.kind === 'presence' ||
            use.kind === 'scroll' ||
            use.kind === 'style-rule' ||
            use.kind === 'trigger' ||
            use.kind === 'window' ||
            NATIVE_CONTROL_CAPABILITIES.includes(
              use.kind as (typeof NATIVE_CONTROL_CAPABILITIES)[number]
            )
        ) &&
        // Without a public owner a provided value reads inputs and consumed contexts only.
        (ownsPublicInstance(unit, body) ||
          body.provides.every(({ fn }) =>
            [...info.behaviors.get(fn)!.reads].every(
              (read) => inputIds.has(read) || contextIds.has(read)
            )
          )) &&
        // The root slot is mounted through the element owner. Nested slots still
        // bind the element's children between markers and cannot own the module.
        (body.view.kind !== 'slot' || !ownsPublicInstance(unit, body) || body === ir) &&
        [...viewNodes(body.view)].every(
          (node) =>
            node.kind === 'text' ||
            node.kind === 'child' ||
            node.kind === 'svg' ||
            node.kind === 'geometry-choice' ||
            node.kind === 'slot' ||
            (node.kind === 'element' &&
              (node.tag !== 'native-control' ||
                (node === body.view && nativeControls.length === 1)))
        )
      );
    }) &&
    supportsLocalModule(unit, {
      keyedChildren: true,
      dynamicChildKeys: true,
      localOnlyContextKeys: true,
      elementActivate: true,
      sharedControlledLocals: true,
      anatomy: true,
      slotRoot: true,
      capabilities: WEB_COMPONENTS_ADMITTED_CAPABILITIES,
    })
  );
}

/** Every identifier the generated shell leaves unbound. Module names may not shadow one. */
export const WEB_COMPONENT_GLOBALS = [
  'HTMLElement',
  'CustomEvent',
  'Object',
  'Partial',
  'CSSStyleDeclaration',
  'Parameters',
  'ReturnType',
  'Element',
  'SVGElement',
  'queueMicrotask',
  'String',
  'undefined',
  'globalThis',
];

/** The public name of a handle member, whichever property name form it was given. */
const memberName = ({ name }: ts.ObjectLiteralElementLike) =>
  ((ts.isComputedPropertyName(name!) ? name.expression : name) as ts.StringLiteral).text;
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
          propertyName(name),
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
  hasOwner,
  trustedHostTypes,
}: LocalHostContext): LocalHost {
  const refuse = (subject: string): never => {
    throw new TypeError(`The local Web Components host does not admit ${subject}.`);
  };
  for (const name of WEB_COMPONENT_GLOBALS) if (!names.has(name)) names.take(name);
  const root = names.take('_root'),
    render = names.take('$render'),
    invalidate = names.take('$invalidate'),
    stale = names.take('$stale'),
    owner = names.take('$owner'),
    self = names.take('$host');
  const mounted = priv('#root'),
    epoch = priv('#epoch'),
    opened = priv('#view'),
    document = member(f.createThis(), 'ownerDocument');
  const detached = f.createStrictInequality(mounted, id(root));
  const attached = f.createStrictEquality(mounted, id(root));
  // Children are lowered before their parent, so names wait for the known root.
  const slotNodes = new Set<ts.Expression>();
  const slotAttributes = new Map<ts.Expression, Attributes>();
  const elements = new Map<
    ts.Expression,
    { tag: string; svg: boolean; attributes: Attributes; children: readonly ts.Expression[] }
  >();
  const childNodes = new Map<
    ts.Expression,
    { create: ts.Expression; type: ts.TypeNode; props: readonly [string, ts.Expression][] }
  >();
  const dynamicChildNodes = new Map<
    ts.Expression,
    { component: ts.Identifier; key: ts.Expression; props: readonly [string, ts.Expression][] }
  >();
  const windowTracks = new Map<ts.Expression, { window: ts.Expression; renderer: ts.Expression }>();
  let invalidates = false,
    capturesHost = false,
    inputObserver:
      | {
          readonly name: string;
          readonly captureName?: string;
          readonly resetName?: string;
        }
      | undefined;
  // Inputs are element properties. A write schedules a render of the mounted view.
  const inputs: { name: string; type: ts.TypeNode; field: string; setField?: string }[] = [],
    fallbackSetFields = new Map<string, string>(),
    signals: NativeSignal[] = [],
    keyDeclarations: ts.Statement[] = [],
    readers: {
      key: ts.Expression;
      type: ts.TypeNode;
      missing: ts.Expression;
      optional: boolean;
      providers: number[];
    }[] = [],
    providers: {
      index: number;
      key: ts.Expression;
      type: ts.TypeNode;
      read: ts.Expression | undefined;
    }[] = [],
    anatomyBindings: {
      channel: ts.Expression;
      participant: ts.Expression;
      offField: string;
    }[] = [],
    anatomyProviders: {
      index: number;
      channel: ts.Expression;
      type: ts.TypeNode;
      domain: ts.Expression;
    }[] = [],
    inputProviders = new Map<string, number[]>(),
    // Controlled inputs: the view member that publishes each write into local state.
    publishers = new Map<string, [string, ts.Expression]>(),
    renderSetup: ts.Statement[] = [],
    geometryBeforePaint: ts.Statement[] = [],
    geometryAfterLayout: ts.Statement[] = [],
    liveViewPublishes: ts.Statement[] = [],
    retireExtras: ts.Statement[] = [],
    windowResets: ts.Statement[] = [],
    // Live reads used by sync effects and patched views are bound in the open scope.
    hoistedRenderInputs: { name: string; init: ts.Expression }[] = [],
    syncs: ts.Identifier[] = [],
    scheduler = priv('#invalidate'),
    synchronizer = priv('#sync');
  let syncOnRender = false;
  const values = (name: string) => id(imports.add('@proto.ui/compiler/support/values', name));
  const elements_ = (name: string) => id(imports.add('@proto.ui/compiler/support/elements', name));
  // Storage is written inside function declarations, where only the captured host is the element.
  const publish = (index: number, host: ts.Expression = f.createThis()) =>
    stmt(
      call(
        member(
          f.createPropertyAccessExpression(host, f.createPrivateIdentifier(`#provider${index}`)),
          'publish'
        ),
        []
      )
    );
  const input = ({ name, type, optional, fallback, defaultValue, domain }: NativeInput) => {
    // A name that is no identifier keys its private field by position.
    const suffix = /^[A-Za-z_$][\w$]*$/.test(name) ? name : `${inputs.length}`;
    const field = `#in_${suffix}`;
    const setField = fallback ? `#has_${suffix}` : undefined;
    if (setField) fallbackSetFields.set(name, setField);
    inputs.push({ name, type, field, setField });
    const raw = priv(field);
    // A trusted scalar skips the checked read and its absence test, which a framework
    // prop would have applied. The property applies it instead.
    if (fallback || !trustedHostTypes || !['bool', 'number', 'text-literal'].includes(domain!))
      return raw;
    const absent =
      defaultValue ??
      (optional
        ? undefined
        : call(values('missingInput'), [f.createStringLiteral(`${localName}.${name}`)]));
    return absent
      ? f.createConditionalExpression(
          f.createStrictEquality(raw, id('undefined')),
          undefined,
          absent,
          undefined,
          priv(field)
        )
      : raw;
  };
  const captured = () => {
    capturesHost = true;
    return id(self);
  };
  const notify = () => {
    invalidates = true;
    return stmt(call(id(invalidate)));
  };
  return {
    inputAbsence: 'defined-value',
    dynamicGeometryRevision: true,
    hasFallbackInput: (name) => priv(fallbackSetFields.get(name)!),
    input,
    // A public owner dispatches a CustomEvent from the element; without one nothing can.
    signal(spec, _component) {
      signals.push(spec);
      if (!hasOwner) return undefined;
      capturesHost = true;
      const window = f.createPropertyAccessChain(
        member(member(id(self), 'ownerDocument'), 'defaultView'),
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        'CustomEvent'
      );
      const event = f.createParenthesizedExpression(
        f.createBinaryExpression(window, ts.SyntaxKind.QuestionQuestionToken, id('CustomEvent'))
      );
      return (args) =>
        call(member(id(self), 'dispatchEvent'), [
          f.createNewExpression(event, undefined, [
            f.createStringLiteral(spec.name),
            f.createObjectLiteralExpression([
              f.createPropertyAssignment('detail', spec.unit ? f.createNull() : args[0]!),
              f.createPropertyAssignment('bubbles', f.createTrue()),
              f.createPropertyAssignment('cancelable', f.createTrue()),
            ]),
          ]),
        ]);
    },
    render(setup, view) {
      for (const statement of setup)
        if (ts.isVariableStatement(statement) && syncs.length) {
          const declarations = statement.declarationList.declarations;
          const declaration = declarations[0];
          if (
            declarations.length === 1 &&
            declaration &&
            ts.isIdentifier(declaration.name) &&
            declaration.name.text.startsWith('$renderInputs') &&
            declaration.initializer
          ) {
            hoistedRenderInputs.push({
              name: declaration.name.text,
              init: declaration.initializer,
            });
            renderSetup.push(assign(declaration.name, declaration.initializer));
            continue;
          }
          renderSetup.push(statement);
        } else renderSetup.push(statement);
      return view;
    },
    declarations: () => [
      ...keyDeclarations,
      ...(signals.length
        ? eventDeclarations(
            localName,
            names.take(`${localName}Events`),
            names.take(`${localName}Key`),
            signals
          )
        : []),
    ],
    // Context follows the context-request protocol of the existing emitter: a key is an
    // element context, a reader subscribes on every connection, and a provider answers
    // from the element itself and notifies its subscribers when what it reads changes.
    contextKey(key, type) {
      const local = names.take(key.exportName ?? key.binding.name);
      keyDeclarations.push(
        variable(
          local,
          f.createCallExpression(
            elements_('createElementContext'),
            [type],
            [f.createStringLiteral(key.debugName)]
          )
        )
      );
      if (key.exportName)
        keyDeclarations.push(
          f.createExportDeclaration(
            undefined,
            false,
            f.createNamedExports([
              f.createExportSpecifier(
                false,
                local === key.exportName ? undefined : id(local),
                id(key.exportName)
              ),
            ])
          )
        );
      const handle = id(local);
      contextKeyTypes.set(handle, type);
      return handle;
    },
    contextRead(key, type, debugName, origin, optional) {
      const index = readers.length,
        isOptional = Boolean(optional),
        missing = isOptional
          ? id(imports.add('@proto.ui/compiler/support/context', 'absentContext'))
          : call(id(imports.add('@proto.ui/compiler/support/context', 'missingProvider')), [
              f.createStringLiteral(debugName),
              f.createStringLiteral(origin),
            ]),
        readerType = isOptional
          ? f.createTypeReferenceNode(
              id(
                imports.add(
                  '@proto.ui/compiler/support/context',
                  'ContextOption',
                  'ContextOption',
                  true
                )
              ),
              [type]
            )
          : type;
      readers.push({ key, type: readerType, missing, optional: isOptional, providers: [] });
      // A stable source: logical reads and renders reach the current provider.
      return {
        initialize: arrow([f.createReturnStatement(call(priv(`#context${index}`)))]),
        value: (source) => call(source),
      };
    },
    contextProvide(key, _rendered, read, { index, inputs: reads, contexts }) {
      const indirect = hasOwner || contexts.length > 0;
      providers.push({
        index,
        key,
        type: contextKeyTypes.get(key) ?? refuse('a foreign Context key'),
        // Without a public owner or Context reads, a provided value reads inputs
        // only and can answer before the connection.
        read: indirect ? undefined : read,
      });
      for (const name of reads)
        (inputProviders.get(name) ?? inputProviders.set(name, []).get(name)!).push(index);
      for (const at of contexts) readers[at]!.providers.push(index);
      return {
        setup: indirect ? [assign(priv(`#provide${index}`), read)] : [],
        wrap: (view) => view,
      };
    },
    appearance(type, origin) {
      const raw = input({
        name: 'appearance',
        optional: true,
        type: f.createFunctionTypeNode(
          undefined,
          [param('projection', type)],
          typeRef('Partial', [typeRef('CSSStyleDeclaration')])
        ),
      });
      return trustedHostTypes
        ? raw
        : call(values('readCallback'), [raw, f.createStringLiteral(origin)]);
    },
    slot(attributes?: Attributes) {
      const handle = f.createIdentifier('slot');
      slotNodes.add(handle);
      if (attributes?.length) slotAttributes.set(handle, attributes);
      return handle;
    },
    windowRenderItem() {
      return input({
        name: 'renderItem',
        optional: true,
        type: f.createFunctionTypeNode(
          undefined,
          [param('key', f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword))],
          typeRef('HTMLElement')
        ),
      });
    },
    windowTrack(window, renderer) {
      const handle = f.createIdentifier('windowTrack');
      windowTracks.set(handle, { window, renderer });
      return handle;
    },
    anatomy: {
      family(table, channel) {
        const domainType = f.createTypeReferenceNode(
          id(imports.add('@proto.ui/compiler/support/anatomy', 'PartDomain', 'PartDomain', true)),
          [typeRef(table)]
        );
        keyDeclarations.push(
          variable(
            channel,
            f.createCallExpression(
              elements_('createElementContext'),
              [domainType],
              [f.createStringLiteral(channel)]
            )
          )
        );
        const handle = id(channel);
        anatomyDomainTypes.set(handle, domainType);
        return handle;
      },
      bind(channel, participant, _hint) {
        const offField = `#anatomyOff${anatomyBindings.length}`;
        anatomyBindings.push({ channel, participant, offField });
        return [];
      },
      provide(channel, domain, view) {
        const index = anatomyProviders.length;
        anatomyProviders.push({
          index,
          channel,
          type: anatomyDomainTypes.get(channel) ?? refuse('a foreign anatomy channel'),
          domain: f.createNonNullExpression(domain),
        });
        return view;
      },
    },
    stable: (name, initializer) => variable(name, initializer),
    geometryEffects({ beforePaint, afterLayout }) {
      geometryBeforePaint.push(...beforePaint);
      geometryAfterLayout.push(...afterLayout);
      return [];
    },
    viewCommit: {
      refresh() {
        invalidates = true;
        return { setup: [], trigger: id(invalidate) };
      },
      commit(publish, layout, revision, livePublish) {
        if (revision) geometryBeforePaint.push(variable(revision.name, revision.render()));
        geometryBeforePaint.push(...publish);
        geometryAfterLayout.push(...layout);
        if (livePublish?.length) liveViewPublishes.push(...livePublish);
        return [];
      },
    },
    portal() {
      const ownerHost = captured();
      const bridge = id(imports.add('@proto.ui/compiler/support/overlay', 'bridgePortal'));
      return {
        setup: [],
        owner: () => ownerHost,
        beforeAttach: (rootEl, ownerEl, signal) => [stmt(call(bridge, [rootEl, ownerEl, signal]))],
        wrap: (view) => view,
      };
    },
    commitView({ commit, livePublish }) {
      const revision = names.take('$rev');
      const live = livePublish();
      geometryBeforePaint.push(variable(revision, live));
      geometryAfterLayout.push(commit(id(revision)));
      return { setup: [] };
    },
    sync(dependencies, effect, onRender) {
      if (!dependencies.length) return [stmt(call(effect))];
      if (onRender) syncOnRender = true;
      const read = id(names.take('$syncDeps')),
        apply = id(names.take('$syncEffect')),
        previous = id(names.take('$prevDeps')),
        next = id(names.take('$nextDeps')),
        run = id(names.take('$sync'));
      const comparisons: ts.Expression[] = dependencies.map((_, index) =>
        call(member(id('Object'), 'is'), [
          f.createElementAccessExpression(previous, index),
          f.createElementAccessExpression(next, index),
        ])
      );
      const same = comparisons.reduce((left, right) => f.createLogicalAnd(left, right));
      syncs.push(run);
      return [
        variable(
          read.text,
          f.createArrowFunction(
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            f.createArrayLiteralExpression([...dependencies])
          )
        ),
        variable(apply.text, effect),
        variable(previous.text, call(read), undefined, true),
        stmt(call(apply)),
        variable(
          run.text,
          arrow([
            variable(next.text, call(read)),
            leave(same),
            assign(previous, next),
            stmt(call(apply)),
          ])
        ),
      ];
    },
    publicOwner: {
      expression: id(owner),
      admit: (read, check, fallback) =>
        call(
          values(fallback ? 'fallbackInputs' : 'acceptedInputs'),
          check ? [read, check] : [read]
        ),
      publishInput(name, publish) {
        publishers.set(name, [`publish${publishers.size}`, publish]);
      },
      observe(reader, accept) {
        const last = id(names.take('$lastInputs')),
          before = id(names.take('$before')),
          after = id(names.take('$after')),
          run = names.take('$observeInputs'),
          hasContext = readers.length > 0,
          capture = hasContext ? names.take('$captureObserved') : undefined,
          reset = hasContext ? names.take('$resetObserved') : undefined;
        inputObserver = {
          name: run,
          captureName: capture,
          resetName: reset,
        };
        if (hasContext && capture && reset) {
          return [
            variable(
              last.text,
              undefined,
              optional(typeRef('ReturnType', [f.createTypeQueryNode(reader as ts.Identifier)])),
              true
            ),
            variable(
              capture,
              f.createArrowFunction(
                undefined,
                undefined,
                [],
                optional(f.createParenthesizedType(thunk())),
                undefined,
                block([
                  leave(f.createLogicalNot(call(member(id(owner), 'active')))),
                  f.createIfStatement(
                    f.createStrictEquality(last, id('undefined')),
                    block([assign(last, call(reader)), f.createReturnStatement()])
                  ),
                  variable(before.text, last),
                  variable(after.text, call(reader)),
                  assign(last, after),
                  f.createReturnStatement(arrow([stmt(call(accept, [after, before]))])),
                ])
              )
            ),
            variable(
              run,
              arrow([
                stmt(
                  f.createCallChain(
                    call(id(capture)),
                    f.createToken(ts.SyntaxKind.QuestionDotToken),
                    undefined,
                    []
                  )
                ),
              ])
            ),
            variable(reset, arrow([assign(last, id('undefined'))])),
          ];
        }
        return [
          variable(last.text, call(reader), undefined, true),
          variable(
            run,
            arrow([
              leave(f.createLogicalNot(call(member(id(owner), 'active')))),
              variable(before.text, last),
              variable(after.text, call(reader)),
              assign(last, after),
              stmt(call(accept, [after, before])),
            ])
          ),
        ];
      },
      initialize: (_inputs, reader) => [
        variable(
          owner,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/actions', 'LiveInputs')),
            undefined,
            [reader]
          )
        ),
      ],
    },
    publishProvider: (index) => publish(index, captured()),
    storage(name, type, writable, _hint, select) {
      if (select) refuse('input-selected storage');
      const place = id(name);
      return {
        live: place,
        rendered: place,
        initialize: (value) => [variable(name, value, type, writable)],
        // Public actions write storage directly; the mounted view follows in one render.
        write: (value) =>
          hasOwner
            ? [
                f.createIfStatement(
                  f.createLogicalNot(
                    call(member(id('Object'), 'is'), [place, f.createAssignment(place, value)])
                  ),
                  notify()
                ),
              ]
            : [assign(place, value)],
      };
    },
    inactive: detached,
    notify,
    element(tag, svg, attributes, children) {
      const handle = f.createIdentifier(tag);
      elements.set(handle, { tag, svg, attributes, children });
      return handle;
    },
    keyedChild(component, key, props = []) {
      const componentName = ts.isIdentifier(component)
        ? component
        : refuse('non-identifier keyed child');
      const handle = id(names.take('child'));
      if (typeof key === 'string') {
        childNodes.set(handle, {
          type: typeRef(componentName),
          create: call(id(imports.add('@proto.ui/compiler/support/elements', 'createChild')), [
            component,
            f.createStringLiteral(key),
          ]),
          props,
        });
      } else {
        dynamicChildNodes.set(handle, {
          component: componentName,
          key,
          props,
        });
      }
      return handle;
    },
    child(component, key, props = []) {
      const componentName = ts.isIdentifier(component)
        ? component
        : refuse('non-identifier keyed child');
      const handle = id(names.take('child'));
      dynamicChildNodes.set(handle, {
        component: componentName,
        key,
        props,
      });
      return handle;
    },
    module(body, view, rootSlot, handle, lifecycle) {
      if (rootSlot ? !slotNodes.has(view) : !elements.has(view)) refuse('this module shell');
      let scopedBody = body;
      if (hoistedRenderInputs.length) {
        const ownerStatement = body.findIndex(
          (statement) =>
            ts.isVariableStatement(statement) &&
            statement.declarationList.declarations.some(
              (declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === owner
            )
        );
        if (ownerStatement < 0) refuse('a live input declaration without its owner');
        const declarations = hoistedRenderInputs.map(({ name, init }) =>
          variable(name, init, undefined, true)
        );
        scopedBody = [
          ...body.slice(0, ownerStatement + 1),
          ...declarations,
          ...body.slice(ownerStatement + 1),
        ];
      }
      const build: ts.Statement[] = [],
        patch: ts.Statement[] = [],
        ownerChildren: ts.Statement[] = [];
      let slotMarkers: readonly [string, string] | undefined;
      const make = (tag: string, svg: boolean) =>
        svg
          ? call(member(document, 'createElementNS'), [
              f.createStringLiteral(SVG_NAMESPACE),
              f.createStringLiteral(tag),
            ])
          : call(member(document, 'createElement'), [f.createStringLiteral(tag)]);
      const setAttribute = (node: ts.Expression, key: string, value: ts.Expression) =>
        stmt(
          call(member(node, 'setAttribute'), [
            f.createStringLiteral(svgAttributeName(key)),
            ts.isStringLiteral(value)
              ? value
              : ts.isNumericLiteral(value)
                ? f.createStringLiteral(String(Number(value.text)))
                : call(id('String'), [value]),
          ])
        );
      // A geometry choice is rebuilt between two markers on every render, as before.
      const construct = (expression: ts.Expression): ts.Expression =>
        ts.transform(expression, [
          (context) => {
            const visit = (node: ts.Node): ts.Node => {
              const shape = elements.get(node as ts.Expression);
              if (!shape) return ts.visitEachChild(node, visit, context);
              if (!shape.svg) refuse('an HTML element inside a geometry choice');
              const local = names.take('g');
              const origin = getOrigin(node);
              return call(
                arrow([
                  withOrigin(variable(local, make(shape.tag, true)), origin?.source, origin?.name),
                  ...shape.attributes.map(([key, value]) =>
                    key === 'ref'
                      ? refuse('a reference inside SVG')
                      : setAttribute(id(local), key, value)
                  ),
                  ...(shape.children.length
                    ? [
                        stmt(
                          call(
                            member(id(local), 'append'),
                            shape.children.map((child) => {
                              if (!elements.has(child) && !ts.isSpreadElement(child))
                                refuse('text inside SVG');
                              return visit(child) as ts.Expression;
                            })
                          )
                        ),
                      ]
                    : []),
                  f.createReturnStatement(id(local)),
                ])
              );
            };
            return (node) => visit(node) as ts.Expression;
          },
        ]).transformed[0]!;
      const hasGeometry = geometryBeforePaint.length > 0 || geometryAfterLayout.length > 0;
      const create = (handle: ts.Expression, name: string) => {
        const { tag, svg, attributes, children } = elements.get(handle)!,
          node = id(name);
        const disabledNonButton =
          !svg && tag !== 'button' && attributes.some(([key]) => key === 'disabled');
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
        const origin = getOrigin(handle);
        build.push(
          withOrigin(variable(name, make(tag, svg), nodeType), origin?.source, origin?.name)
        );
        for (const [key, value] of attributes)
          if (key === 'ref') continue;
          else if (svg) patch.push(setAttribute(node, key, value));
          else if (key === 'type') build.push(assign(member(node, key), value));
          else if (key === 'onClick') {
            const composes = childNodes.size > 0 || dynamicChildNodes.size > 0;
            const listener = composes
              ? (() => {
                  const ev = names.take('$ev');
                  return f.createArrowFunction(
                    undefined,
                    undefined,
                    [param(ev)],
                    undefined,
                    undefined,
                    block([
                      leave(
                        f.createLogicalNot(call(elements_('ownsInput'), [f.createThis(), id(ev)]))
                      ),
                      stmt(call(value)),
                    ])
                  );
                })()
              : value;
            build.push(
              stmt(
                call(member(node, 'addEventListener'), [f.createStringLiteral('click'), listener])
              )
            );
          } else if (key === 'className' || key === 'disabled')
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
          else if (
            key === 'aria-rowcount' ||
            key === 'aria-colcount' ||
            key === 'aria-rowindex' ||
            key === 'aria-colindex' ||
            key === 'aria-rowspan' ||
            key === 'aria-colspan' ||
            key === 'aria-valuemin' ||
            key === 'aria-valuemax' ||
            key === 'aria-valuenow' ||
            key === 'aria-valuetext' ||
            key === 'aria-orientation' ||
            (key === 'role' && !ts.isStringLiteral(value))
          ) {
            const tmp = names.take('$aria');
            patch.push(
              variable(tmp, value),
              f.createIfStatement(
                f.createBinaryExpression(
                  id(tmp),
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  id('undefined')
                ),
                stmt(call(member(node, 'removeAttribute'), [f.createStringLiteral(key)])),
                stmt(
                  call(member(node, 'setAttribute'), [
                    f.createStringLiteral(key),
                    call(id('String'), [id(tmp)]),
                  ])
                )
              )
            );
          } else if (key === 'role' || key === 'data-pui-a11y-actions' || key.startsWith('aria-'))
            (key === 'role' || key === 'data-pui-a11y-actions' ? build : patch).push(
              stmt(call(member(node, 'setAttribute'), [f.createStringLiteral(key), value]))
            );
          // A whole replacement: properties the projection no longer sets are cleared.
          // When geometry hooks own inline style properties (e.g. scroll overflow), clear only
          // keys written by the previous appearance projection instead of wiping the style attribute.
          else if (key === 'style') {
            if (hasGeometry) {
              const keys = names.take('$styleKeys'),
                nextStyle = names.take('$style'),
                prop = names.take('$k');
              build.push(
                variable(
                  keys,
                  f.createArrayLiteralExpression([]),
                  f.createArrayTypeNode(f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)),
                  true
                )
              );
              patch.push(
                f.createIfStatement(
                  member(id(keys), 'length'),
                  stmt(
                    call(member(id('Object'), 'assign'), [
                      member(node, 'style'),
                      call(member(id('Object'), 'fromEntries'), [
                        call(member(id(keys), 'map'), [
                          f.createArrowFunction(
                            undefined,
                            undefined,
                            [param(prop)],
                            undefined,
                            undefined,
                            f.createArrayLiteralExpression([id(prop), f.createStringLiteral('')])
                          ),
                        ]),
                      ]),
                    ])
                  )
                ),
                variable(nextStyle, value),
                assign(
                  id(keys),
                  f.createConditionalExpression(
                    id(nextStyle),
                    undefined,
                    call(member(id('Object'), 'keys'), [id(nextStyle)]),
                    undefined,
                    f.createArrayLiteralExpression([])
                  )
                ),
                stmt(call(member(id('Object'), 'assign'), [member(node, 'style'), id(nextStyle)]))
              );
            } else
              patch.push(
                stmt(call(member(node, 'removeAttribute'), [f.createStringLiteral('style')])),
                stmt(call(member(id('Object'), 'assign'), [member(node, 'style'), value]))
              );
          } else if (key !== 'ref') refuse(`the ${key} attribute`);
        const visitChild = (
          child: ts.Expression,
          childIndex: number,
          siblings: readonly ts.Expression[]
        ) => {
          if (elements.has(child)) {
            const inner = names.take('node');
            create(child, inner);
            build.push(stmt(call(member(node, 'append'), [id(inner)])));
          } else if (windowTracks.has(child)) {
            const { window: winExpr, renderer } = windowTracks.get(child)!;
            const track = names.take('_track');
            const rows = names.take('$rows');
            build.push(
              variable(track, make('div', false)),
              stmt(call(member(node, 'append'), [id(track)])),
              variable(
                rows,
                f.createNewExpression(
                  id(imports.add('@proto.ui/compiler/support/viewport', 'ElementWindowRows')),
                  undefined,
                  []
                )
              )
            );
            patch.push(stmt(call(member(id(rows), 'render'), [id(track), winExpr, renderer])));
            retireExtras.push(stmt(call(member(id(rows), 'clear'))));
            windowResets.push(
              stmt(call(member(id(rows), 'clear'))),
              stmt(call(member(winExpr, 'retry')))
            );
          } else if (childNodes.has(child)) {
            const inner = names.take('child');
            const entry = childNodes.get(child)!;
            if (hasOwner || entry.props.length > 0) {
              const needsAnchor = siblings
                .slice(childIndex + 1)
                .some((sibling) => !childNodes.has(sibling));
              const anchor = needsAnchor ? names.take('childAnchor') : undefined;
              const insertChild = stmt(
                anchor
                  ? call(member(id(anchor), 'replaceWith'), [id(inner)])
                  : call(member(node, 'append'), [id(inner)])
              );
              build.push(
                variable(
                  inner,
                  undefined,
                  f.createUnionTypeNode([entry.type, typeRef('undefined')]),
                  true
                ),
                ...(anchor
                  ? [
                      variable(
                        anchor,
                        call(member(node, 'appendChild'), [
                          call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                        ])
                      ),
                    ]
                  : [])
              );
              if (entry.props.length > 0) {
                const mountChild = names.take('$mountChild'),
                  mountedChild = names.take('$child');
                const insertMountedChild = stmt(
                  anchor
                    ? call(member(id(anchor), 'replaceWith'), [id(mountedChild)])
                    : call(member(node, 'append'), [id(mountedChild)])
                );
                patch.push(
                  variable(mountChild, f.createStrictEquality(id(inner), id('undefined'))),
                  variable(
                    mountedChild,
                    f.createBinaryExpression(
                      id(inner),
                      ts.SyntaxKind.QuestionQuestionToken,
                      f.createParenthesizedExpression(f.createAssignment(id(inner), entry.create))
                    )
                  ),
                  ...entry.props.map(([propName, propExpr]) =>
                    assign(member(id(mountedChild), propName), propExpr)
                  ),
                  f.createIfStatement(id(mountChild), insertMountedChild)
                );
              } else {
                (inputs.length > 0 || readers.length > 0 ? patch : ownerChildren).push(
                  f.createIfStatement(
                    f.createStrictEquality(id(inner), id('undefined')),
                    block([assign(id(inner), entry.create), insertChild])
                  )
                );
              }
            } else {
              build.push(variable(inner, entry.create));
              build.push(stmt(call(member(node, 'append'), [id(inner)])));
            }
          } else if (slotNodes.has(child)) {
            if (slotMarkers) refuse('multiple slots');
            const start = names.take('slotStart'),
              end = names.take('slotEnd');
            build.push(
              variable(
                start,
                call(member(node, 'appendChild'), [
                  call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                ])
              ),
              variable(
                end,
                call(member(node, 'appendChild'), [
                  call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                ])
              )
            );
            slotMarkers = [start, end];
          } else if (ts.isSpreadElement(child)) {
            const unwrapped = ts.isParenthesizedExpression(child.expression)
              ? child.expression.expression
              : child.expression;
            if (
              ts.isConditionalExpression(unwrapped) &&
              ts.isArrayLiteralExpression(unwrapped.whenTrue) &&
              ts.isArrayLiteralExpression(unwrapped.whenFalse) &&
              unwrapped.whenFalse.elements.length === 0
            ) {
              const park = names.take('$park');
              build.push(variable(park, undefined, optional(global('DocumentFragment')), true));
              retireExtras.push(
                stmt(
                  f.createCallChain(
                    f.createPropertyAccessChain(
                      id(park),
                      f.createToken(ts.SyntaxKind.QuestionDotToken),
                      'replaceChildren'
                    ),
                    undefined,
                    undefined,
                    []
                  )
                ),
                assign(id(park), id('undefined'))
              );
              const gatedPatchStart = patch.length;
              const gatedChildren = unwrapped.whenTrue.elements;
              visitChildren(gatedChildren);
              const gatedPatches = patch.splice(gatedPatchStart);
              patch.push(
                f.createIfStatement(
                  unwrapped.condition,
                  block([
                    f.createIfStatement(
                      id(park),
                      block([
                        stmt(call(member(node, 'append'), [id(park)])),
                        assign(id(park), id('undefined')),
                      ])
                    ),
                    ...gatedPatches,
                  ]),
                  f.createIfStatement(
                    f.createLogicalNot(id(park)),
                    block([
                      assign(id(park), call(member(document, 'createDocumentFragment'))),
                      stmt(
                        call(member(id(park), 'append'), [
                          f.createSpreadElement(member(node, 'childNodes')),
                        ])
                      ),
                    ])
                  )
                )
              );
              return;
            }
            const [start, end, shapes, range] = ['start', 'end', '$s', '$r'].map((hint) =>
              names.take(hint)
            ) as [string, string, string, string];
            for (const marker of [start, end])
              build.push(
                variable(
                  marker,
                  call(member(node, 'appendChild'), [
                    call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                  ])
                )
              );
            patch.push(
              block([
                variable(shapes, construct(child.expression)),
                variable(range, call(member(document, 'createRange'))),
                stmt(call(member(id(range), 'setStartAfter'), [id(start)])),
                stmt(call(member(id(range), 'setEndBefore'), [id(end)])),
                stmt(call(member(id(range), 'deleteContents'))),
                stmt(call(member(id(end), 'before'), [f.createSpreadElement(id(shapes))])),
              ])
            );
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
        const visitChildren = (list: readonly ts.Expression[]) => {
          const groups = new Map<string, string>();
          const runs: [ts.Expression, string[]][] = [];
          for (let i = 0; i < list.length; ) {
            const child = list[i]!;
            if (dynamicChildNodes.has(child)) {
              const vars: string[] = [];
              while (i < list.length && dynamicChildNodes.has(list[i]!)) {
                const entry = dynamicChildNodes.get(list[i++]!)!;
                let group = groups.get(entry.component.text);
                if (!group) {
                  group = names.take('keyed');
                  groups.set(entry.component.text, group);
                  build.push(
                    variable(
                      group,
                      f.createNewExpression(elements_('KeyedChildren'), undefined, [
                        f.createArrowFunction(
                          undefined,
                          undefined,
                          [],
                          undefined,
                          undefined,
                          call(elements_('createChild'), [
                            entry.component,
                            f.createStringLiteral(entry.component.text),
                          ])
                        ),
                      ])
                    )
                  );
                }
                const childVar = names.take('child');
                patch.push(
                  variable(childVar, call(member(id(group), 'claim'), [entry.key])),
                  ...entry.props.map(([propName, propExpr]) =>
                    assign(member(id(childVar), propName), propExpr)
                  )
                );
                vars.push(childVar);
              }
              if (i < list.length) {
                const anchor = names.take('anchor');
                build.push(
                  variable(
                    anchor,
                    call(member(node, 'appendChild'), [
                      call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                    ])
                  )
                );
                runs.push([id(anchor), vars]);
              } else {
                runs.push([f.createNull(), vars]);
              }
              continue;
            }
            visitChild(child, i, list);
            i++;
          }
          for (const group of groups.values()) {
            patch.push(stmt(call(member(id(group), 'settle'))));
          }
          for (const [anchor, vars] of runs) {
            patch.push(
              stmt(
                call(elements_('placeChildren'), [
                  node,
                  anchor,
                  f.createArrayLiteralExpression(vars.map((v) => id(v))),
                ])
              )
            );
          }
        };
        visitChildren(children);
      };
      const schedules = inputs.length > 0 || readers.length > 0;
      const rootSlotTeardown: ts.Statement[] = [];
      let hasRootSlotClasses = false;
      if (!rootSlot) create(view, root);
      else {
        const hostNode = f.createThis();
        for (const [key, value] of slotAttributes.get(view) ?? []) {
          if (key === 'className') {
            hasRootSlotClasses = true;
            const hostClasses = priv('#hostClasses');
            patch.push(
              assign(
                hostClasses,
                call(elements_('syncHostClasses'), [hostNode, hostClasses, value])
              )
            );
            rootSlotTeardown.push(
              assign(
                hostClasses,
                call(elements_('syncHostClasses'), [
                  hostNode,
                  hostClasses,
                  f.createStringLiteral(''),
                ])
              )
            );
          } else if (
            key === 'aria-rowcount' ||
            key === 'aria-colcount' ||
            key === 'aria-rowindex' ||
            key === 'aria-colindex' ||
            key === 'aria-rowspan' ||
            key === 'aria-colspan' ||
            key === 'aria-valuemin' ||
            key === 'aria-valuemax' ||
            key === 'aria-valuenow' ||
            key === 'aria-valuetext' ||
            key === 'aria-orientation' ||
            (key === 'role' && !ts.isStringLiteral(value))
          ) {
            const tmp = names.take('$aria');
            patch.push(
              variable(tmp, value),
              f.createIfStatement(
                f.createBinaryExpression(
                  id(tmp),
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  id('undefined')
                ),
                stmt(call(member(hostNode, 'removeAttribute'), [f.createStringLiteral(key)])),
                stmt(
                  call(member(hostNode, 'setAttribute'), [
                    f.createStringLiteral(key),
                    call(id('String'), [id(tmp)]),
                  ])
                )
              )
            );
            rootSlotTeardown.push(
              stmt(call(member(hostNode, 'removeAttribute'), [f.createStringLiteral(key)]))
            );
          } else if (key === 'role' || key === 'data-pui-a11y-actions' || key.startsWith('aria-')) {
            (key === 'role' || key === 'data-pui-a11y-actions' ? build : patch).push(
              stmt(call(member(hostNode, 'setAttribute'), [f.createStringLiteral(key), value]))
            );
            rootSlotTeardown.push(
              stmt(call(member(hostNode, 'removeAttribute'), [f.createStringLiteral(key)]))
            );
          } else refuse(`the ${key} attribute on slot root`);
        }
      }
      const rootType = typeRef(elements.get(view)?.svg ? 'SVGElement' : 'HTMLElement');
      patch.unshift(...renderSetup, ...geometryBeforePaint);
      if (hoistedRenderInputs.length || syncOnRender)
        patch.splice(
          renderSetup.length,
          0,
          stmt(
            f.createCallChain(
              synchronizer,
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              undefined,
              []
            )
          )
        );
      patch.push(...geometryAfterLayout);
      if (schedules) invalidates = true;
      const draws = invalidates || patch.length > 0;
      const reconnectRender = !hasOwner && draws && readers.length > 0;
      const viewDetached = rootSlot ? f.createStrictInequality(mounted, f.createThis()) : detached;
      const viewAttached = rootSlot ? f.createStrictEquality(mounted, f.createThis()) : attached;
      if (invalidates)
        build.push(
          variable(stale, f.createFalse(), undefined, true),
          variable(
            invalidate,
            arrow([
              leave(either(id(stale), viewDetached)),
              assign(id(stale), f.createTrue()),
              microtask([
                assign(id(stale), f.createFalse()),
                f.createIfStatement(viewAttached, stmt(call(id(render)))),
              ]),
            ])
          ),
          ...(schedules ? [assign(scheduler, id(invalidate))] : [])
        );
      if (draws) build.push(variable(render, arrow(patch)));
      if (reconnectRender)
        build.push(
          assign(
            priv('#rerender'),
            invalidates
              ? arrow([f.createIfStatement(f.createLogicalNot(id(stale)), stmt(call(id(render))))])
              : id(render)
          )
        );
      const pending = names.take('$epoch');
      const projected = new Set(
        handle?.properties.flatMap((item) =>
          ts.isGetAccessorDeclaration(item) ? [memberName(item)] : []
        )
      );
      const { bind, created = [], retire = [] } = lifecycle ?? {};
      const ownerRerender = hasOwner && childNodes.size > 0 && schedules;
      const bindType = () =>
        f.createFunctionTypeNode(
          undefined,
          [
            param(
              'root',
              f.createUnionTypeNode([typeRef('Element'), f.createLiteralTypeNode(f.createNull())])
            ),
          ],
          voidType()
        );
      const assignSync = syncs.length
        ? [
            assign(
              synchronizer,
              hoistedRenderInputs.length || syncs.length !== 1
                ? arrow([
                    ...hoistedRenderInputs.map(({ name, init }) => assign(id(name), init)),
                    ...syncs.map((fn) => stmt(call(fn))),
                  ])
                : syncs[0]!
            ),
          ]
        : [];
      const clearSync = syncs.length ? [assign(synchronizer, id('undefined'))] : [];
      const viewProperty = (name: string, value: ts.Expression) =>
        f.createPropertyAssignment(name, value);
      const field = (name: string, type: ts.TypeNode, initializer?: ts.Expression) =>
        f.createPropertyDeclaration(
          undefined,
          f.createPrivateIdentifier(name),
          undefined,
          initializer ? undefined : type,
          initializer
        );
      // A public owner outlives a move and serves its handle before the first connection.
      // Retirement releases it; the next connection opens a new view and state.
      const shell: ts.ClassElement[] = [];
      if (hasRootSlotClasses) {
        shell.push(
          f.createPropertyDeclaration(
            undefined,
            f.createPrivateIdentifier('#hostClasses'),
            undefined,
            f.createTypeOperatorNode(
              ts.SyntaxKind.ReadonlyKeyword,
              f.createArrayTypeNode(f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword))
            ),
            f.createArrayLiteralExpression([])
          )
        );
      }
      // Readers subscribe per connection under the element's epoch, which a nested
      // connection or disconnection during delivery advances.
      const version = names.take('$epoch');
      const superseded = () => f.createStrictInequality(id(version), epoch);
      const unsubscribe = (clear: boolean) =>
        readers.flatMap((_, index) => [
          stmt(
            f.createCallChain(
              priv(`#off${index}`),
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              undefined,
              []
            )
          ),
          ...(clear ? [assign(priv(`#off${index}`), id('undefined'))] : []),
        ]);
      const unsubscribeAnatomy = (clear: boolean) =>
        anatomyBindings.flatMap(({ offField }) => [
          stmt(
            f.createCallChain(
              priv(offField),
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              undefined,
              []
            )
          ),
          ...(clear ? [assign(priv(offField), id('undefined'))] : []),
        ]);
      const subscribe: ts.Statement[] = readers.length
        ? [variable(version, f.createPrefixIncrement(epoch))]
        : [];
      readers.forEach(({ key, missing, optional: isOptional, providers: dependents }, index) => {
        const off = priv(`#off${index}`),
          previous = names.take('$previous'),
          release = names.take('$off'),
          obs = inputObserver?.captureName ? names.take('$obs') : undefined,
          wrapRead = (nextRead: ts.Expression) =>
            isOptional
              ? call(id(imports.add('@proto.ui/compiler/support/context', 'someContext')), [
                  nextRead,
                ])
              : nextRead,
          notifyUpdate = (nextValue: ts.Expression, obsVar?: string): ts.Statement[] => [
            leave(superseded()),
            assign(priv(`#context${index}`), nextValue),
            ...(obsVar
              ? [
                  variable(
                    obsVar,
                    f.createCallChain(
                      f.createPropertyAccessChain(
                        opened,
                        f.createToken(ts.SyntaxKind.QuestionDotToken),
                        'captureObserved'
                      ),
                      undefined,
                      undefined,
                      []
                    )
                  ),
                  leave(superseded()),
                ]
              : []),
            ...(liveViewPublishes.length
              ? [
                  stmt(
                    f.createCallChain(
                      f.createPropertyAccessChain(
                        opened,
                        f.createToken(ts.SyntaxKind.QuestionDotToken),
                        'publishView'
                      ),
                      undefined,
                      undefined,
                      []
                    )
                  ),
                  leave(superseded()),
                ]
              : []),
            ...(schedules
              ? [
                  stmt(
                    f.createCallChain(
                      scheduler,
                      f.createToken(ts.SyntaxKind.QuestionDotToken),
                      undefined,
                      []
                    )
                  ),
                ]
              : []),
            ...dependents.flatMap((at) => [publish(at), leave(superseded())]),
            ...(obsVar
              ? [
                  stmt(
                    f.createCallChain(
                      id(obsVar),
                      f.createToken(ts.SyntaxKind.QuestionDotToken),
                      undefined,
                      []
                    )
                  ),
                  leave(superseded()),
                ]
              : []),
          ];
        subscribe.push(
          block([
            variable(previous, off),
            assign(off, id('undefined')),
            stmt(
              f.createCallChain(
                id(previous),
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                undefined,
                []
              )
            ),
          ]),
          leave(superseded()),
          variable(
            release,
            call(elements_('requestContext'), [
              f.createThis(),
              key,
              f.createArrowFunction(
                undefined,
                undefined,
                [param('read')],
                undefined,
                undefined,
                block(notifyUpdate(wrapRead(id('read')), obs))
              ),
            ])
          ),
          f.createIfStatement(
            superseded(),
            block([
              stmt(
                f.createCallChain(
                  id(release),
                  f.createToken(ts.SyntaxKind.QuestionDotToken),
                  undefined,
                  []
                )
              ),
              f.createReturnStatement(),
            ])
          ),
          assign(off, id(release)),
          f.createIfStatement(
            f.createStrictEquality(id(release), id('undefined')),
            isOptional
              ? block(notifyUpdate(missing, obs ? names.take('$obs') : undefined))
              : inputObserver?.resetName
                ? block([
                    assign(priv(`#context${index}`), missing),
                    stmt(
                      f.createCallChain(
                        f.createPropertyAccessChain(
                          opened,
                          f.createToken(ts.SyntaxKind.QuestionDotToken),
                          'resetObserved'
                        ),
                        undefined,
                        undefined,
                        []
                      )
                    ),
                  ])
                : assign(priv(`#context${index}`), missing)
          )
        );
      });
      let connect: ts.Statement[], retired: ts.Statement[];
      const detach: ts.Statement[] = [],
        types: ts.Statement[] = [];
      const bindSlot = ([start, end]: readonly [string, string]) =>
        call(id(imports.add('@proto.ui/compiler/support/elements', 'bindContentSlot')), [
          f.createThis(),
          id(root),
          id(start),
          id(end),
        ]);
      const clearSlot = (place: ts.Expression): readonly ts.Statement[] => [
        stmt(
          f.createCallChain(place, f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, [])
        ),
        assign(place, id('undefined')),
      ];
      if (hasOwner) {
        // Like the existing emitter, a move detaches view listeners and view tasks at once
        // unless detaching runs authored cleanup, which waits for retirement.
        // Authored creation runs once per view, after a render that leaves the element
        // connected. A connection that a render undid retries on the next connection.
        const release = [
            stmt(call(member(id(owner), 'release'))),
            ...anatomyBindings.map(({ participant }) =>
              stmt(call(member(participant, 'bind'), [id('undefined')]))
            ),
            ...retireExtras,
            ...rootSlotTeardown,
            ...retire,
          ],
          done = names.take('$created'),
          draw = names.take('$draw'),
          unslot = slotMarkers ? names.take('$unslot') : undefined,
          mount =
            created.length || ownerChildren.length
              ? [
                  leave(id(done)),
                  ...ownerChildren,
                  ...(draws ? [f.createIfStatement(id(draw), stmt(call(id(render))))] : []),
                  leave(f.createLogicalNot(member(f.createThis(), 'isConnected'))),
                  assign(id(done), f.createTrue()),
                  ...created,
                ]
              : [];
        const members: (readonly [string, ts.TypeNode, ts.Expression])[] = [
          ['root', rootType, rootSlot ? f.createThis() : id(root)],
          [
            'owner',
            typeRef(
              id(
                imports.add('@proto.ui/compiler/support/actions', 'LiveInputs', 'LiveInputs', true)
              ).text,
              [f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)]
            ),
            id(owner),
          ],
          ...(draws ? ([['render', thunk(), id(render)]] as const) : []),
          ...(ownerRerender
            ? ([
                [
                  'rerender',
                  thunk(),
                  invalidates
                    ? arrow([
                        f.createIfStatement(f.createLogicalNot(id(stale)), stmt(call(id(render)))),
                      ])
                    : id(render),
                ],
              ] as const)
            : []),
          ...(mount.length
            ? ([
                [
                  'mount',
                  f.createFunctionTypeNode(
                    undefined,
                    [param(draw, f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword))],
                    voidType()
                  ),
                  f.createArrowFunction(
                    undefined,
                    undefined,
                    [param(draw)],
                    undefined,
                    undefined,
                    block(mount)
                  ),
                ],
              ] as const)
            : []),
          ...(bind
            ? ([
                [
                  'bind',
                  f.createFunctionTypeNode(
                    undefined,
                    [
                      param(
                        'root',
                        f.createUnionTypeNode([
                          typeRef('Element'),
                          f.createLiteralTypeNode(f.createNull()),
                        ])
                      ),
                    ],
                    voidType()
                  ),
                  id(bind.name),
                ],
              ] as const)
            : []),
          ...(slotMarkers && unslot
            ? ([
                [
                  'slot',
                  thunk(),
                  arrow([
                    stmt(
                      f.createBinaryExpression(
                        id(unslot),
                        ts.SyntaxKind.QuestionQuestionEqualsToken,
                        bindSlot(slotMarkers)
                      )
                    ),
                  ]),
                ],
                ['unslot', thunk(), arrow(clearSlot(id(unslot)))],
              ] as const)
            : []),
          ...(anatomyBindings.length
            ? ([
                [
                  'rebindAnatomy',
                  thunk(),
                  arrow(
                    anatomyBindings.flatMap(({ channel, participant, offField }) => {
                      const previous = names.take('$previous');
                      return [
                        block([
                          variable(previous, priv(offField)),
                          assign(priv(offField), id('undefined')),
                          stmt(
                            f.createCallChain(
                              id(previous),
                              f.createToken(ts.SyntaxKind.QuestionDotToken),
                              undefined,
                              []
                            )
                          ),
                        ]),
                        assign(
                          priv(offField),
                          call(elements_('requestContext'), [
                            f.createThis(),
                            channel,
                            f.createArrowFunction(
                              undefined,
                              undefined,
                              [param('read')],
                              undefined,
                              undefined,
                              block([stmt(call(member(participant, 'bind'), [call(id('read'))]))])
                            ),
                          ])
                        ),
                        f.createIfStatement(
                          f.createStrictEquality(priv(offField), id('undefined')),
                          stmt(call(member(participant, 'bind'), [id('undefined')]))
                        ),
                      ];
                    })
                  ),
                ],
              ] as const)
            : []),
          ['retire', thunk(), arrow(release)],
          ...(liveViewPublishes.length
            ? ([
                [
                  'publishView',
                  thunk(),
                  arrow([leave(f.createLogicalNot(mounted)), ...liveViewPublishes]),
                ],
              ] as const)
            : []),
          ...(windowResets.length
            ? ([['resetWindow', thunk(), arrow(windowResets)]] as const)
            : []),
          ...(inputObserver ? ([['observe', thunk(), id(inputObserver.name)]] as const) : []),
          ...(inputObserver?.captureName
            ? ([
                [
                  'captureObserved',
                  f.createFunctionTypeNode(
                    undefined,
                    [],
                    optional(f.createParenthesizedType(thunk()))
                  ),
                  id(inputObserver.captureName),
                ],
              ] as const)
            : []),
          ...(inputObserver?.resetName
            ? ([['resetObserved', thunk(), id(inputObserver.resetName)]] as const)
            : []),
          ...[...publishers.values()].map(([key, publish]) => [key, thunk(), publish] as const),
        ];
        const viewName = names.take(`${localName}View`),
          viewType = typeRef(viewName);
        types.push(
          f.createTypeAliasDeclaration(
            undefined,
            viewName,
            undefined,
            f.createTypeLiteralNode([
              ...members.map(([name, type]) =>
                f.createPropertySignature(readonly, name, undefined, type)
              ),
              ...(handle
                ? [
                    f.createPropertySignature(
                      readonly,
                      'handle',
                      undefined,
                      typeRef(handle.typeName)
                    ),
                  ]
                : []),
            ])
          )
        );
        const current = names.take('view');
        const instance = f.createBinaryExpression(
          opened,
          ts.SyntaxKind.QuestionQuestionToken,
          call(priv('#open'))
        );
        const handled = (name: string) =>
          member(member(f.createParenthesizedExpression(instance), 'handle'), name);
        shell.push(
          field('#view', optional(viewType)),
          f.createMethodDeclaration(
            undefined,
            undefined,
            f.createPrivateIdentifier('#open'),
            undefined,
            undefined,
            [],
            viewType,
            block([
              ...(capturesHost ? [variable(self, f.createThis())] : []),
              ...scopedBody,
              ...anatomyProviders.map(({ index, domain }) =>
                assign(priv(`#anatomyProvide${index}`), arrow([f.createReturnStatement(domain)]))
              ),
              ...assignSync,
              ...(bind ? [variable(bind.name, bind.initializer)] : []),
              ...(mount.length ? [variable(done, f.createFalse(), undefined, true)] : []),
              ...(unslot
                ? [variable(unslot, undefined, optional(f.createParenthesizedType(thunk())), true)]
                : []),
              ...build,
              f.createReturnStatement(
                f.createAssignment(
                  opened,
                  f.createObjectLiteralExpression(
                    [
                      ...members.map(([name, , value]) => viewProperty(name, value)),
                      ...(handle
                        ? [
                            viewProperty(
                              'handle',
                              call(member(id('Object'), 'freeze'), [
                                f.createObjectLiteralExpression(handle.properties, true),
                              ])
                            ),
                          ]
                        : []),
                    ],
                    true
                  )
                )
              ),
            ])
          ),
          ...(handle?.properties ?? []).map((item) => {
            const name = memberName(item);
            if (ts.isGetAccessorDeclaration(item))
              return f.createGetAccessorDeclaration(
                undefined,
                propertyName(name),
                [],
                // Beside an input's setter the read type is the projection's, not the input's.
                inputs.some((input) => input.name === name)
                  ? f.createIndexedAccessTypeNode(
                      typeRef(handle!.typeName),
                      f.createLiteralTypeNode(f.createStringLiteral(name))
                    )
                  : undefined,
                block([f.createReturnStatement(handled(name))])
              );
            const args = f.createParameterDeclaration(
              undefined,
              f.createToken(ts.SyntaxKind.DotDotDotToken),
              'args',
              undefined,
              typeRef('Parameters', [
                f.createIndexedAccessTypeNode(
                  typeRef(handle!.typeName),
                  f.createLiteralTypeNode(f.createStringLiteral(name))
                ),
              ])
            );
            return f.createMethodDeclaration(
              undefined,
              undefined,
              propertyName(name),
              undefined,
              undefined,
              [args],
              undefined,
              block([
                f.createReturnStatement(call(handled(name), [f.createSpreadElement(id('args'))])),
              ])
            );
          })
        );
        const rebind = (target: ts.Expression) => stmt(call(member(id(current), 'bind'), [target]));
        const renderMethod = ownerRerender ? 'rerender' : 'render';
        connect = [
          variable(current, opened, undefined, true),
          ...(bind || mount.length || anatomyBindings.length
            ? [
                f.createIfStatement(
                  mounted,
                  block([
                    ...(anatomyBindings.length
                      ? [
                          stmt(
                            call(
                              member(f.createNonNullExpression(id(current)), 'rebindAnatomy'),
                              []
                            )
                          ),
                        ]
                      : []),
                    ...(bind
                      ? [
                          stmt(
                            call(member(f.createNonNullExpression(id(current)), 'bind'), [mounted])
                          ),
                        ]
                      : []),
                    ...(hasGeometry && draws
                      ? [
                          stmt(
                            call(member(f.createNonNullExpression(id(current)), renderMethod), [])
                          ),
                        ]
                      : []),
                    ...(mount.length
                      ? [
                          stmt(
                            call(member(f.createNonNullExpression(id(current)), 'mount'), [
                              f.createTrue(),
                            ])
                          ),
                        ]
                      : []),
                    f.createReturnStatement(),
                  ])
                ),
              ]
            : []),
          f.createIfStatement(
            f.createLogicalNot(
              f.createCallChain(
                f.createPropertyAccessChain(
                  f.createPropertyAccessChain(
                    id(current),
                    f.createToken(ts.SyntaxKind.QuestionDotToken),
                    'owner'
                  ),
                  undefined,
                  'active'
                ),
                undefined,
                undefined,
                []
              )
            ),
            assign(id(current), call(priv('#open')))
          ),
          ...(anatomyBindings.length ? [stmt(call(member(id(current), 'rebindAnatomy')))] : []),
          ...(inputObserver?.resetName ? [stmt(call(member(id(current), 'observe')))] : []),
          assign(mounted, rootSlot ? f.createThis() : member(id(current), 'root')),
          ...(rootSlot
            ? []
            : [stmt(call(member(f.createThis(), 'append'), [member(id(current), 'root')]))]),
          ...(slotMarkers ? [stmt(call(member(id(current), 'slot')))] : []),
          ...(hasGeometry
            ? [
                ...(bind ? [rebind(member(id(current), 'root'))] : []),
                ...(draws ? [stmt(call(member(id(current), renderMethod)))] : []),
              ]
            : [
                ...(draws ? [stmt(call(member(id(current), renderMethod)))] : []),
                ...(bind ? [rebind(member(id(current), 'root'))] : []),
              ]),
          ...(mount.length ? [stmt(call(member(id(current), 'mount'), [f.createFalse()]))] : []),
        ];
        const deferDetach = Boolean(bind?.cleanup || bind?.deferDetach);
        if (bind && !deferDetach)
          detach.push(
            stmt(
              f.createCallChain(
                f.createPropertyAccessChain(
                  opened,
                  f.createToken(ts.SyntaxKind.QuestionDotToken),
                  'bind'
                ),
                undefined,
                undefined,
                [f.createNull()]
              )
            )
          );
        // The retired view keeps serving its released handle until a new connection.
        // Failing authored cleanup must still remove the view and release its owner.
        const finish = [
          ...unsubscribe(true),
          ...unsubscribeAnatomy(true),
          ...(slotMarkers ? [stmt(call(member(id(current), 'unslot')))] : []),
          ...clearSync,
          assign(mounted, id('undefined')),
          ...(rootSlot ? [] : [stmt(call(member(id(root), 'remove')))]),
          stmt(call(member(id(current), 'retire'))),
        ];
        retired = [
          variable(current, f.createNonNullExpression(opened)),
          ...(deferDetach
            ? [
                f.createTryStatement(
                  block([rebind(f.createNull())]),
                  undefined,
                  block([
                    f.createIfStatement(
                      f.createLogicalNot(member(f.createThis(), 'isConnected')),
                      block(finish)
                    ),
                  ])
                ),
              ]
            : finish),
        ];
      } else {
        if (
          handle ||
          created.length ||
          retire.length ||
          bind?.cleanup ||
          anatomyBindings.length ||
          anatomyProviders.length
        )
          refuse('a lifecycle without a public owner');
        const unslot = slotMarkers ? priv('#unslot') : undefined;
        if (unslot) shell.push(field('#unslot', optional(f.createParenthesizedType(thunk()))));
        const binder = priv('#bind');
        if (bind) {
          shell.push(field('#bind', optional(f.createParenthesizedType(bindType()))));
          detach.push(
            stmt(
              f.createCallChain(binder, f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, [
                f.createNull(),
              ])
            )
          );
        }
        connect = [
          ...(bind
            ? [
                f.createIfStatement(
                  mounted,
                  block([
                    stmt(
                      f.createCallChain(
                        binder,
                        f.createToken(ts.SyntaxKind.QuestionDotToken),
                        undefined,
                        [mounted]
                      )
                    ),
                    f.createReturnStatement(),
                  ])
                ),
              ]
            : reconnectRender
              ? [
                  f.createIfStatement(
                    mounted,
                    block([
                      stmt(
                        f.createCallChain(
                          priv('#rerender'),
                          f.createToken(ts.SyntaxKind.QuestionDotToken),
                          undefined,
                          []
                        )
                      ),
                      f.createReturnStatement(),
                    ])
                  ),
                ]
              : []),
          ...scopedBody,
          ...assignSync,
          ...(bind ? [variable(bind.name, bind.initializer), assign(binder, id(bind.name))] : []),
          ...build,
          assign(mounted, rootSlot ? f.createThis() : id(root)),
          ...(rootSlot ? [] : [stmt(call(member(f.createThis(), 'append'), [id(root)]))]),
          ...(slotMarkers && unslot ? [assign(unslot, bindSlot(slotMarkers))] : []),
          ...(draws ? [stmt(call(id(render)))] : []),
          ...(bind ? [stmt(call(id(bind.name), [rootSlot ? f.createThis() : id(root)]))] : []),
        ];
        retired = [
          ...unsubscribe(true),
          ...clearSync,
          ...(bind ? [assign(binder, id('undefined'))] : []),
          ...(reconnectRender ? [assign(priv('#rerender'), id('undefined'))] : []),
          ...(unslot ? clearSlot(unslot) : []),
          ...rootSlotTeardown,
          assign(mounted, id('undefined')),
          ...(rootSlot ? [] : [stmt(call(member(id(root), 'remove')))]),
        ];
      }
      const contextFields: ts.ClassElement[] = [
        ...readers.flatMap(({ type, missing }, index) => [
          f.createPropertyDeclaration(
            undefined,
            f.createPrivateIdentifier(`#context${index}`),
            undefined,
            f.createFunctionTypeNode(undefined, [], type),
            missing
          ),
          field(`#off${index}`, optional(f.createParenthesizedType(thunk()))),
        ]),
        ...providers.flatMap(({ index, key, type, read }) => [
          ...(read
            ? []
            : [
                field(
                  `#provide${index}`,
                  optional(f.createParenthesizedType(f.createFunctionTypeNode(undefined, [], type)))
                ),
              ]),
          // The element answers its descendants for its whole life. With a public owner the
          // read follows the current view, which a request before the first connection opens.
          f.createPropertyDeclaration(
            readonly,
            f.createPrivateIdentifier(`#provider${index}`),
            undefined,
            undefined,
            f.createNewExpression(elements_('ElementProvider'), undefined, [
              f.createThis(),
              key,
              read ??
                arrow([
                  ...(hasOwner
                    ? [f.createIfStatement(f.createLogicalNot(opened), stmt(call(priv('#open'))))]
                    : []),
                  f.createReturnStatement(
                    call(f.createNonNullExpression(priv(`#provide${index}`)))
                  ),
                ]),
            ])
          ),
        ]),
        ...anatomyBindings.map(({ offField }) =>
          field(offField, optional(f.createParenthesizedType(thunk())))
        ),
        ...anatomyProviders.flatMap(({ index, channel, type }) => [
          field(
            `#anatomyProvide${index}`,
            optional(f.createParenthesizedType(f.createFunctionTypeNode(undefined, [], type)))
          ),
          f.createPropertyDeclaration(
            readonly,
            f.createPrivateIdentifier(`#anatomyProvider${index}`),
            undefined,
            undefined,
            f.createNewExpression(elements_('ElementProvider'), undefined, [
              f.createThis(),
              channel,
              arrow([
                f.createIfStatement(f.createLogicalNot(opened), stmt(call(priv('#open')))),
                f.createReturnStatement(
                  call(f.createNonNullExpression(priv(`#anatomyProvide${index}`)))
                ),
              ]),
            ])
          ),
        ]),
      ];
      const inputEffects = (name: string): ts.Statement[] => [
        ...(syncs.length && !hoistedRenderInputs.length
          ? [
              stmt(
                f.createCallChain(
                  synchronizer,
                  f.createToken(ts.SyntaxKind.QuestionDotToken),
                  undefined,
                  []
                )
              ),
            ]
          : []),
        ...(windowResets.length && name === 'renderItem'
          ? [
              stmt(
                f.createCallChain(
                  f.createPropertyAccessChain(
                    opened,
                    f.createToken(ts.SyntaxKind.QuestionDotToken),
                    'resetWindow'
                  ),
                  undefined,
                  undefined,
                  []
                )
              ),
            ]
          : []),
        ...(liveViewPublishes.length && name !== 'appearance' && name !== 'renderItem'
          ? [
              stmt(
                f.createCallChain(
                  f.createPropertyAccessChain(
                    opened,
                    f.createToken(ts.SyntaxKind.QuestionDotToken),
                    'publishView'
                  ),
                  undefined,
                  undefined,
                  []
                )
              ),
            ]
          : []),
        ...(schedules
          ? [
              stmt(
                f.createCallChain(
                  scheduler,
                  f.createToken(ts.SyntaxKind.QuestionDotToken),
                  undefined,
                  []
                )
              ),
            ]
          : []),
        ...(inputProviders.get(name) ?? []).map((at) => publish(at)),
        ...(inputObserver &&
        name !== 'appearance' &&
        name !== 'preferenceSource' &&
        name !== 'materialProvider' &&
        name !== 'instanceAssociations' &&
        name !== 'puiTriggerParent' &&
        name !== 'renderItem'
          ? [
              stmt(
                f.createCallChain(
                  f.createPropertyAccessChain(
                    opened,
                    f.createToken(ts.SyntaxKind.QuestionDotToken),
                    'observe'
                  ),
                  undefined,
                  undefined,
                  []
                )
              ),
            ]
          : []),
        ...(publishers.has(name)
          ? [
              stmt(
                f.createCallChain(
                  f.createPropertyAccessChain(
                    opened,
                    f.createToken(ts.SyntaxKind.QuestionDotToken),
                    publishers.get(name)![0]
                  ),
                  undefined,
                  undefined,
                  []
                )
              ),
            ]
          : []),
      ];
      const setPropsName = inputs.length ? names.take('setProps') : '';
      const nextPropsName = inputs.length ? names.take('$nextProps') : '';
      const inputRecordType = f.createTypeReferenceNode('Partial', [
        f.createTypeLiteralNode(
          inputs.map(({ name, type }) =>
            f.createPropertySignature(undefined, propertyName(name), undefined, optional(type))
          )
        ),
      ]);
      const setProps = inputs.length
        ? [
            f.createMethodDeclaration(
              undefined,
              undefined,
              setPropsName,
              undefined,
              undefined,
              [param(nextPropsName, inputRecordType)],
              voidType(),
              block(
                inputs.flatMap(({ name, type, field: key, setField }) => {
                  const next = id(nextPropsName),
                    present = call(member(id('Object'), 'hasOwn'), [
                      next,
                      f.createStringLiteral(name),
                    ]),
                    value = f.createElementAccessExpression(next, f.createStringLiteral(name));
                  return [
                    f.createIfStatement(
                      present,
                      stmt(
                        f.createAssignment(
                          member(f.createThis(), name),
                          f.createAsExpression(value, optional(type))
                        )
                      ),
                      f.createIfStatement(
                        setField
                          ? priv(setField)
                          : f.createStrictInequality(priv(key), id('undefined')),
                        block([
                          ...(setField ? [assign(priv(setField), f.createFalse())] : []),
                          assign(priv(key), id('undefined')),
                          ...inputEffects(name),
                        ])
                      )
                    ),
                  ];
                })
              )
            ),
          ]
        : [];
      return [
        ...types,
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
                ]
              : []),
            ...(schedules
              ? [field('#invalidate', optional(f.createParenthesizedType(thunk())))]
              : []),
            ...(reconnectRender
              ? [field('#rerender', optional(f.createParenthesizedType(thunk())))]
              : []),
            ...(syncs.length ? [field('#sync', optional(f.createParenthesizedType(thunk())))] : []),
            // A projection that shares an input's name reads the projection; writes set the input.
            ...inputs.flatMap(({ name, type, field: key, setField }) => [
              field(key, optional(type)),
              ...(setField
                ? [
                    field(
                      setField,
                      f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword),
                      f.createFalse()
                    ),
                  ]
                : []),
              ...(projected.has(name)
                ? []
                : [
                    f.createGetAccessorDeclaration(
                      undefined,
                      propertyName(name),
                      [],
                      optional(type),
                      block([f.createReturnStatement(priv(key))])
                    ),
                  ]),
              f.createSetAccessorDeclaration(
                undefined,
                propertyName(name),
                [param('value', optional(type))],
                block([
                  ...(setField ? [assign(priv(setField), f.createTrue())] : []),
                  assign(priv(key), id('value')),
                  ...inputEffects(name),
                ])
              ),
            ]),
            ...setProps,
            field('#root', optional(rootType)),
            field('#epoch', typeRef('number'), f.createNumericLiteral(0)),
            ...shell,
            // One view owns its state. A move keeps both; retirement drops both.
            ...contextFields,
            method('connectedCallback', [
              // Every connection, a move included, asks its current providers again. A
              // view that binds a root, or an owner that runs creation, settles its own reentry.
              ...(bind ||
              anatomyBindings.length ||
              (hasOwner && (created.length || ownerChildren.length || ownerRerender)) ||
              reconnectRender
                ? [leave(f.createLogicalNot(member(f.createThis(), 'isConnected'))), ...subscribe]
                : hasOwner
                  ? subscribe.length
                    ? [
                        leave(f.createLogicalNot(member(f.createThis(), 'isConnected'))),
                        ...subscribe,
                        leave(mounted),
                      ]
                    : [
                        leave(
                          either(f.createLogicalNot(member(f.createThis(), 'isConnected')), mounted)
                        ),
                      ]
                  : [
                      leave(
                        either(f.createLogicalNot(member(f.createThis(), 'isConnected')), mounted)
                      ),
                    ]),
              ...connect,
            ]),
            method('disconnectedCallback', [
              ...detach,
              variable(root, mounted),
              readers.length || anatomyBindings.length
                ? f.createIfStatement(
                    f.createLogicalNot(id(root)),
                    block([
                      ...unsubscribe(false),
                      ...unsubscribeAnatomy(false),
                      f.createReturnStatement(),
                    ])
                  )
                : leave(f.createLogicalNot(id(root))),
              variable(pending, f.createPrefixIncrement(epoch)),
              microtask([
                leave(
                  either(
                    f.createStrictInequality(id(pending), epoch),
                    member(f.createThis(), 'isConnected')
                  )
                ),
                ...retired,
              ]),
            ]),
          ]
        ),
      ];
    },
  };
}
