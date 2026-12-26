/** Explicit per-component state and core host helpers for Web Components lowering. */
import ts from 'typescript';
import type {
  DeclarationBinding,
  LocalHostContext,
  NativeInput,
  NativeSignal,
} from '../../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../../emit/typescript-ast.ts';
import { WEB_COMPONENT_GLOBALS, type Attributes, priv, stmt } from './ast.ts';

export type WcDeclarationHost = ReturnType<DeclarationBinding>;

export interface WcElementRecord {
  tag: string;
  svg: boolean;
  attributes: Attributes;
  children: readonly ts.Expression[];
}

/** The admitted inputs that share a platform name travel only through setProps. */
export const NATIVE_CONTROL_INPUTS: ReadonlySet<string> = new Set([
  'ariaLabel',
  'inputMode',
  'enterKeyHint',
  'draggable',
  'dir',
]);

/** Accessible roots own the aria-label attribute and component direction or drag semantics. */
export const ACCESSIBLE_ROOT_INPUTS: ReadonlySet<string> = new Set([
  'ariaLabel',
  'draggable',
  'dir',
]);

export interface WcStaticChildRecord {
  create: ts.Expression;
  type: ts.TypeNode;
  props: readonly [string, ts.Expression][];
}

export interface WcDynamicChildRecord {
  component: ts.Identifier;
  key: ts.Expression;
  props: readonly [string, ts.Expression][];
}

export interface WcWindowTrackRecord {
  window: ts.Expression;
  renderer: ts.Expression;
}

export interface WcInputObserver {
  readonly name: string;
  readonly captureName?: string;
  readonly resetName?: string;
}

export interface WcInputRecord {
  name: string;
  type: ts.TypeNode;
  field: string;
  setField?: string;
}

export interface WcContextReader {
  key: ts.Expression;
  type: ts.TypeNode;
  missing: ts.Expression;
  optional: boolean;
  providers: number[];
}

export interface WcContextProvider {
  index: number;
  key: ts.Expression;
  type: ts.TypeNode;
  read: ts.Expression | undefined;
}

export interface WcAnatomyBinding {
  channel: ts.Expression;
  participant: ts.Expression;
  offField: string;
}

export interface WcAnatomyProvider {
  index: number;
  channel: ts.Expression;
  type: ts.TypeNode;
  domain: ts.Expression;
}

export interface WcHostState {
  readonly names: LocalHostContext['names'];
  readonly imports: LocalHostContext['imports'];
  readonly declarations: LocalHostContext['declarations'];
  readonly localName: string;
  readonly hasOwner: boolean;
  readonly trustedHostTypes: boolean;
  readonly declare: WcDeclarationHost;
  readonly root: string;
  readonly render: string;
  readonly invalidate: string;
  readonly stale: string;
  readonly owner: string;
  readonly self: string;
  readonly mounted: ts.Expression;
  readonly epoch: ts.Expression;
  readonly opened: ts.Expression;
  readonly document: ts.Expression;
  readonly detached: ts.Expression;
  readonly attached: ts.Expression;
  readonly scheduler: ts.Expression;
  readonly synchronizer: ts.Expression;
  // Children are lowered before their parent, so names wait for the known root.
  readonly slotNodes: Set<ts.Expression>;
  readonly slotAttributes: Map<ts.Expression, Attributes>;
  /** Explicit host carrier writes, independent of the rendered template. */
  rootSurfaceAttributes?: Attributes;
  rootSurfaceChildrenGate?: ts.Expression;
  readonly viewChoices: WeakSet<ts.Expression>;
  readonly elements: Map<ts.Expression, WcElementRecord>;
  readonly childNodes: Map<ts.Expression, WcStaticChildRecord>;
  readonly dynamicChildNodes: Map<ts.Expression, WcDynamicChildRecord>;
  readonly windowTracks: Map<ts.Expression, WcWindowTrackRecord>;
  // Inputs are element properties. A write schedules a render of the mounted view.
  readonly inputs: WcInputRecord[];
  readonly fallbackSetFields: Map<string, string>;
  readonly signals: NativeSignal[];
  readonly readers: WcContextReader[];
  readonly providers: WcContextProvider[];
  readonly anatomyBindings: WcAnatomyBinding[];
  readonly anatomyProviders: WcAnatomyProvider[];
  readonly inputProviders: Map<string, number[]>;
  /** The providers that something publishes. Any other one only answers requests. */
  readonly publishedProviders: Set<number>;
  // Controlled inputs: the view member that publishes each write into local state.
  readonly publishers: Map<string, [string, ts.Expression]>;
  readonly renderSetup: ts.Statement[];
  readonly geometryBeforePaint: ts.Statement[];
  readonly geometryAfterLayout: ts.Statement[];
  readonly liveViewPublishes: ts.Statement[];
  readonly retireExtras: ts.Statement[];
  readonly windowResets: ts.Statement[];
  readonly syncs: ts.Identifier[];
  invalidates: boolean;
  capturesHost: boolean;
  syncOnRender: boolean;
  /** Native controls sync inside a render, after it has read the inputs. */
  syncAfterInputs: boolean;
  ownerStatement: ts.VariableStatement | undefined;
  /** The render's input record, bound in the open scope when the sync reads it too. */
  syncedInputs:
    | { readonly initial: ts.VariableStatement; readonly refresh: ts.ExpressionStatement }
    | undefined;
  inputObserver: WcInputObserver | undefined;
}

