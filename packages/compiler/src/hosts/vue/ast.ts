/** Leaf Vue AST builders, explicit host state, shared VNode/prop helpers, and module prep. */
import ts from 'typescript';
import { vueProp } from '../../targets/host-props.ts';
import type {
  DeclarationBinding,
  LocalHost,
  LocalHostContext,
  NativeInput,
} from '../../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
} from '../../emit/typescript-ast.ts';
import { tsBlock as block, tsVariable as variable } from '../../emit/typescript-flow.ts';

export const object = (entries: readonly ts.ObjectLiteralElementLike[]) =>
  f.createObjectLiteralExpression(entries, true);
export const ret = f.createReturnStatement;
export const stmt = f.createExpressionStatement;
export const arrow = (params: readonly ts.ParameterDeclaration[], body: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, params, undefined, undefined, body);
export const method = (
  name: string,
  params: readonly ts.ParameterDeclaration[],
  body: readonly ts.Statement[],
  type?: ts.TypeNode
) =>
  f.createMethodDeclaration(
    undefined,
    undefined,
    name,
    undefined,
    undefined,
    params,
    type,
    block(body)
  );

// Vue's Boolean constructor casts absent props and attribute strings before validation.
// Preserve the raw value for the checked reader, including fixed-instance presence.
export function vuePropConstructor(domain: NativeInput['domain']) {
  if (domain === 'number') return 'Number';
  if (domain === 'text' || domain === 'text-literal') return 'String';
  if (domain === 'tokens' || domain === 'text-list' || domain === 'number-list') return 'Array';
  return null;
}

export type VueDeclarationHost = ReturnType<DeclarationBinding>;
export type VueContextKeyIR = Parameters<VueDeclarationHost['contextKey']>[0];
export type VueContextValue = Parameters<VueDeclarationHost['contextKey']>[1];
export type VueAnatomyHost = NonNullable<LocalHost['anatomy']>;
export type VuePublicOwner = LocalHost['publicOwner'];
export type VueViewCommit = NonNullable<LocalHost['viewCommit']>;
export type VueLocalStorage = ReturnType<LocalHost['storage']>;
export type VueLocalHandle = Parameters<LocalHost['module']>[3];
export type VueLocalLifecycle = Parameters<LocalHost['module']>[4];
export type VueLifecycleBind = NonNullable<NonNullable<VueLocalLifecycle>['bind']>;

export interface VueContextInjection {
  name: string;
  key: ts.Expression;
  type: ts.TypeNode;
}

export interface VueOwnerBinding {
  readonly statement: ts.Statement;
  readonly liveInputs: ts.Identifier;
  readonly reader: ts.Expression;
  published?: ts.Identifier;
}

export interface VueInputFrame {
  read: ts.Expression;
  setup: ts.Statement[];
}

export type VueInputFrameBuilder = (
  props: string,
  name: string,
  vue: (name: string, typeOnly?: boolean) => ts.Identifier
) => VueInputFrame;

/** The presence reader and its update hook must sample the same raw props. */
export type VueFallbackSource = {
  readonly raw: ts.Expression;
  readonly tick: ts.Identifier;
  readonly instance: ts.Identifier;
};

/** Explicit per-component state shared across Vue lowering helpers and component assembly. */
export interface VueHostState {
  readonly legacy: boolean;
  readonly names: LocalHostContext['names'];
  readonly imports: LocalHostContext['imports'];
  readonly declarations: LocalHostContext['declarations'];
  readonly localName: string;
  readonly authoredName: string;
  readonly props: string;
  readonly hasChildren: boolean;
  readonly hasEvents: boolean;
  readonly hasOwner: boolean;
  readonly trustedHostTypes: boolean;
  readonly vue: (name: string, typeOnly?: boolean) => ts.Identifier;
  readonly hName: string;
  readonly h: ts.Identifier;
  readonly vm: ts.Identifier;
  readonly slots: ts.Identifier;
  readonly frameName: string | undefined;
  readonly hasFallback: boolean;
  readonly frame: VueInputFrame | undefined;
  readonly rawInputs: ts.Identifier;
  readonly inputSource: ts.Expression;
  readonly active: ts.Identifier;
  readonly owner: string;
  readonly ownerExpr: ts.Identifier;
  readonly declare: VueDeclarationHost;
  readonly inputNames: Set<string>;
  readonly inputProperties: ts.PropertyAssignment[];
  readonly emits: ts.PropertyAssignment[];
  readonly watchers: ts.Statement[];
  readonly mountedGeometry: ts.Statement[];
  readonly mountedNativeViews: ts.Statement[];
  readonly updatedNativeViews: ts.Statement[];
  readonly activatedGeometry: ts.Statement[];
  readonly beforeUpdateGeometry: ts.Statement[];
  readonly updated: ts.Statement[];
  readonly hoistedRenderVars: { name: string; init: ts.Expression }[];
  /** What a render draws, read in the render: a hook of another component may write before the
   * hooks of this one commit it. */
  readonly renderedRevisions: { name: string; type: ts.TypeNode }[];
  readonly renderCaptures: ts.Statement[];
  /** What the render function does before it returns its view. */
  readonly renderSteps: ts.Statement[];
  readonly anatomyProvides: ts.Statement[];
  readonly contextInjections: VueContextInjection[];
  emit: ts.Identifier | undefined;
  model: ts.PropertyAssignment | undefined;
  portalSurfaceRef: string | undefined;
  /** A portalled root takes the caller's class, style and attributes from its placeholder. */
  portalAttrs: ts.Expression | undefined;
  watchBindRoot: boolean;
  rootSvg: boolean;
  portalOwnerRef: ts.Identifier | undefined;
  usesWindowSlot: boolean;
  refreshTickRef: ts.Identifier | undefined;
  fallbackSource?: VueFallbackSource;
  /** A view commit without a revision reads the inputs of the render after it. */
  commitReadsRender: boolean;
  contextProviders: ts.PropertyAssignment[] | undefined;
  ownerBinding: VueOwnerBinding | undefined;
}

