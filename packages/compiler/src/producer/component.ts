import {
  presentationOps,
  presentationPolicies,
  type MaterialSlotIR,
  type MaterialSourceIR,
  type PresentationBinding,
  type PresentationKind,
} from '../targets/presentation-ir.ts';
import ts from 'typescript';
import {
  nativeControls,
  type NativeControl,
  type NativeKind,
  INPUT_EVENTS,
  inputFields,
  type Binding,
  type Behavior,
  type MaterialCandidateIR,
  type MaterialRule,
  type PortableTraits,
  type PreferenceBinding,
  type PreferenceKey,
  type SourceSpan,
  type StyleRule,
  type ComponentBody,
  type ChangeObserver,
  type ContextProvide,
  type ContextRead,
  type ControlledPair,
  type InitialField,
  type InputBinding,
  type NamedBehavior,
  type TaskIR,
  type ValueType,
  type EventConnection,
} from '../targets/component-ir.ts';
import { SourceAnatomy } from './anatomy.ts';
import { BehaviorProducer } from './behavior.ts';
import type { Readable, TaskReference } from './behavior-types.ts';
import {
  argumentsIn,
  checkedFunction,
  declarationOnly,
  linkedFactory,
  linkedType,
  memberAccess,
  memberValue,
  objectMembers,
  operand,
  sourceFunction,
  sourceLiteral,
  sourceName,
  type LinkedType,
  type Member,
  type SourceFunction,
} from './component-syntax.ts';
import { componentView } from './component-view.ts';
import {
  PERSISTENT_CAPTURE_RULE,
  persistentCaptureInStatement,
  persistentCaptureMessage,
} from '../frontend/value-semantics.ts';
import type { Allocation } from './modules.ts';
import type { SourceLinks } from './links.ts';
import type { SourceContext } from './source.ts';

const definitionParts = {
  view: 'ViewDefinition',
  native: 'NativeDefinition',
  anatomy: 'AnatomyDefinition',
  props: 'PropsDefinition',
  state: 'StateDefinition',
  expose: 'ExposeDefinition',
  event: 'EventDefinition',
  context: 'ContextDefinition',
  lifecycle: 'LifecycleDefinition',
  meta: 'MetaDefinition',
} as const;

type DefinitionOwner =
  | 'Accessible'
  | 'ControlLabel'
  | 'Definition'
  | (typeof definitionParts)[keyof typeof definitionParts];
type HandleExport =
  | 'PropHandle'
  | 'StateHandle'
  | 'DerivedHandle'
  | 'EventHandle'
  | 'ActionHandle'
  | 'TaskHandle'
  | 'ConsumedContext';
type Signal = { kind: 'signal'; binding: Binding };
type Action = { kind: 'action'; binding: Binding; params: readonly ValueType[] };
type SetupReference =
  | Readable
  | Signal
  | Action
  | TaskReference
  | { kind: 'owner'; owner: DefinitionOwner }
  | { kind: 'props'; members: Map<string, SetupReference> }
  | { kind: 'unsubscribe-parts'; cancel: () => void }
  | { kind: 'focus-command' | 'file-reset' }
  | { kind: 'function'; fn: SourceFunction }
  | { kind: 'link'; type: LinkedType; origin: ts.Expression };
type FrameResult = { site: ts.Node; value: SetupReference | null };

function part(reference: SetupReference | undefined, key: string): SetupReference | undefined {
  if (reference?.kind === 'props') return reference.members.get(key);
  if (
    reference?.kind === 'owner' &&
    reference.owner === 'Definition' &&
    Object.hasOwn(definitionParts, key)
  ) {
    return { kind: 'owner', owner: definitionParts[key as keyof typeof definitionParts] };
  }
  return undefined;
}

function setupScope(allocation: Allocation) {
  return {
    allocation,
    references: new Map<ts.Symbol, SetupReference>(),
    frames: new Set<SourceFunction>(),
  };
}

const PREFERENCE_KEYS: readonly PreferenceKey[] = [
  'preference.reducedMotion',
  'preference.reducedTransparency',
  'preference.contrast',
  'preference.forcedColors',
];

function constantMembers(
  source: SourceContext,
  expression: ts.Expression,
  role: string,
  allowed: readonly string[]
): Map<string, Member> {
  const resolved = source.modules.dataLiteral(source.captured?.(expression) ?? expression);
  return objectMembers(source, resolved ?? expression, role, allowed);
}

function parseMaterialSource(source: SourceContext, expression: ts.Expression): MaterialSourceIR {
  const members = constantMembers(source, expression, 'material-source', ['kind', 'slot']);
  const kindNode = members.get('kind');
  const kind = kindNode && sourceLiteral(source, memberValue(source, kindNode, 'material-source'));
  if (kind?.kind !== 'text')
    return source.invalid(
      expression,
      'PUI_MATERIAL_SLOT',
      'Material source requires a valid kind.'
    );
  if (kind.value === 'in-app-backdrop' || kind.value === 'behind-window') {
    if (members.has('slot'))
      return source.invalid(
        expression,
        'PUI_MATERIAL_SLOT',
        `A ${kind.value} source takes no slot.`
      );
    return { kind: kind.value };
  }
  if (kind.value === 'owned-scene') {
    const slotNode = members.get('slot');
    const slot = slotNode && sourceLiteral(source, memberValue(source, slotNode, 'material-slot'));
    if (slot?.kind !== 'text' || !slot.value.trim())
      return source.invalid(
        slotNode ?? expression,
        'PUI_MATERIAL_SLOT',
        'An owned-scene material source requires a non-empty slot.'
      );
    return { kind: 'owned-scene', slot: slot.value };
  }
  return source.invalid(
    kindNode ?? expression,
    'PUI_MATERIAL_SLOT',
    'Unknown material source kind.'
  );
}

function parseMaterialCandidate(
  source: SourceContext,
  expression: ts.Expression
): MaterialCandidateIR {
  const members = constantMembers(source, expression, 'rule-material', [
    'intent',
    'variant',
    'tint',
    'deformation',
    'tone',
  ]);
  const intentNode = members.get('intent');
  const intent =
    intentNode && sourceLiteral(source, memberValue(source, intentNode, 'material-intent'));
  if (intent?.kind !== 'text')
    return source.invalid(
      expression,
      'PUI_MATERIAL_CANDIDATE',
      'Material candidate requires a constant intent.'
    );
  if (intent.value === 'liquid-glass') {
    if (members.has('tone'))
      return source.invalid(
        members.get('tone')!,
        'PUI_MATERIAL_CANDIDATE',
        'A liquid-glass candidate does not accept tone.'
      );
    let variant: 'regular' | 'clear' | undefined;
    const variantNode = members.get('variant');
    if (variantNode) {
      const lit = sourceLiteral(source, memberValue(source, variantNode, 'material-variant'));
      if (lit?.kind !== 'text' || (lit.value !== 'regular' && lit.value !== 'clear'))
        return source.invalid(
          variantNode,
          'PUI_MATERIAL_CANDIDATE',
          'Unknown liquid-glass variant.'
        );
      variant = lit.value;
    }
    let tint: 'style-fill' | undefined;
    const tintNode = members.get('tint');
    if (tintNode) {
      const lit = sourceLiteral(source, memberValue(source, tintNode, 'material-tint'));
      if (lit?.kind !== 'text' || lit.value !== 'style-fill')
        return source.invalid(
          tintNode,
          'PUI_MATERIAL_CANDIDATE',
          'Liquid-glass tint must be style-fill.'
        );
      tint = 'style-fill';
    }
    let deformation: Extract<MaterialCandidateIR, { intent: 'liquid-glass' }>['deformation'];
    const defNode = members.get('deformation');
    if (defNode) {
      const defMembers = constantMembers(
        source,
        memberValue(source, defNode, 'material-deformation'),
        'material-deformation',
        ['kind', 'phase', 'contact']
      );
      const kindNode = defMembers.get('kind');
      const kind =
        kindNode && sourceLiteral(source, memberValue(source, kindNode, 'deformation-kind'));
      const phaseNode = defMembers.get('phase');
      const phase =
        phaseNode && sourceLiteral(source, memberValue(source, phaseNode, 'deformation-phase'));
      const contactNode = defMembers.get('contact');
      const contact =
        contactNode &&
        sourceLiteral(source, memberValue(source, contactNode, 'deformation-contact'));
      if (
        kind?.kind !== 'text' ||
        kind.value !== 'press' ||
        phase?.kind !== 'text' ||
        (phase.value !== 'rest' && phase.value !== 'pressed') ||
        (contactNode && (contact?.kind !== 'text' || contact.value !== 'pointer'))
      )
        return source.invalid(
          defNode,
          'PUI_MATERIAL_CANDIDATE',
          'Invalid liquid-glass press deformation.'
        );
      deformation = {
        kind: 'press',
        phase: phase.value,
        ...(contactNode ? { contact: 'pointer' as const } : {}),
      };
    }
    return {
      intent: 'liquid-glass',
      ...(variant ? { variant } : {}),
      ...(tint ? { tint } : {}),
      ...(deformation ? { deformation } : {}),
    };
  }
  if (intent.value === 'adaptive-blur') {
    for (const key of ['variant', 'tint', 'deformation']) {
      if (members.has(key))
        return source.invalid(
          members.get(key)!,
          'PUI_MATERIAL_CANDIDATE',
          `An adaptive-blur candidate does not accept ${key}.`
        );
    }
    let tone: 'system' | 'light' | 'dark' | undefined;
    const toneNode = members.get('tone');
    if (toneNode) {
      const lit = sourceLiteral(source, memberValue(source, toneNode, 'material-tone'));
      if (lit?.kind !== 'text' || !['system', 'light', 'dark'].includes(lit.value))
        return source.invalid(toneNode, 'PUI_MATERIAL_CANDIDATE', 'Unknown adaptive-blur tone.');
      tone = lit.value as 'system' | 'light' | 'dark';
    }
    return { intent: 'adaptive-blur', ...(tone ? { tone } : {}) };
  }
  return source.invalid(
    intentNode ?? expression,
    'PUI_MATERIAL_CANDIDATE',
    'Unknown material candidate intent.'
  );
}