export const refuseWc = (subject: string): never => {
  throw new TypeError(`The local Web Components host does not admit ${subject}.`);
};

export function createWcHostState(
  { names, imports, declarations, localName, hasOwner, trustedHostTypes }: LocalHostContext,
  declare: WcDeclarationHost
): WcHostState {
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
  return {
    names,
    imports,
    declarations,
    localName,
    hasOwner,
    trustedHostTypes,
    declare,
    root,
    render,
    invalidate,
    stale,
    owner,
    self,
    mounted,
    epoch,
    opened,
    document,
    detached: f.createStrictInequality(mounted, id(root)),
    attached: f.createStrictEquality(mounted, id(root)),
    scheduler: priv('#invalidate'),
    synchronizer: priv('#sync'),
    slotNodes: new Set(),
    slotAttributes: new Map(),
    viewChoices: new WeakSet(),
    elements: new Map(),
    childNodes: new Map(),
    dynamicChildNodes: new Map(),
    windowTracks: new Map(),
    inputs: [],
    fallbackSetFields: new Map(),
    signals: [],
    readers: [],
    providers: [],
    anatomyBindings: [],
    anatomyProviders: [],
    inputProviders: new Map(),
    publishedProviders: new Set(),
    publishers: new Map(),
    renderSetup: [],
    geometryBeforePaint: [],
    geometryAfterLayout: [],
    liveViewPublishes: [],
    retireExtras: [],
    windowResets: [],
    syncs: [],
    invalidates: false,
    capturesHost: false,
    syncOnRender: false,
    syncAfterInputs: false,
    ownerStatement: undefined,
    syncedInputs: undefined,
    inputObserver: undefined,
  };
}

export const valuesSupport = (state: WcHostState, name: string) =>
  id(state.imports.add('@proto.ui/compiler/support/values', name));

export const elementsSupport = (state: WcHostState, name: string) =>
  id(state.imports.add('@proto.ui/compiler/support/elements', name));

// Storage is written inside function declarations, where only the captured host is the element.
export const publishProvider = (
  state: WcHostState,
  index: number,
  host: ts.Expression = f.createThis()
): ts.Statement => {
  state.publishedProviders.add(index);
  return stmt(
    call(
      member(
        f.createPropertyAccessExpression(host, f.createPrivateIdentifier(`#provider${index}`)),
        'publish'
      ),
      []
    )
  );
};

/** Name a string-literal union once instead of repeating it in fields, accessors, and setProps. */
function namedInputType(state: WcHostState, name: string, type: ts.TypeNode): ts.TypeNode {
  if (!ts.isUnionTypeNode(type) || type.types.length < 2) return type;
  if (!type.types.every((part) => ts.isLiteralTypeNode(part) && ts.isStringLiteral(part.literal)))
    return type;
  const pascal = name.replace(/[^A-Za-z0-9_$]/g, '').replace(/^./, (c) => c.toUpperCase());
  const alias = state.names.take(`${state.localName}${pascal}`);
  state.declarations.push(
    f.createTypeAliasDeclaration(undefined, alias, undefined, f.createParenthesizedType(type))
  );
  return f.createTypeReferenceNode(alias);
}

export function registerInput(
  state: WcHostState,
  { name, type, optional, fallback, defaultValue, domain }: NativeInput
): ts.Expression {
  // A name that is no identifier keys its private field by position.
  const suffix = /^[A-Za-z_$][\w$]*$/.test(name) ? name : `${state.inputs.length}`;
  const fieldName = `#in_${suffix}`;
  const setField = fallback ? `#has_${suffix}` : undefined;
  if (setField) state.fallbackSetFields.set(name, setField);
  const declaredType = namedInputType(state, name, type);
  state.inputs.push({ name, type: declaredType, field: fieldName, setField });
  const raw = priv(fieldName);
  // A trusted scalar skips the checked read and its absence test, which a framework
  // prop would have applied. The property applies it instead.
  if (fallback || !state.trustedHostTypes || !['bool', 'number', 'text-literal'].includes(domain!))
    return raw;
  const absent =
    defaultValue ??
    (optional
      ? undefined
      : call(valuesSupport(state, 'missingInput'), [
          f.createStringLiteral(`${state.localName}.${name}`),
        ]));
  return absent
    ? f.createConditionalExpression(
        f.createStrictEquality(raw, id('undefined')),
        undefined,
        absent,
        undefined,
        priv(fieldName)
      )
    : raw;
}

export function capturedHost(state: WcHostState): ts.Identifier {
  state.capturesHost = true;
  return id(state.self);
}

export function notifyHost(state: WcHostState): ts.Statement {
  state.invalidates = true;
  return stmt(call(id(state.invalidate)));
}