export function createVueHostState(
  context: LocalHostContext,
  legacy: boolean,
  declare: VueDeclarationHost,
  createInputFrame?: VueInputFrameBuilder
): VueHostState {
  const {
    names,
    imports,
    declarations,
    localName,
    authoredName,
    props,
    hasChildren,
    hasEvents,
    hasOwner,
    projectsInputs,
    trustedHostTypes,
  } = context;
  const vue = (name: string, typeOnly = false) => id(imports.add('vue', name, name, typeOnly));
  const hName = legacy ? names.take('h') : vue('h').text;
  const h = id(hName);
  const vm = id(names.take('$vm'));
  const slots = id(names.take('$slots'));
  const frameName =
    legacy && context.hasFallback
      ? names.take('$frame')
      : projectsInputs
        ? names.take('publishedProps')
        : undefined;
  const frame =
    !legacy && frameName && createInputFrame ? createInputFrame(props, frameName, vue) : undefined;
  const rawInputs = legacy ? vm : id(props);
  const inputSource = frame?.read ?? (frameName ? member(id(frameName), 'value') : rawInputs);
  const active = id(names.take('$viewActive'));
  const owner = names.take('$owner');
  const ownerExpr = id(owner);
  return {
    legacy,
    names,
    imports,
    declarations,
    localName,
    authoredName,
    props,
    hasChildren,
    hasEvents,
    hasOwner,
    trustedHostTypes,
    vue,
    hName,
    h,
    vm,
    slots,
    frameName,
    hasFallback: context.hasFallback,
    frame,
    rawInputs,
    inputSource,
    active,
    owner,
    ownerExpr,
    declare,
    inputNames: new Set<string>(),
    inputProperties: [],
    emits: [],
    watchers: [],
    mountedGeometry: [],
    mountedNativeViews: [],
    updatedNativeViews: [],
    activatedGeometry: [],
    beforeUpdateGeometry: [],
    updated: [],
    hoistedRenderVars: [],
    renderedRevisions: [],
    renderCaptures: [],
    renderSteps: [],
    anatomyProvides: [],
    contextInjections: [],
    emit: undefined,
    model: undefined,
    portalSurfaceRef: undefined,
    portalAttrs: undefined,
    watchBindRoot: false,
    rootSvg: false,
    portalOwnerRef: undefined,
    usesWindowSlot: false,
    refreshTickRef: undefined,
    commitReadsRender: false,
    contextProviders: undefined,
    ownerBinding: undefined,
  };
}

export const assignActive = (state: VueHostState, on: ts.Expression) =>
  stmt(f.createAssignment(state.active, on));

export const releaseOwner = (state: VueHostState) => [
  stmt(call(member(state.ownerExpr, 'release'))),
];

export const childrenExpr = (value: ts.Expression) =>
  f.createBinaryExpression(
    value,
    ts.SyntaxKind.QuestionQuestionToken,
    f.createArrayLiteralExpression()
  );

export function slotExpr(state: VueHostState) {
  return childrenExpr(
    state.legacy
      ? member(member(state.vm, '$slots'), 'default')
      : f.createCallChain(
          member(state.slots, 'default'),
          f.createToken(ts.SyntaxKind.QuestionDotToken),
          undefined,
          []
        )
  );
}