class ComponentProducer {
  private readonly source: SourceContext;
  private readonly links: SourceLinks;
  private readonly behaviors: BehaviorProducer;
  private readonly anatomy: SourceAnatomy;
  private scope: ReturnType<typeof setupScope>;
  private readonly traits: { -readonly [K in keyof PortableTraits]: PortableTraits[K] } = {};
  private readonly presentation: PresentationBinding[] = [];
  private nativeControl?: NativeControl;
  private readonly rules: StyleRule[] = [];
  private readonly materialRules: MaterialRule[] = [];
  private firstMaterialRuleCall?: ts.CallExpression;
  private readonly preferences = new Map<
    PreferenceKey,
    { binding: Binding; source: SourceSpan; call: ts.CallExpression }
  >();
  private preferenceInit?: Binding;
  private readonly hookResults = new Map<Allocation, FrameResult>();
  private readonly hookNames = new Map<string, ts.Node>();
  private focusHandles?: SetupReference;
  private readonly hostBehaviors: Behavior[] = [];
  private readonly pendingCallbacks: (() => void)[] = [];
  private readonly ignoredParameters = new Map<string, readonly Binding[]>();
  private readonly props: InputBinding[] = [];
  private readonly fields: InitialField[] = [];
  private readonly signals: Binding[] = [];
  private readonly consumes: ContextRead[] = [];
  private readonly provides: ContextProvide[] = [];
  private readonly projections: NamedBehavior[] = [];
  private readonly actions: NamedBehavior[] = [];
  private readonly controlled: ControlledPair[] = [];
  private readonly tasks: TaskIR[] = [];
  private readonly created: string[] = [];
  private readonly unmounted: string[] = [];
  private readonly observers: ChangeObserver[] = [];
  private readonly publicNames = {
    prop: new Set<string>(),
    signal: new Set<string>(),
    projection: new Set<string>(),
    action: new Set<string>(),
  };
  private readonly connections: EventConnection[] = [];

  constructor(source: SourceContext, links: SourceLinks, allocation: Allocation) {
    const prototype = allocation.call;
    this.scope = setupScope(allocation);
    const current = () => this.scope.allocation;
    this.links = links;
    // The checker binds a reference even when its setup local has not been initialized. In particular,
    // a hoisted helper can refer to a later const, or a returned closure to a declaration after return.
    const bindingAt = (node: ts.Node): ts.Symbol => {
      const symbol = source.symbol(node);
      const declaration = symbol.valueDeclaration;
      if (
        declaration &&
        (ts.isVariableDeclaration(declaration) || ts.isBindingElement(declaration)) &&
        declaration.name !== node &&
        !this.scope.references.has(symbol)
      ) {
        for (
          let ancestor: ts.Node | undefined = declaration.parent;
          ancestor;
          ancestor = ancestor.parent
        ) {
          if (ts.isFunctionLike(ancestor)) {
            if (this.scope.frames.has(ancestor as SourceFunction)) {
              source.missing(
                node,
                'setup-binding-order',
                `The setup value ${JSON.stringify(symbol.name)} has no established initialization before this use.`
              );
            }
            break;
          }
        }
      }
      return symbol;
    };
    this.source = {
      captured: (expression, bindFunction) =>
        source.modules.captured(expression, current().scope, bindFunction),
      checker: source.checker,
      data: source.data,
      modules: source.modules,
      symbol: bindingAt,
      span: source.span.bind(source),
      binding(node, role, name, type) {
        // Each owner and factory call gets its own allocation for this source declaration.
        const local =
          node.getSourceFile() === prototype.getSourceFile() &&
          node.pos >= prototype.pos &&
          node.end <= prototype.end;
        return source.binding(
          node,
          current().scope.path.length || allocation.scope.path.length
            ? JSON.stringify([
                source.span(prototype),
                allocation.scope.path.map(source.span),
                current().scope.path.map(source.span),
                role,
              ])
            : local
              ? role
              : JSON.stringify([source.span(prototype), role]),
          name,
          type
        );
      },
      method: source.method.bind(source),
      missing: source.missing.bind(source),
      invalid: source.invalid.bind(source),
      intrinsic(expression, exportedName) {
        let base = operand(expression);
        while (ts.isPropertyAccessExpression(base) || ts.isElementAccessExpression(base))
          base = operand(base.expression);
        if (ts.isIdentifier(base) && source.checker.getSymbolAtLocation(base)) bindingAt(base);
        return source.intrinsic(expression, exportedName);
      },
    };
    this.anatomy = new SourceAnatomy(this.source, (node) =>
      links.resolveFamily(this.linkOrigin(node, 'AnatomyFamily'), (id) => this.frameLink(id))
    );
    this.behaviors = new BehaviorProducer(
      this.source,
      (expression) => {
        const ref = this.reference(expression);
        if (ref?.kind === 'unsubscribe-parts')
          return this.source.invalid(
            expression,
            'PUI_ANATOMY_PHASE',
            'Cancel a parts subscription only during setup.'
          );
        if (ref && 'binding' in ref && ref.kind !== 'action') return ref;
        return undefined;
      },
      (node, origin) =>
        links.resolveExtern(
          node,
          (identifier) => origin?.(identifier) ?? this.frameLink(identifier)
        ),
      (fn) => this.scope.frames.has(fn as SourceFunction),
      this.anatomy
    );
  }