export function registerInput(state: VueHostState, spec: NativeInput) {
  const name = vueProp(spec.name);
  state.inputNames.add(name);
  const constructor = spec.fallback ? null : vuePropConstructor(spec.domain);
  const type = f.createAsExpression(
    f.createAsExpression(
      constructor ? id(constructor) : f.createNull(),
      f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
    ),
    f.createTypeReferenceNode(state.vue('PropType', true), [spec.type])
  );
  const defaultValue = spec.fallback ? id('undefined') : (spec.defaultValue ?? id('undefined'));
  // Vue 2 normalizes a bare constructor (including null) to { type }.
  // An optional fallback must leave defaulting to the admitted input reader.
  const option =
    state.legacy && spec.fallback && spec.optional
      ? type
      : object([
          property('type', type),
          spec.optional
            ? property(
                'default',
                !spec.fallback && spec.defaultFactory ? arrow([], defaultValue) : defaultValue
              )
            : property('required', f.createTrue()),
        ]);
  state.inputProperties.push(property(name, option));
  return member(state.inputSource, name);
}

export interface VuePreparedModule {
  readonly body: readonly ts.Statement[];
  readonly bind: VueLifecycleBind | undefined;
  readonly created: readonly ts.Statement[];
  readonly updated: readonly ts.Statement[];
  readonly beforeDispose: readonly ts.Statement[];
  readonly epoch: ts.Identifier | undefined;
  readonly rootToken: ts.Identifier | undefined;
  readonly rootTokenDecls: readonly ts.Statement[];
  readonly activity: readonly ts.Statement[];
  readonly activityStep: (on: boolean) => readonly ts.Statement[];
  readonly buildDispose: (bindRootFalse: readonly ts.Statement[]) => ts.Statement[];
  readonly entries: ts.ObjectLiteralElementLike[];
}

export function prepareVueModule(
  state: VueHostState,
  initialBody: readonly ts.Statement[],
  rootSlot: boolean,
  lifetime: VueLocalLifecycle
): VuePreparedModule {
  let body = initialBody;
  const published = state.ownerBinding?.published;
  let ownerStatement = state.ownerBinding?.statement;
  if (state.ownerBinding && published) {
    const { statement, liveInputs, reader } = state.ownerBinding;
    const owner = variable(state.owner, f.createNewExpression(liveInputs, undefined, [published]));
    body = body.flatMap((entry) =>
      entry === statement ? [variable(published, reader), owner] : [entry]
    );
    ownerStatement = owner;
  }
  body = [
    ...state.renderedRevisions.map(({ name, type }) => variable(name, undefined, type, true)),
    ...body,
  ];
  if (state.hoistedRenderVars.length) {
    const declarations = state.hoistedRenderVars.map(({ name, init }) =>
      variable(name, init, undefined, true)
    );
    const at = ownerStatement ? body.indexOf(ownerStatement) : -1;
    body =
      at >= 0
        ? [...body.slice(0, at + 1), ...declarations, ...body.slice(at + 1)]
        : [...declarations, ...body];
  }
  const {
    bind,
    created,
    updated = [],
    beforeDispose = [],
    retire,
  } = lifetime ?? { created: [], retire: [] };
  const epoch = bind && id(state.names.take('$viewEpoch'));
  // A slot root owns no element; bind its view epoch to a stable token so
  // Vue 3 does not pass an unbound null ref and Vue 2 does not follow borrowed slot DOM.
  const rootToken = bind && rootSlot ? id(bind.name) : undefined;
  const rootTokenDecls = rootToken ? [variable(rootToken, f.createTrue())] : [];
  const teardown = [...(state.hasOwner ? releaseOwner(state) : []), ...retire];
  // Failing view cleanup must still release the owner lease and retire owned tasks.
  const buildDispose = (bindRootFalse: readonly ts.Statement[]) =>
    bind?.cleanup && teardown.length
      ? [f.createTryStatement(block(bindRootFalse), undefined, block(teardown))]
      : [...bindRootFalse, ...teardown];
  const entries: ts.ObjectLiteralElementLike[] = [
    property('name', f.createStringLiteral(state.authoredName)),
  ];
  if (state.model) entries.push(state.model);
  if (state.inputProperties.length) entries.push(property('props', object(state.inputProperties)));
  const activity = state.hasEvents
    ? [variable(state.active.text, f.createTrue(), undefined, true)]
    : [];
  const activityStep = (on: boolean) =>
    state.hasEvents ? [assignActive(state, on ? f.createTrue() : f.createFalse())] : [];
  return {
    body,
    bind,
    created,
    updated,
    beforeDispose,
    epoch,
    rootToken,
    rootTokenDecls,
    activity,
    activityStep,
    buildDispose,
    entries,
  };
}