  lower(call: ts.CallExpression, publicName: string, id: string): ComponentBody {
    const source = this.source;
    if (!publicName)
      return source.missing(
        call,
        'component-public-name',
        'The selected module export needs a nonempty consumer binding.'
      );
    if (!source.intrinsic(call.expression, 'definePrototype')) {
      return source.missing(
        call.expression,
        'prototype-entry',
        'The entry needs the resolved authoring definePrototype binding.'
      );
    }
    argumentsIn(source, call, 1, 1, 'prototype-entry');
    const metadata = objectMembers(source, call.arguments[0]!, 'prototype-definition', [
      'name',
      'setup',
    ]);
    const name = metadata.get('name');
    const setup = metadata.get('setup');
    if (!name || !setup)
      return source.missing(
        call.arguments[0]!,
        'prototype-definition',
        'The definition needs resolved name and setup members.'
      );
    const prototypeName = sourceName(
      source,
      memberValue(source, name, 'prototype-name'),
      'prototype-name'
    );
    const setupFn = this.propertyFunction(setup, 'setup-function');
    const result = this.setupFrame(
      setupFn,
      setupFn.parameters.length ? [{ kind: 'owner', owner: 'Definition' }] : [],
      setup,
      true
    );
    if (result.value?.kind !== 'function')
      return source.missing(
        result.site,
        'setup-view',
        'The setup result needs a resolved returned renderer function.'
      );
    const renderer = checkedFunction(source, result.value.fn, 'setup-view');
    // Resolve callback bodies after setup has declared the handles they close over. Initial field order stays authored.
    for (const lower of this.pendingCallbacks) lower();
    let view = componentView(source, this.behaviors, renderer, (node, rendererOrigin) =>
      this.links.child(
        this.linkOrigin(node, 'Prototype'),
        (identifier) => rendererOrigin?.(identifier) ?? this.frameLink(identifier),
        this.scope.allocation.scope
      )
    );
    if (!!this.nativeControl !== (view.kind === 'element' && view.tag === 'native-control'))
      return source.invalid(
        renderer.body!,
        'PUI_NATIVE_ROOT',
        'Pair the native declaration with its renderer.nativeControl() root.'
      );
    // A native button already implements a lone press completion, including keyboard activation.
    const presses = this.connections.filter((connection) => connection.event.startsWith('press.'));
    const [press] = presses;
    if (
      !this.traits.trigger &&
      view.kind === 'element' &&
      view.tag === 'button' &&
      presses.length === 1 &&
      press!.event === 'press.commit' &&
      !press!.response &&
      !this.connections.some((connection) => connection.event.startsWith('key.'))
    ) {
      view = { ...view, activate: press!.fn };
      this.connections.splice(this.connections.indexOf(press!), 1);
    }
    if (this.materialRules.length && !this.presentation.some((op) => op.kind === 'material'))
      return source.invalid(
        this.firstMaterialRuleCall!,
        'PUI_MATERIAL_SLOT',
        'Material rules require a def.view.material() declaration.'
      );
    if (this.preferences.size) {
      const entries = [...this.preferences.entries()];
      const first = entries[0]![1];
      const publish = source.binding(
        first.call,
        'preference-publication',
        'publishPreferences',
        'unit'
      );
      const params = entries.map(([, entry]) =>
        source.binding(
          entry.call,
          `next_${entry.binding.name}`,
          `next_${entry.binding.name}`,
          'text'
        )
      );
      this.hostBehaviors.push({
        binding: publish,
        phase: 'action',
        params,
        dependencies: [],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: entries.map(([, entry], i) => ({
              kind: 'write',
              target: entry.binding.id,
              value: { kind: 'local', id: params[i]!.id },
              source: entry.source,
            })),
            end: { kind: 'return', source: first.source },
          },
        ],
      });
      const items: PreferenceBinding[] = entries.map(([key, entry]) => ({
        key,
        binding: entry.binding.id,
        source: entry.source,
      }));
      this.traits.preferences = { source: first.source, items, publish: publish.id };
    }
    const lowered = [...this.behaviors.finish(), ...this.hostBehaviors];
    const behaviors = this.ignoredParameters.size
      ? lowered.map((behavior) => {
          const unused = this.ignoredParameters.get(behavior.binding.id);
          return unused ? { ...behavior, params: [...behavior.params, ...unused] } : behavior;
        })
      : lowered;
    return {
      id,
      name: publicName,
      prototypeName,
      ...(this.presentation.length && { presentation: this.presentation }),
      ...(this.nativeControl && { nativeControl: this.nativeControl }),
      ...(this.anatomy.claims.length ||
      this.anatomy.subscriptions.length ||
      this.anatomy.edges.length
        ? { anatomy: this.anatomy.declaration() }
        : {}),
      source: source.span(call),
      ...(Object.keys(this.traits).length && { traits: this.traits }),
      ...(this.rules.length && { rules: this.rules }),
      ...(this.materialRules.length && { materialRules: this.materialRules }),
      props: this.props,
      fields: this.fields,
      signals: this.signals,
      ...(this.controlled.length && { controlled: this.controlled }),
      consumes: this.consumes,
      provides: this.provides,
      behaviors,
      projections: this.projections,
      actions: this.actions,
      tasks: this.tasks,
      created: this.created,
      ...(this.unmounted.length && { unmounted: this.unmounted }),
      ...(this.observers.length && { observers: this.observers }),
      ...(this.connections.length && { connections: this.connections }),
      view,
    };
  }

  private deferCallback(lower: () => void): void {
    const scope = this.scope;
    this.pendingCallbacks.push(() => {
      const previous = this.scope;
      this.scope = scope;
      try {
        lower();
      } finally {
        this.scope = previous;
      }
    });
  }

  private reference(expression: ts.Expression): SetupReference | undefined {
    const node = operand(expression);
    if (ts.isIdentifier(node)) return this.scope.references.get(this.source.symbol(node));
    const access = memberAccess(node);
    return access && part(this.reference(access.object), access.key);
  }

  private linkOrigin(expression: ts.Expression, type: LinkedType): ts.Expression {
    const reference = this.reference(expression);
    if (!reference) return expression;
    if (reference.kind === 'link' && reference.type === type) return reference.origin;
    return this.source.missing(
      expression,
      'setup-link-origin',
      `This use needs the established source binding of the ${type} argument.`
    );
  }

  private frameLink(identifier: ts.Identifier): ts.Expression | undefined {
    const reference = this.scope.references.get(this.source.symbol(identifier));
    return reference?.kind === 'link' ? reference.origin : undefined;
  }

  private declarePublic(
    kind: keyof ComponentProducer['publicNames'],
    name: string,
    origin: ts.Node
  ): void {
    const names = this.publicNames[kind];
    if (!name || names.has(name)) {
      return this.source.missing(
        origin,
        'public-binding-name',
        `The receiving component needs a distinct, nonempty ${kind} name at this declaration.`
      );
    }
    names.add(name);
  }

  private bind(name: ts.BindingName, reference: SetupReference): void {
    const source = this.source;
    if (ts.isIdentifier(name)) {
      this.scope.references.set(source.symbol(name), reference);
      return;
    }
    if (!ts.isObjectBindingPattern(name)) {
      return source.missing(
        name,
        'setup-binding',
        'An indexed setup binding needs its checked element ownership and iteration semantics.'
      );
    }
    for (const item of name.elements) {
      const key = item.propertyName ?? item.name;
      if (
        item.dotDotDotToken ||
        item.initializer ||
        !(ts.isIdentifier(key) || ts.isStringLiteralLike(key) || ts.isNumericLiteral(key))
      ) {
        return source.missing(
          item,
          'setup-binding',
          'This setup binding requires evaluation of its keys, rest or default.'
        );
      }
      const child = part(reference, key.text);
      if (!child)
        return source.missing(
          item,
          'setup-binding',
          `The owner of ${JSON.stringify(key.text)} has no resolved declaration member here.`
        );
      this.bind(item.name, child);
    }
  }

  private setupFrame(
    fn: SourceFunction,
    args: readonly SetupReference[],
    site: ts.Node,
    viewResult: boolean
  ): FrameResult {
    const source = this.source;
    if (this.scope.frames.has(fn)) {
      return source.missing(
        site,
        'setup-helper-environments',
        'Repeated or recursive setup calls need distinct declaration environments.'
      );
    }
    if (args.length !== fn.parameters.length || !fn.body) {
      return source.missing(
        site,
        'setup-helper-arguments',
        'The setup call needs a proved origin and value for every argument and default.'
      );
    }
    this.scope.frames.add(fn);
    fn.parameters.forEach((parameter, i) => {
      if (
        parameter.dotDotDotToken ||
        parameter.initializer ||
        (ts.isIdentifier(parameter.name) && parameter.name.text === 'this')
      ) {
        source.missing(
          parameter,
          'setup-parameter',
          'This setup parameter needs a receiver, rest or default value proof.'
        );
      }
      this.bind(parameter.name, args[i]!);
    });
    if (!ts.isBlock(fn.body)) return this.setupResult(fn.body, viewResult);
    for (const statement of fn.body.statements) {
      if (declarationOnly(statement)) continue;
      if (ts.isReturnStatement(statement)) {
        return statement.expression
          ? this.setupResult(statement.expression, viewResult)
          : { site: statement, value: null };
      }
      if (
        ts.isVariableStatement(statement) &&
        statement.declarationList.flags & ts.NodeFlags.Const
      ) {
        for (const declaration of statement.declarationList.declarations)
          this.setupLocal(declaration);
        continue;
      }
      if (ts.isExpressionStatement(statement)) {
        const expression = operand(statement.expression);
        if (ts.isCallExpression(expression)) {
          if (this.setupOperation(expression) !== undefined) continue;
          const helper = this.functionValue(expression.expression);
          if (helper) {
            this.forwardSetup(expression, helper, false);
            continue;
          }
        }
        if (ts.isStringLiteralLike(expression)) continue;
      }
      const capture = persistentCaptureInStatement(source.checker, statement, fn);
      if (capture) {
        return source.invalid(
          capture.write,
          'PUI_PERSISTENT_CAPTURE',
          persistentCaptureMessage(source.checker, capture),
          PERSISTENT_CAPTURE_RULE
        );
      }
      return source.missing(
        statement,
        'setup-statement',
        'This reached setup statement needs its execution, ownership and control path represented.'
      );
    }
    return { site: fn.body, value: null };
  }

  private functionValue(expression: ts.Expression): SourceFunction | undefined {
    const ref = this.reference(expression);
    return ref?.kind === 'function' ? ref.fn : sourceFunction(this.source, expression);
  }

  private propertyFunction(member: Member, role: string): SourceFunction {
    if (ts.isMethodDeclaration(member)) return checkedFunction(this.source, member, role);
    const value = memberValue(this.source, member, role);
    return checkedFunction(this.source, this.functionValue(value) ?? value, role);
  }

  private forwardSetup(
    call: ts.CallExpression,
    helper: SourceFunction,
    viewResult: boolean
  ): FrameResult {
    const source = this.source;
    checkedFunction(source, helper, 'setup-helper');
    argumentsIn(source, call, helper.parameters.length, helper.parameters.length, 'setup-helper');
    // Lower the arguments in the caller scope before introducing any callee bindings.
    const args = call.arguments.map((arg) => {
      const result = this.setupResult(arg, false);
      if (!result.value)
        return source.missing(
          arg,
          'setup-helper-arguments',
          'The setup helper argument needs a represented value.'
        );
      return result.value;
    });
    return this.setupFrame(helper, args, call, viewResult);
  }

  private setupResult(
    expression: ts.Expression,
    viewResult: boolean,
    local?: ts.BindingName
  ): FrameResult {
    const source = this.source;
    const node = operand(expression);
    const alias = this.reference(node);
    if (alias) return { site: expression, value: alias };
    if (ts.isObjectLiteralExpression(node) && !viewResult) {
      const members = objectMembers(source, node, 'setup-record');
      const refs = new Map<string, SetupReference>();
      for (const [name, member] of members) {
        if (ts.isMethodDeclaration(member)) break;
        const ref = this.reference(memberValue(source, member, 'setup-record'));
        if (!ref || ref.kind === 'capture') break;
        refs.set(name, ref);
      }
      if (refs.size && refs.size === members.size)
        return { site: node, value: { kind: 'props', members: refs } };
    }
    const fn = sourceFunction(source, node);
    if (fn) return { site: expression, value: { kind: 'function', fn } };
    const member = memberAccess(node);
    if (member && ts.isCallExpression(operand(member.object))) {
      const base = this.setupResult(member.object, false).value;
      const value = part(base ?? undefined, member.key);
      if (!value)
        return source.missing(
          node,
          'setup-member',
          'This call result needs its member access lowered with the original receiver.'
        );
      return { site: node, value };
    }
    if (ts.isCallExpression(node)) {
      const declared = this.setupOperation(node, local);
      if (declared !== undefined) return { site: node, value: declared };
      const link = linkedType(source, node);
      if (link && source.intrinsic(node.expression, linkedFactory[link])) {
        return source.missing(
          node,
          'setup-link-lifetime',
          `Creating a ${link} in setup needs an instance-owned identity in the compiled unit.`
        );
      }
      const passesDeclaration = node.arguments.some((arg) => {
        const value = this.reference(arg);
        return value !== undefined && value.kind !== 'capture';
      });
      // A helper that forwards this setup capability can create declarations of its own. Ordinary
      // value-producing calls in a capture retain their behavior CFG and instance-time evaluation.
      if (viewResult || passesDeclaration || link) {
        const helper = this.functionValue(node.expression);
        if (!helper)
          return source.missing(
            node.expression,
            'setup-helper',
            'The setup helper needs a resolved authored body for this capability transfer.'
          );
        return this.forwardSetup(node, helper, viewResult);
      }
    } else if (!viewResult) {
      const type = linkedType(source, node);
      if (type) return { site: expression, value: { kind: 'link', type, origin: node } };
    }
    if (viewResult)
      return source.missing(
        expression,
        'setup-view',
        'The setup result needs a resolved returned renderer function.'
      );
    if (local && !ts.isIdentifier(local))
      return source.missing(
        local,
        'setup-capture',
        'This capture needs destructuring and an owned environment.'
      );
    const name = local?.text ?? 'setup value';
    const type = source.data.type(node);
    const binding = source.binding(local ?? expression, 'capture', name, type);
    const init = source.binding(expression, 'capture-initializer', name, type);
    this.behaviors.expression(init, 'init', expression, undefined);
    this.fields.push({ kind: 'capture', binding, init: init.id });
    return { site: expression, value: { kind: 'capture', binding } };
  }

  private setupLocal(declaration: ts.VariableDeclaration): void {
    if (!declaration.initializer)
      return this.source.missing(
        declaration,
        'setup-binding',
        'The setup binding needs a proved initializer.'
      );
    const result = this.setupResult(declaration.initializer, false, declaration.name);
    if (!result.value)
      return this.source.missing(
        result.site,
        'setup-operation-result',
        'Binding the result of this registration needs a represented value.'
      );
    this.bind(declaration.name, result.value);
  }

  /** undefined is an ordinary call; null is a reached, represented setup operation without a handle. */
  private setupOperation(
    call: ts.CallExpression,
    local?: ts.BindingName
  ): SetupReference | null | undefined {
    const source = this.source;
    const unsubscribe = this.reference(call.expression);
    if (unsubscribe?.kind === 'unsubscribe-parts') {
      argumentsIn(source, call, 0, 0, 'unsubscribe-parts');
      unsubscribe.cancel();
      return null;
    }
    if (source.intrinsic(call.expression, 'asFocusScope'))
      return this.viewDeclaration(call, 'focusScope');
    if (linkedType(source, call.expression) === 'AsHook') return this.asHook(call);
    for (const trait of ['asFocusable', 'asAccessible', 'asTrigger', 'asControlLabel'] as const) {
      if (source.intrinsic(call.expression, trait)) return this.trait(call, trait);
    }
    const member = memberAccess(call.expression);
    if (!member) return undefined;
    const receiver = operand(member.object);
    const owner = ts.isCallExpression(receiver)
      ? this.setupOperation(receiver)
      : this.reference(receiver);
    if (owner && owner === this.focusHandles && source.method(call, 'Focusable', 'configure')) {
      const disabled = objectMembers(source, call.arguments[0]!, 'focus-options', ['disabled']).get(
        'disabled'
      );
      if (!disabled)
        return source.invalid(
          call,
          'PUI_FOCUS_CONFIG',
          'Focus configuration requires an eligibility input.'
        );
      this.traits.focus = {
        ...this.traits.focus!,
        disabled: this.traitRead(
          memberValue(source, disabled, 'disabled'),
          'focusDisabled',
          'bool'
        ),
      };
      return null;
    }
    if (owner?.kind !== 'owner') {
      const signature = source.checker.getResolvedSignature(call)?.declaration;
      if (
        signature &&
        ts.isMethodSignature(signature) &&
        ts.isInterfaceDeclaration(signature.parent) &&
        source.method(call, signature.parent.name.text, member.key)
      ) {
        return source.missing(
          member.object,
          'setup-operation-origin',
          `The receiver of ${member.key} has no established setup capability in this scope.`
        );
      }
      return undefined;
    }
    if (!source.method(call, owner.owner, member.key)) {
      return source.missing(
        call.expression,
        'setup-operation-origin',
        'The method needs a checked declaration belonging to the bound setup capability.'
      );
    }
    switch (owner.owner) {
      case 'ViewDefinition':
        return this.viewDeclaration(call, member.key as PresentationKind);
      case 'NativeDefinition':
        return this.nativeDeclaration(call, member.key);
      case 'AnatomyDefinition': {
        if (member.key === 'claim') {
          argumentsIn(source, call, 2, 2, 'anatomy-claim');
          const role = objectMembers(source, call.arguments[1]!, 'anatomy-claim', ['role']).get(
            'role'
          );
          if (!role) return source.invalid(call, 'PUI_ANATOMY_ROLE', 'Claim a declared role.');
          this.anatomy.claims.push({
            ...this.anatomy.role(call.arguments[0]!, memberValue(source, role, 'anatomy-role')),
            source: source.span(call),
          });
          return null;
        }
        if (member.key === 'subscribeParts') {
          argumentsIn(source, call, 3, 3, 'anatomy-subscription');
          const target = this.anatomy.role(call.arguments[0]!, call.arguments[1]!);
          const callback = call.arguments[2]!;
          const fn = this.functionValue(callback);
          let entry: string;
          if (fn) {
            const binding = source.binding(call, 'parts-subscription', 'onPartsChanged', 'unit');
            const params =
              fn.parameters.length > 1
                ? [source.data.part('parts', target.family, target.role, callback)]
                : [];
            this.deferCallback(() => this.behaviors.callback(binding, 'action', fn, true, params));
            entry = binding.id;
          } else entry = this.callbackAction(callback, true);
          const sub = { ...target, fn: entry, source: source.span(call) };
          this.anatomy.subscriptions.push(sub);
          return {
            kind: 'unsubscribe-parts',
            cancel: () => {
              const i = this.anatomy.subscriptions.indexOf(sub);
              if (i >= 0) this.anatomy.subscriptions.splice(i, 1);
            },
          };
        }
        break;
      }
      case 'Accessible':
        return this.accessible(call, member.key);
      case 'ControlLabel':
        return this.controlLabel(call, member.key);
      case 'Definition':
        if (member.key === 'rule') return this.rule(call);
        if (member.key === 'observe') return this.observe(call);
        if (member.key === 'derive' || member.key === 'action' || member.key === 'task')
          return this.behaviorDeclaration(call, member.key);
        break;
      case 'PropsDefinition':
        if (member.key === 'define') return this.propDeclaration(call);
        break;
      case 'StateDefinition':
        if (member.key === 'define') return this.stateDeclaration(call);
        break;
      case 'ExposeDefinition':
        if (member.key === 'method') {
          argumentsIn(source, call, 2, 2, 'focus-command');
          const name = sourceName(source, call.arguments[0]!, 'public-name');
          const command = this.setupResult(call.arguments[1]!, false).value;
          if (command?.kind === 'file-reset' && this.nativeControl?.kind === 'file-picker') {
            if (this.nativeControl.reset)
              return source.invalid(call, 'PUI_NATIVE_RESET', 'Expose the picker reset once.');
            this.declarePublic('action', name, call);
            this.nativeControl = { ...this.nativeControl, reset: name };
            return null;
          }
          if (command?.kind !== 'focus-command' || !this.traits.focus)
            return source.invalid(
              call,
              'PUI_FOCUS_COMMAND',
              'Expose the focus command of this component.'
            );
          if (this.traits.focus.command)
            return source.missing(
              call,
              'focus-command-alias',
              'Multiple public aliases require target command alias lowering.'
            );
          this.declarePublic('action', name, call);
          this.traits.focus = { ...this.traits.focus, command: name };
          return null;
        }
        if (member.key === 'event') return this.eventDeclaration(call);
        if (member.key === 'controlled') return this.controlledExposure(call);
        if (member.key === 'action' || member.key === 'state')
          return this.exposure(call, member.key);
        break;
      case 'EventDefinition':
        if (member.key === 'on' || member.key === 'onGlobal')
          return this.connection(call, member.key === 'onGlobal');
        break;
      case 'ContextDefinition':
        if (member.key === 'consume' || member.key === 'provide')
          return this.contextDeclaration(call, member.key, local);
        break;
      case 'LifecycleDefinition':
        if (member.key === 'onCreated' || member.key === 'onUnmounted') {
          const created = member.key === 'onCreated';
          argumentsIn(source, call, 1, 1, created ? 'lifecycle-created' : 'lifecycle-unmounted');
          (created ? this.created : this.unmounted).push(
            this.callbackAction(call.arguments[0]!, !created)
          );
          return null;
        }
        break;
      case 'MetaDefinition':
        if (member.key === 'preference') return this.preference(call);
        break;
    }
    return source.missing(
      call,
      'setup-operation',
      `The checked ${owner.owner}.${member.key} operation has no declaration lowering yet.`
    );
  }

  private asHook(call: ts.CallExpression): SetupReference | null {
    const source = this.source;
    argumentsIn(source, call, 0, 0, 'as-hook');
    const origin = source.modules.allocation(
      this.linkOrigin(call.expression, 'AsHook'),
      'defineAsHook',
      undefined,
      this.scope.allocation.scope
    );
    const previous = this.hookResults.get(origin);
    if (previous) return previous.value;
    const previousScope = this.scope;
    this.scope = setupScope(origin);
    const meta = objectMembers(source, origin.call.arguments[0]!, 'as-hook', ['name', 'setup']);
    const label = meta.get('name');
    const setup = meta.get('setup');
    if (!label || !setup)
      return source.invalid(origin.call, 'PUI_AS_HOOK', 'A hook needs its name and setup.');
    const name = sourceName(source, memberValue(source, label, 'as-hook'), 'as-hook');
    if (
      this.hookNames.has(name) ||
      ['as-focusable', 'as-accessible', 'as-trigger', 'as-control-label'].includes(name)
    )
      return source.invalid(call, 'PUI_AS_HOOK_IDENTITY', `Conflicting hook identity ${name}.`);
    this.hookNames.set(name, origin.call);
    const fn = this.propertyFunction(setup, 'as-hook');
    const result = this.setupFrame(
      fn,
      fn.parameters.length ? [{ kind: 'owner', owner: 'Definition' }] : [],
      call,
      false
    );
    this.scope = previousScope;
    this.hookResults.set(origin, result);
    return result.value;
  }

  private viewDeclaration(call: ts.CallExpression, kind: PresentationKind): null {
    const source = this.source;
    argumentsIn(source, call, 1, 1, 'view-declaration');
    const schema = presentationOps[kind];
    if (this.presentation.some((op) => op.kind === kind))
      return source.invalid(call, 'PUI_VIEW_OWNER', `Declare one ${kind} binding per owner.`);
    if (kind === 'material') return this.materialViewDeclaration(call);
    const members = objectMembers(source, call.arguments[0]!, 'view-declaration', [
      ...Object.keys(schema.inputs),
      ...(kind === 'boundary'
        ? ['onDismiss']
        : ['overlay', 'focusScope'].includes(kind)
          ? []
          : ['onSample']),
      ...(kind === 'overlay' ? ['family', 'trigger', 'anchor'] : []),
      ...Object.keys(presentationPolicies[kind] ?? {}),
      ...(schema.modes.length ? ['mode'] : []),
    ]);
    const inputs = [];
    let callback: string | undefined;
    let mode: string | undefined = schema.modes[0];
    const policies: Record<string, string> = {};
    const regions: { family?: string; anchor?: string; trigger?: string } = {};
    const family = members.get('family');
    for (const [name, item] of members) {
      const node = memberValue(source, item, name);
      if (name === 'family') continue;
      if (name === 'trigger' || name === 'anchor') {
        if (!family)
          return source.invalid(
            node,
            'PUI_OVERLAY_REGION',
            'A region needs a claimed anatomy family.'
          );
        const target = this.anatomy.role(memberValue(source, family, 'family'), node);
        regions.family = target.family;
        regions[name] = target.role;
      } else if (Object.hasOwn(presentationPolicies[kind] ?? {}, name)) {
        const value = sourceName(source, node, name);
        if (!presentationPolicies[kind]![name]!.includes(value))
          return source.invalid(node, 'PUI_VIEW_POLICY', `Unknown ${name} policy.`);
        policies[name] = value;
      } else if (name === 'mode') {
        mode = sourceName(source, node, name);
        if (!(schema.modes as readonly string[]).includes(mode))
          return source.invalid(node, 'PUI_VIEW_MODE', 'Unknown view mode.');
      } else if (name === 'onSample' || name === 'onDismiss') {
        const action = this.setupResult(node, false).value;
        if (action?.kind !== 'action')
          return source.invalid(node, 'PUI_VIEW_CALLBACK', 'Bind an action of the view owner.');
        callback = action.binding.id;
      } else {
        const domain = (schema.inputs as Record<string, 'number' | 'bool' | 'text' | 'text-list'>)[
          name
        ]!;
        const ref = this.reference(node);
        const type = domain === 'text-list' && ref && 'binding' in ref ? ref.binding.type : domain;
        if (
          type === 'text-list' ||
          (domain === 'text-list' && source.data.get(type)?.kind !== 'text-list')
        )
          return source.invalid(node, 'PUI_VIEW_KEYS', 'Window keys require a readonly text list.');
        inputs.push({
          name,
          fn: this.traitRead(node, `view_${kind}_${name}`, type),
          source: source.span(item),
        });
      }
    }
    if (family && !regions.family)
      return source.invalid(family, 'PUI_OVERLAY_REGION', 'Declare a trigger or anchor role.');
    this.presentation.push({
      ...(Object.keys(policies).length && { policies }),
      ...(regions.family && { regions: { ...regions, family: regions.family } }),
      kind,
      inputs,
      source: source.span(call),
      ...(mode && { mode }),
      ...(callback && { callback }),
    });
    return null;
  }

  private materialViewDeclaration(call: ts.CallExpression): null {
    const source = this.source;
    const members = constantMembers(source, call.arguments[0]!, 'view-declaration', [
      'source',
      'paintReservation',
      'onSample',
    ]);
    const sourceMember = members.get('source');
    if (!sourceMember)
      return source.invalid(call, 'PUI_MATERIAL_SLOT', 'Material declaration requires a source.');
    const materialSource = parseMaterialSource(
      source,
      memberValue(source, sourceMember, 'material-source')
    );
    let paintReservation: MaterialSlotIR['paintReservation'];
    const reservationMember = members.get('paintReservation');
    if (reservationMember) {
      const lit = sourceLiteral(
        source,
        memberValue(source, reservationMember, 'material-reservation')
      );
      if (lit?.kind !== 'text' || lit.value !== 'required')
        return source.invalid(
          reservationMember,
          'PUI_MATERIAL_SLOT',
          'Material paintReservation must be required.'
        );
      paintReservation = 'required';
    }
    let callback: string | undefined;
    const sampleMember = members.get('onSample');
    if (sampleMember) {
      const action = this.setupResult(memberValue(source, sampleMember, 'onSample'), false).value;
      if (action?.kind !== 'action')
        return source.invalid(
          sampleMember,
          'PUI_VIEW_CALLBACK',
          'Bind an action of the view owner.'
        );
      callback = action.binding.id;
    }
    const material: MaterialSlotIR = {
      version: 2,
      shape: { kind: 'rounded-rect', geometry: 'style' },
      source: materialSource,
      fallback: { fill: 'style', foreground: 'style' },
      ...(paintReservation && { paintReservation }),
    };
    this.presentation.push({
      kind: 'material',
      inputs: [],
      material,
      source: source.span(call),
      ...(callback && { callback }),
    });
    return null;
  }

  private nativeDeclaration(call: ts.CallExpression, method: string): SetupReference | null {
    const source = this.source;
    const methods: Record<string, NativeKind> = {
      textControl: 'text-control',
      imageView: 'image-view',
      filePicker: 'file-picker',
    };
    const kind = methods[method]!;
    if (this.nativeControl)
      return source.invalid(
        call,
        'PUI_NATIVE_OWNER',
        'A native control owns one editing, image or picker surface.'
      );
    argumentsIn(source, call, 1, 1, 'native-control');
    const schema = nativeControls[kind];
    const members = objectMembers(source, call.arguments[0]!, 'native-control', [
      ...Object.keys(schema.inputs),
      schema.callback,
      ...(kind === 'text-control' ? ['lineMode'] : []),
    ]);
    const inputs = [];
    let lineMode: NativeControl['lineMode'];
    let callback: string | undefined;
    for (const [name, member] of members) {
      const node = memberValue(source, member, name);
      if (name === 'lineMode') {
        const mode = sourceName(source, node, name);
        if (mode !== 'single' && mode !== 'multiline')
          return source.invalid(node, 'PUI_NATIVE_MODE', 'Select single or multiline text.');
        lineMode = mode;
      } else if (name === schema.callback) {
        const ref = this.setupResult(node, false).value;
        if (ref?.kind !== 'action')
          return source.invalid(
            node,
            'PUI_NATIVE_CALLBACK',
            'Bind an action declared by this owner.'
          );
        callback = ref.binding.id;
      } else {
        const domain = schema.inputs[name as keyof typeof schema.inputs] as
          | 'text'
          | 'number'
          | 'bool'
          | 'optional-text';
        const type = domain === 'optional-text' ? source.data.presence('text', node) : domain;
        inputs.push({
          name,
          fn: this.traitRead(node, `native_${name}`, type),
          source: source.span(member),
        });
      }
    }
    this.nativeControl = {
      kind,
      inputs,
      source: source.span(call),
      ...(lineMode && { lineMode }),
      ...(callback && { callback }),
    };
    return kind === 'file-picker'
      ? { kind: 'props', members: new Map([['reset', { kind: 'file-reset' }]]) }
      : null;
  }

  private traitRead(node: ts.Expression, role: string, type: ValueType): string {
    const ref = this.reference(node);
    const binding = this.source.binding(node, role, role, type);
    if (
      ref &&
      (ref.kind === 'state' ||
        ref.kind === 'prop' ||
        ref.kind === 'derive' ||
        ref.kind === 'context')
    ) {
      if (ref.binding.type !== type)
        return this.source.invalid(node, 'PUI_TRAIT_TYPE', `Expected ${type}.`);
      return this.behaviors.read(binding, ref);
    }
    return this.behaviors.expression(binding, 'pure', node, undefined);
  }

  private trait(
    call: ts.CallExpression,
    kind: 'asFocusable' | 'asAccessible' | 'asTrigger' | 'asControlLabel'
  ): SetupReference | null {
    const source = this.source;
    const at = source.span(call);
    argumentsIn(source, call, 0, 0, kind);
    if (kind === 'asTrigger') {
      this.traits.trigger ??= { source: at };
      return null;
    }
    if (kind === 'asAccessible') {
      this.traits.accessible ??= { source: at };
      return { kind: 'owner', owner: 'Accessible' };
    }
    if (kind === 'asControlLabel') return { kind: 'owner', owner: 'ControlLabel' };
    if (this.focusHandles) return this.focusHandles;
    const field = (name: string) => source.binding(call, `focus-${name}`, name, 'bool');
    const focused = field('focused');
    const focusVisible = field('focusVisible');
    const facts = [focused, focusVisible];
    const init = field('initialFocus');
    const publish = source.binding(call, 'focus-publication', 'publishFocus', 'unit');
    const params = facts.map((fact) => field(`next${fact.name}`));
    this.fields.push(
      ...facts.map((binding) => ({ kind: 'state' as const, binding, init: init.id }))
    );
    this.hostBehaviors.push(
      {
        binding: init,
        phase: 'init',
        params: [],
        dependencies: [],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'bool', value: false }, source: at },
          },
        ],
      },
      {
        binding: publish,
        phase: 'action',
        params,
        dependencies: [],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: facts.map((fact, i) => ({
              kind: 'write',
              target: fact.id,
              value: { kind: 'local', id: params[i]!.id },
              source: at,
            })),
            end: { kind: 'return', source: at },
          },
        ],
      }
    );
    this.traits.focus = {
      source: at,
      focused: focused.id,
      focusVisible: focusVisible.id,
      publish: publish.id,
    };
    const members = new Map<string, SetupReference>(
      facts.map((binding) => [binding.name, { kind: 'state', binding }])
    );
    members.set('focusSelf', { kind: 'focus-command' });
    return (this.focusHandles = { kind: 'props', members });
  }

  private accessible(call: ts.CallExpression, key: string): null {
    const source = this.source;
    const argument = call.arguments[0]!;
    const trait = this.traits.accessible!;
    switch (key) {
      case 'role':
        this.traits.accessible = { ...trait, role: sourceName(source, argument, key) };
        break;
      case 'name':
        this.traits.accessible = {
          ...trait,
          name: this.traitRead(argument, 'accessibleName', 'text'),
        };
        break;
      case 'nameFromContent': {
        const { name: _, ...content } = trait;
        this.traits.accessible = content;
        break;
      }
      case 'state': {
        const state = sourceName(source, argument, key);
        if (state !== 'disabled' && state !== 'pressed')
          return source.missing(
            argument,
            'accessible-state',
            `Missing accessibility state ${state}.`
          );
        this.traits.accessible = {
          ...trait,
          [state]: this.traitRead(call.arguments[1]!, `accessible${state}`, 'bool'),
        };
        break;
      }
      case 'action':
        this.traits.accessible = {
          ...trait,
          activate: this.callbackAction(call.arguments[1]!, true),
        };
        break;
      default:
        return source.missing(call, 'accessible', `Missing accessible declaration ${key}.`);
    }
    return null;
  }

  private controlLabel(call: ts.CallExpression, kind: string): null {
    const source = this.source;
    if (this.traits.controlLabel)
      return source.invalid(
        call,
        'PUI_LABEL_OWNER',
        'Declare one label participant per component.'
      );
    if (kind === 'target')
      this.traits.controlLabel = {
        kind,
        activate: this.callbackAction(call.arguments[0]!, true),
        source: source.span(call),
      };
    else {
      const options = objectMembers(source, call.arguments[0]!, 'control-label', [
        'naming',
        'activation',
      ]);
      const flag = (key: string) => {
        const item = options.get(key);
        const value = item && sourceLiteral(source, memberValue(source, item, key));
        if (value?.kind !== 'bool')
          return source.missing(call, 'label-options', `The label needs its finite ${key} option.`);
        return value.value;
      };
      this.traits.controlLabel = {
        kind: 'label',
        naming: flag('naming'),
        activation: flag('activation'),
        source: source.span(call),
      };
    }
    return null;
  }

  private preference(call: ts.CallExpression): Readable {
    const source = this.source;
    const at = source.span(call);
    argumentsIn(source, call, 1, 1, 'meta-preference');
    const keyNode = call.arguments[0]!;
    const rawKey = sourceLiteral(source, keyNode);
    if (rawKey?.kind !== 'text' || !(PREFERENCE_KEYS as readonly string[]).includes(rawKey.value))
      return source.invalid(keyNode, 'PUI_PREFERENCE_KEY', 'Unknown preference key.');
    const key = rawKey.value as PreferenceKey;
    const existing = this.preferences.get(key);
    if (existing) return { kind: 'state', binding: existing.binding };
    if (!this.preferenceInit) {
      const init = source.binding(call, 'preference-init', 'initialPreference', 'text');
      this.hostBehaviors.push({
        binding: init,
        phase: 'init',
        params: [],
        dependencies: [],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'text', value: 'unknown' }, source: at },
          },
        ],
      });
      this.preferenceInit = init;
    }
    const binding = source.binding(
      call,
      'preference-fact',
      `pref_${key.slice('preference.'.length)}`,
      'text'
    );
    this.fields.push({ kind: 'state', binding, init: this.preferenceInit.id });
    this.preferences.set(key, { binding, source: at, call });
    return { kind: 'state', binding };
  }

  private rule(call: ts.CallExpression): null {
    const source = this.source;
    const options = objectMembers(source, call.arguments[0]!, 'style-rule', [
      'when',
      'style',
      'material',
    ]);
    const predicate = options.get('when');
    const output = options.get('style');
    const material = options.get('material');
    if (!predicate || Boolean(output) === Boolean(material))
      return source.invalid(
        call,
        'PUI_STYLE_RULE',
        'Declare a boolean predicate and either a token contribution or a material candidate.'
      );
    const when = source.binding(predicate, 'rule-when', 'ruleMatches', 'bool');
    const fn = this.propertyFunction(predicate, 'rule-predicate');
    this.deferCallback(() => this.behaviors.callback(when, 'pure', fn, true));
    if (output) {
      const style = this.traitRead(
        memberValue(source, output, 'rule-style'),
        'ruleStyle',
        'tokens'
      );
      this.rules.push({ when: when.id, style, source: source.span(call) });
      return null;
    }
    const candidate = parseMaterialCandidate(
      source,
      memberValue(source, material!, 'rule-material')
    );
    this.firstMaterialRuleCall ??= call;
    this.materialRules.push({ when: when.id, candidate, source: source.span(call) });
    return null;
  }

  private propDeclaration(call: ts.CallExpression): SetupReference {
    const source = this.source;
    argumentsIn(source, call, 1, 1, 'prop-schema');
    const handles = source.checker.getTypeAtLocation(call);
    if (
      !(handles.flags & ts.TypeFlags.Object) ||
      source.checker.getIndexInfosOfType(handles).length
    ) {
      return source.missing(
        call.arguments[0]!,
        'prop-schema-domain',
        'The resolved schema needs a concrete record with a closed set of prop handles.'
      );
    }
    const members = new Map<string, Readable>();
    for (const [name, member] of objectMembers(source, call.arguments[0]!, 'prop-schema')) {
      this.declarePublic('prop', name, member.name);
      const schema = objectMembers(
        source,
        memberValue(source, member, 'prop-schema'),
        'prop-field',
        ['type', 'default', 'optional', 'controlMode', 'options']
      );
      const typeMember = schema.get('type');
      if (!typeMember)
        return source.missing(member, 'prop-type', 'The prop needs its declared value domain.');
      const typeNode = memberValue(source, typeMember, 'prop-type');
      const schemaType = sourceName(source, typeNode, 'prop-type');
      let options: string[] | undefined;
      let scalar: ValueType;
      if (schemaType !== 'enum' && schema.has('options'))
        return source.invalid(member, 'PUI_ENUM_OPTIONS', 'Only an enum input declares options.');
      switch (schemaType) {
        case 'enum': {
          const field = schema.get('options');
          const expression = field && memberValue(source, field, 'enum-options');
          const array =
            expression && source.modules.dataLiteral(source.captured?.(expression) ?? expression);
          if (!array || !ts.isArrayLiteralExpression(array) || !array.elements.length)
            return source.invalid(
              member,
              'PUI_ENUM_OPTIONS',
              'An enum input needs a nonempty constant list of text options.'
            );
          options = array.elements.map((item) => {
            const value = sourceLiteral(source, item);
            if (value?.kind !== 'text')
              return source.invalid(
                item,
                'PUI_ENUM_OPTIONS',
                'Enum options must be constant text.'
              );
            return value.value;
          });
          if (new Set(options).size !== options.length)
            return source.invalid(field!, 'PUI_ENUM_OPTIONS', 'Each enum option must be distinct.');
          scalar = 'text';
          break;
        }
        case 'string-list': {
          const property = handles.getProperty(name)!;
          const [payload] = this.handleArguments(
            source.checker.getTypeOfSymbolAtLocation(property, call),
            member,
            'PropHandle'
          );
          scalar = source.data.type(member, payload);
          break;
        }
        case 'boolean':
          scalar = 'bool';
          break;
        case 'number':
          scalar = 'number';
          break;
        case 'string':
          scalar = 'text';
          break;
        default:
          return source.missing(
            typeNode,
            'prop-type',
            `The prop domain ${JSON.stringify(schemaType)} needs a receiving value representation.`
          );
      }
      let optional = false;
      const presence = schema.get('optional');
      if (presence) {
        const flag = sourceLiteral(source, memberValue(source, presence, 'prop-presence'));
        if (flag?.kind !== 'bool')
          return source.missing(
            presence,
            'prop-presence',
            'The input schema needs the resolved boolean value of optional.'
          );
        optional = flag.value;
      }
      let controlMode: InputBinding['controlMode'];
      const control = schema.get('controlMode');
      if (control) {
        const policy = sourceLiteral(source, memberValue(source, control, 'prop-control-mode'));
        if (
          policy?.kind !== 'text' ||
          (policy.value !== 'fixed-instance' && policy.value !== 'dynamic')
        ) {
          return source.missing(
            control,
            'prop-control-mode',
            'The declared input control policy needs its permitted presence transitions represented.'
          );
        }
        if (!optional)
          return source.invalid(
            control,
            'PUI_PROP_CONTROL_PRESENCE',
            'A controlled input requires an optional input whose presence selects its initial mode.'
          );
        controlMode = policy.value;
      }
      const domain = optional ? source.data.presence(scalar, member) : scalar;
      const property = handles.getProperty(name);
      if (!property)
        return source.missing(
          member.name,
          'prop-schema-domain',
          'The resolved schema result has no handle for this authored prop.'
        );
      const [payload] = this.handleArguments(
        source.checker.getTypeOfSymbolAtLocation(property, call),
        member,
        'PropHandle'
      );
      const alternatives = payload!.isUnion() ? payload!.types : [payload!];
      const checked =
        options && alternatives.every((t) => t.isStringLiteral() && options!.includes(t.value))
          ? 'text'
          : source.data.type(member, payload!);
      if (domain !== checked)
        return source.missing(
          member,
          'prop-schema-domain',
          'The authored prop domain and the checked handle payload need the same value and presence type.'
        );
      const binding = source.binding(member, 'prop', name, domain);
      let input: InputBinding = controlMode ? { ...binding, controlMode } : binding;
      if (options) input = { ...input, options };
      const fallback = schema.get('default');
      if (fallback) {
        if (optional)
          return source.invalid(
            fallback,
            'PUI_OPTIONAL_PROP_DEFAULT',
            'An optional input preserves omission and cannot declare a schema default.'
          );
        const valueNode = memberValue(source, fallback, 'prop-default');
        const literal = sourceLiteral(source, valueNode);
        if (!literal)
          return source.missing(
            valueNode,
            'prop-default',
            'This default needs its checked computation represented in the prop schema.'
          );
        if (literal.kind !== scalar)
          return source.invalid(
            valueNode,
            'PUI_PROP_DEFAULT_TYPE',
            `The ${name} default has domain ${literal.kind}; its schema declares ${scalar}.`
          );
        if (options && (literal.kind !== 'text' || !options.includes(literal.value)))
          return source.invalid(
            valueNode,
            'PUI_ENUM_DEFAULT',
            'The default must belong to the enum options.'
          );
        input = { ...input, default: literal };
      }
      this.props.push(input);
      members.set(name, { kind: 'prop', binding });
    }
    if (handles.getProperties().some((property) => !members.has(property.name))) {
      return source.missing(
        call.arguments[0]!,
        'prop-schema-domain',
        'The resolved schema declares a prop without a corresponding authored field.'
      );
    }
    return { kind: 'props', members };
  }

  /** The trusted declaration returns a handle parameterized by its value. An explicit or inferred widened
   * state/event domain cannot be reconstructed from the narrower first value used in an initializer. */
  private handleArguments(
    type: ts.Type,
    node: ts.Node,
    expected: HandleExport
  ): readonly ts.Type[] {
    const source = this.source;
    if (
      type.flags & ts.TypeFlags.Object &&
      (type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference
    ) {
      const handle = type as ts.TypeReference;
      const declared = handle.target
        .getSymbol()
        ?.declarations?.some(
          (decl) => ts.isInterfaceDeclaration(decl) && source.intrinsic(decl.name, expected)
        );
      if (!declared)
        return source.missing(
          node,
          'handle-origin',
          `The operation needs the resolved authoring ${expected} declaration.`
        );
      // An authored alias can rearrange its own type arguments. The handle target's instantiated arguments
      // are authoritative even when the call was written with explicit source type arguments.
      const args = source.checker.getTypeArguments(handle);
      if (args.length === (expected === 'ActionHandle' || expected === 'TaskHandle' ? 2 : 1))
        return args;
    }
    return source.missing(
      node,
      'handle-value-type',
      'The checked handle needs its concrete payload domain in the receiving IR.'
    );
  }

  private declaredHandle(call: ts.CallExpression, expected: HandleExport): readonly ts.Type[] {
    const source = this.source;
    const signature = source.checker.getResolvedSignature(call);
    if (!signature)
      return source.missing(
        call,
        'handle-value-type',
        'The handle declaration needs a resolved source signature.'
      );
    return this.handleArguments(source.checker.getReturnTypeOfSignature(signature), call, expected);
  }

  private handleType(
    call: ts.CallExpression,
    expected: 'StateHandle' | 'DerivedHandle' | 'EventHandle' | 'ConsumedContext'
  ): ValueType {
    const [payload] = this.declaredHandle(call, expected);
    return this.source.data.type(call.typeArguments?.[0] ?? call, payload!);
  }

  private operationParameters(
    kind: 'action' | 'task',
    call: ts.CallExpression,
    callback: SourceFunction,
    args: ts.Type,
    binding: Binding
  ): readonly ValueType[] {
    const source = this.source;
    const origin = call.typeArguments?.[0] ?? call.arguments[call.arguments.length - 1]!;
    if (!source.checker.isTupleType(args))
      return source.missing(
        origin,
        `${kind}-arguments`,
        `The ${kind} handle needs a finite typed argument tuple.`
      );
    const tuple = args as ts.TupleTypeReference;
    if (tuple.target.elementFlags.some((flag) => flag !== ts.ElementFlags.Required)) {
      return source.missing(
        origin,
        `${kind}-arguments`,
        `Optional, rest or variadic ${kind} arguments need their own dispatch representation.`
      );
    }
    const elements = source.checker.getTypeArguments(tuple);
    const actual = callback.parameters.slice(1);
    if (actual.length > elements.length)
      return source.missing(
        actual[elements.length]!,
        `${kind}-arguments`,
        `This callback parameter has no supplied argument in the declared ${kind} tuple.`
      );
    const params: ValueType[] = [];
    const unused: Binding[] = [];
    for (const [index, element] of elements.entries()) {
      const named = tuple.target.labeledElementDeclarations?.[index];
      const node =
        named ?? (ts.isTupleTypeNode(origin) ? origin.elements[index] : undefined) ?? origin;
      const type = source.data.type(node, element);
      params.push(type);
      const parameter = actual[index];
      if (parameter) {
        const accepted = source.data.type(parameter, source.checker.getTypeAtLocation(parameter));
        if (
          accepted !== type &&
          !(accepted === 'text' && source.data.get(type)?.kind === 'text-literal')
        ) {
          return source.missing(
            parameter,
            `${kind}-parameter-domain`,
            `The callback argument needs a represented conversion from the declared ${kind} domain ${type} to ${accepted}.`
          );
        }
      } else {
        // The native dispatch still accepts every declared argument when the callback ignores trailing values.
        const name = named && ts.isIdentifier(named.name) ? named.name.text : `arg${index + 1}`;
        unused.push(
          source.binding(node, JSON.stringify([`${kind}-parameter`, binding.id, index]), name, type)
        );
      }
    }
    if (unused.length) this.ignoredParameters.set(binding.id, unused);
    return params;
  }

  private contextDeclaration(
    call: ts.CallExpression,
    operation: 'consume' | 'provide',
    local?: ts.BindingName
  ): Readable | null {
    const source = this.source;
    const arity = operation === 'consume' ? 1 : 2;
    argumentsIn(source, call, arity, arity, 'context-declaration');
    const key = this.links.resolveKey(this.linkOrigin(call.arguments[0]!, 'ContextKey'), (node) =>
      this.frameLink(node)
    ).binding;
    if (operation === 'consume') {
      const type = this.handleType(call, 'ConsumedContext');
      if (type !== key.type) {
        return source.missing(
          call,
          'context-read-domain',
          'The checked consumed handle and its resolved nominal key need the same payload domain.'
        );
      }
      const name = local && ts.isIdentifier(local) ? local.text : key.name;
      const binding = source.binding(call, 'context-read', name, type);
      this.consumes.push({ key: key.id, binding });
      return { kind: 'context', binding };
    }
    if (this.provides.some((provider) => provider.key === key.id)) {
      return source.missing(
        call,
        'context-provider-order',
        'Providing the same nominal key twice on this owner needs an ordered provider declaration.'
      );
    }
    const argument = call.arguments[1]!;
    const project = checkedFunction(
      source,
      this.functionValue(argument) ?? argument,
      'context-provider'
    );
    if (project.parameters.length > 1) {
      return source.missing(
        project.parameters[1]!,
        'context-provider-parameters',
        'The provider projection receives only its pure read capability.'
      );
    }
    const binding = source.binding(call, 'context-provider', key.name, key.type);
    this.deferCallback(() => {
      this.behaviors.callback(binding, 'pure', project, true);
    });
    this.provides.push({ key: key.id, fn: binding.id, source: source.span(call) });
    return null;
  }

  private stateDeclaration(call: ts.CallExpression): Readable {
    const source = this.source;
    argumentsIn(source, call, 2, 2, 'state-declaration');
    const name = sourceName(source, call.arguments[0]!, 'state-name');
    const options = objectMembers(source, call.arguments[1]!, 'state-options', ['initialize']);
    const member = options.get('initialize');
    if (!member)
      return source.missing(
        call.arguments[1]!,
        'state-initializer',
        'The state location needs its per-instance initializer.'
      );
    const callback = this.propertyFunction(member, 'state-initializer');
    const type = this.handleType(call, 'StateHandle');
    const binding = source.binding(call, 'state', name, type);
    const init = source.binding(member, 'state-initializer', name, type);
    this.deferCallback(() => {
      this.behaviors.callback(init, 'init', callback, true);
    });
    this.fields.push({ kind: 'state', binding, init: init.id });
    return { kind: 'state', binding };
  }

  private taskPolicy(options: ts.Expression): TaskIR['policy'] {
    const source = this.source;
    const member = objectMembers(source, options, 'task-options', ['policy']).get('policy');
    if (!member)
      return source.missing(
        options,
        'task-policy',
        'The owned task needs its declared invocation policy.'
      );
    const value = memberValue(source, member, 'task-policy');
    const policy = sourceLiteral(source, value);
    if (
      policy?.kind === 'text' &&
      (policy.value === 'latest' || policy.value === 'parallel' || policy.value === 'serial')
    ) {
      return policy.value;
    }
    return source.missing(
      value,
      'task-policy',
      'The owned task needs a resolved scheduling policy with represented concurrency semantics.'
    );
  }

  private behaviorDeclaration(
    call: ts.CallExpression,
    kind: 'derive' | 'action' | 'task'
  ): Readable | Action | TaskReference {
    const source = this.source;
    const arity = kind === 'task' ? 3 : 2;
    argumentsIn(source, call, arity, arity, kind);
    const name = sourceName(source, call.arguments[0]!, `${kind}-name`);
    const argument = call.arguments[arity - 1]!;
    const callback = checkedFunction(
      source,
      this.functionValue(argument) ?? argument,
      `${kind}-callback`,
      kind === 'task' ? 'task' : 'synchronous'
    );
    if (kind === 'derive') {
      const binding = source.binding(call, kind, name, this.handleType(call, 'DerivedHandle'));
      this.deferCallback(() => {
        this.behaviors.callback(binding, 'pure', callback, true);
      });
      return { kind, binding };
    }
    const [args, outcome] = this.declaredHandle(
      call,
      kind === 'task' ? 'TaskHandle' : 'ActionHandle'
    );
    const type = source.data.type(call.typeArguments?.[1] ?? callback.type ?? callback, outcome!);
    const binding = source.binding(call, kind, name, type);
    const params = this.operationParameters(kind, call, callback, args!, binding);
    if (kind === 'task') {
      this.tasks.push({
        fn: binding.id,
        policy: this.taskPolicy(call.arguments[1]!),
        source: source.span(call),
      });
    }
    this.deferCallback(() => {
      this.behaviors.callback(binding, kind, callback, true, params);
    });
    return { kind, binding, params };
  }

  private eventDeclaration(call: ts.CallExpression): Signal {
    const source = this.source;
    argumentsIn(source, call, 1, 1, 'event-declaration');
    const name = sourceName(source, call.arguments[0]!, 'event-name');
    this.declarePublic('signal', name, call.arguments[0]!);
    const binding = source.binding(call, 'signal', name, this.handleType(call, 'EventHandle'));
    this.signals.push(binding);
    return { kind: 'signal', binding };
  }

  private exposure(call: ts.CallExpression, kind: 'action' | 'state'): null {
    const source = this.source;
    argumentsIn(source, call, 2, 2, 'public-exposure');
    const name = sourceName(source, call.arguments[0]!, 'public-name');
    this.declarePublic(kind === 'action' ? 'action' : 'projection', name, call.arguments[0]!);
    const target = call.arguments[1]!;
    const handle = this.setupResult(target, false).value;
    if (kind === 'action') {
      if (handle?.kind !== 'action')
        return source.missing(
          target,
          'public-action-origin',
          'The public action needs its resolved owned action declaration.'
        );
      this.actions.push({ name, fn: handle.binding.id });
    } else {
      if (
        !handle ||
        !(
          handle.kind === 'prop' ||
          handle.kind === 'state' ||
          handle.kind === 'derive' ||
          handle.kind === 'context'
        )
      ) {
        return source.missing(
          target,
          'public-state-origin',
          'The public projection needs a resolved readable handle from this setup.'
        );
      }
      const binding = source.binding(call, 'public-projection', name, handle.binding.type);
      this.projections.push({ name, fn: this.behaviors.read(binding, handle) });
    }
    return null;
  }

  private controlledExposure(call: ts.CallExpression): null {
    const source = this.source;
    argumentsIn(source, call, 2, 3, 'controlled-exposure');
    const propTarget = call.arguments[0]!;
    const prop = this.setupResult(propTarget, false).value;
    if (prop?.kind !== 'prop') {
      return source.missing(
        propTarget,
        'controlled-prop-origin',
        'The controlled pair needs an owned prop handle declared on this setup.'
      );
    }
    const presence = source.data.get(prop.binding.type);
    if (presence?.kind !== 'presence') {
      return source.invalid(
        propTarget,
        'PUI_CONTROLLED_PROP_PRESENCE',
        'A controlled prop-signal pair requires an optional prop whose presence selects external ownership.'
      );
    }
    const signalTarget = call.arguments[1]!;
    const signal = this.setupResult(signalTarget, false).value;
    if (signal?.kind !== 'signal') {
      return source.missing(
        signalTarget,
        'controlled-signal-origin',
        'The controlled pair needs a declared event handle from this setup.'
      );
    }
    if (signal.binding.type !== presence.value) {
      return source.invalid(
        call,
        'PUI_CONTROLLED_SIGNAL_TYPE',
        'The controlled request event payload must match the controlled prop value domain.'
      );
    }
    if (this.controlled.some((entry) => entry.prop === prop.binding.id)) {
      return source.invalid(
        propTarget,
        'PUI_DUPLICATE_CONTROLLED_PROP',
        `Prop ${JSON.stringify(prop.binding.name)} is already paired with a request event.`
      );
    }
    if (this.controlled.some((entry) => entry.signal === signal.binding.id)) {
      return source.invalid(
        signalTarget,
        'PUI_DUPLICATE_CONTROLLED_SIGNAL',
        `Event ${JSON.stringify(signal.binding.name)} is already paired with a controlled prop.`
      );
    }
    const index = this.props.findIndex((input) => input.id === prop.binding.id);
    const input = this.props[index]!;
    if (!input.controlMode) this.props[index] = { ...input, controlMode: 'fixed-instance' };
    const localArg = call.arguments[2];
    const local = localArg && this.setupResult(localArg, false).value;
    if (
      localArg &&
      (input.controlMode !== 'dynamic' ||
        local?.kind !== 'state' ||
        local.binding.type !== presence.value)
    )
      return source.invalid(
        localArg,
        'PUI_CONTROLLED_STATE',
        'A local ownership binding requires a dynamic input and a state of its payload type.'
      );
    if (local?.kind === 'state' && this.controlled.some((pair) => pair.local === local.binding.id))
      return source.invalid(
        localArg!,
        'PUI_CONTROLLED_STATE',
        'Only one input can supply this state.'
      );
    this.controlled.push({
      prop: prop.binding.id,
      signal: signal.binding.id,
      ...(local?.kind === 'state' && { local: local.binding.id }),
      source: source.span(call),
    });
    return null;
  }

  private connection(call: ts.CallExpression, global: boolean): null {
    const source = this.source;
    argumentsIn(source, call, 2, 3, 'event-connection');
    const name = sourceName(source, call.arguments[0]!, 'semantic-event');
    const event = INPUT_EVENTS.find((entry) => entry === name);
    if (!event || (global && event.startsWith('press.')))
      return source.missing(
        call,
        'semantic-event',
        `No ${global ? 'global' : 'root'} realization for ${name}.`
      );
    const target = this.setupResult(call.arguments[1]!, false).value;
    if (target?.kind !== 'action')
      return source.missing(
        call.arguments[1]!,
        'event-action-origin',
        'The event connection needs its resolved owned action.'
      );
    const options = call.arguments[2];
    let predicate: SourceFunction | undefined;
    if (options) {
      const member = objectMembers(source, options, 'input-response', ['preventDefault']).get(
        'preventDefault'
      );
      if (!member)
        return source.invalid(options, 'PUI_INPUT_RESPONSE', 'Declare a preventDefault predicate.');
      predicate = this.propertyFunction(member, 'input-response');
    }
    const fields = inputFields(event);
    const at = source.span(call);
    const payload =
      fields && (target.params.length || (predicate?.parameters.length ?? 0) > 1)
        ? source.data.record(
            Object.entries(fields).map(([name, type]) => ({ name, type, source: at })),
            call
          )
        : undefined;
    if (
      target.binding.type !== 'unit' ||
      target.params.length > 1 ||
      (target.params.length && target.params[0] !== payload)
    )
      return source.invalid(
        call,
        'PUI_EVENT_SIGNATURE',
        `The ${event} action must return unit and accept zero arguments or its event facts.`
      );
    const when =
      predicate && source.binding(call, 'input-response', 'shouldPreventDefault', 'bool');
    if (when && predicate) {
      const callback = predicate;
      this.deferCallback(() =>
        this.behaviors.callback(when, 'pure', callback, true, payload ? [payload] : [])
      );
    }
    this.connections.push({
      event,
      fn: target.binding.id,
      source: at,
      ...(global && { scope: 'global' }),
      ...(payload && { payload }),
      ...(when && { response: { kind: 'prevent-default', when: when.id } }),
    });
    return null;
  }

  private callbackAction(target: ts.Expression, unit: boolean): string {
    const action = this.setupResult(target, false).value;
    if (action?.kind !== 'action')
      return this.source.missing(
        target,
        'lifecycle-action-origin',
        'The registration needs an action declared on this instance.'
      );
    if (action.params.length && !unit)
      return this.source.missing(
        target,
        'lifecycle-action-signature',
        'The creation registration dispatches its action without arguments.'
      );
    if (unit && (action.params.length || action.binding.type !== 'unit'))
      return this.source.invalid(
        target,
        'PUI_CALLBACK_SIGNATURE',
        'An observer or view cleanup takes no arguments and returns unit.'
      );
    return action.binding.id;
  }

  private observe(call: ts.CallExpression): null {
    const source = this.source;
    argumentsIn(source, call, 2, 2, 'change-observer');
    const subject = operand(call.arguments[0]!);
    const items = ts.isArrayLiteralExpression(subject) ? subject.elements : [subject];
    if (!items.length)
      return source.invalid(
        subject,
        'PUI_OBSERVER_VALUES',
        'An observer needs at least one watched value.'
      );
    const watched = items.map((item) => {
      const handle = this.setupResult(item, false).value;
      if (handle?.kind === 'derive') return handle.binding.id;
      if (handle?.kind !== 'prop' && handle?.kind !== 'state')
        return source.invalid(
          item,
          'PUI_OBSERVER_VALUE',
          'Observe a prop, state or derived handle.'
        );
      const read = source.binding(item, 'observed-value', handle.binding.name, handle.binding.type);
      return this.behaviors.read(read, handle);
    });
    this.observers.push({
      watched,
      fn: this.callbackAction(call.arguments[1]!, true),
      source: source.span(call),
    });
    return null;
  }
}

export function lowerComponentBody(
  source: SourceContext,
  site: Allocation,
  publicName: string,
  id: string,
  links: SourceLinks
): ComponentBody {
  return new ComponentProducer(source, links, site).lower(site.call, publicName, id);
}
