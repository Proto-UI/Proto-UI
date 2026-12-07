import { lower } from '../middle/pipeline.ts';
import type { ResolvedSegment } from '../middle/segments.ts';
import { eventName } from '../middle/target.ts';
import {
  lookupDataType,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type ElementView,
  type LiteralValue,
  type SourceSpan,
  type ValueType,
} from '../targets/component-ir.ts';
import { Names } from '../targets/typescript/ast.ts';
import { reject, unsupportedHostName } from '../targets/validation/diagnostic.ts';
import { PROBES } from './hosts.ts';
import {
  EQUALITY,
  Printer,
  printSegment,
  wrap,
  type Callee,
  type Dialect,
  type Terms,
} from './print.ts';

const HOST = 'Qt Quick';
// Properties, methods and signals of every Item, read from QQuickItem's meta-object in Qt 6.12.
const ITEM_MEMBERS = new Set([
  'activeFocus',
  'activeFocusChanged',
  'activeFocusOnTab',
  'activeFocusOnTabChanged',
  'anchors',
  'antialiasing',
  'antialiasingChanged',
  'baseline',
  'baselineOffset',
  'baselineOffsetChanged',
  'bottom',
  'childAt',
  'children',
  'childrenChanged',
  'childrenRect',
  'childrenRectChanged',
  'clip',
  'clipChanged',
  'containmentMask',
  'containmentMaskChanged',
  'contains',
  'data',
  'deleteLater',
  'destroyed',
  'dumpItemTree',
  'enabled',
  'enabledChanged',
  'ensurePolished',
  'focus',
  'focusChanged',
  'focusPolicy',
  'focusPolicyChanged',
  'forceActiveFocus',
  'grabToImage',
  'height',
  'heightChanged',
  'horizontalCenter',
  'implicitHeight',
  'implicitHeightChanged',
  'implicitWidth',
  'implicitWidthChanged',
  'layer',
  'left',
  'mapFromGlobal',
  'mapFromItem',
  'mapToGlobal',
  'mapToItem',
  'mutabilityGroup',
  'mutabilityGroupChanged',
  'nextItemInFocusChain',
  'objectName',
  'objectNameChanged',
  'opacity',
  'opacityChanged',
  'palette',
  'paletteChanged',
  'paletteCreated',
  'parent',
  'parentChanged',
  'resources',
  'right',
  'rotation',
  'rotationChanged',
  'scale',
  'scaleChanged',
  'smooth',
  'smoothChanged',
  'state',
  'stateChanged',
  'states',
  'top',
  'transform',
  'transformOrigin',
  'transformOriginChanged',
  'transformOriginPoint',
  'transitions',
  'update',
  'verticalCenter',
  'visible',
  'visibleChanged',
  'visibleChildren',
  'visibleChildrenChanged',
  'width',
  'widthChanged',
  'windowChanged',
  'x',
  'xChanged',
  'y',
  'yChanged',
  'z',
  'zChanged',
]);

function refuse(ir: ComponentBody, what: string, source: SourceSpan = ir.source): never {
  return reject(
    'host-lowering',
    source,
    `The ${HOST} probe does not print ${JSON.stringify(ir.name)}: ${what}.`,
    [ir.id]
  );
}

function jsLiteral(value: LiteralValue): string {
  if (value.kind !== 'number')
    return JSON.stringify(value.kind === 'tokens' ? value.values : value.value);
  const bits = new DataView(new ArrayBuffer(8));
  bits.setBigUint64(0, BigInt(`0x${value.bits}`));
  const number = bits.getFloat64(0);
  return Object.is(number, -0) ? '-0' : String(number);
}

function createDialect(types: readonly DataType[]): Dialect {
  return {
    host: HOST,
    types,
    literal: jsLiteral,
    equal(left, right, type, source) {
      if (type === 'tokens') {
        return reject('host-lowering', source, `The ${HOST} probe does not print token equality.`);
      }
      if (type.startsWith('data:') && lookupDataType(types, type)?.kind !== 'text-literal') {
        return reject(
          'host-lowering',
          source,
          `The ${HOST} probe does not print a composite type.`
        );
      }
      return {
        text: `${wrap(left, EQUALITY + 1)} === ${wrap(right, EQUALITY + 1)}`,
        level: EQUALITY,
      };
    },
    hasValue: (value) => `${value} !== undefined`,
    local: (name, value) => `const ${name} = ${value};`,
    join: (name) => `let ${name};`,
    workingCopy: (name, value) => `let ${name} = ${value};`,
  };
}

function qmlType(types: readonly DataType[], type: ValueType, source?: SourceSpan): string {
  const scalars: Partial<Record<ValueType, string>> = {
    bool: 'bool',
    number: 'real',
    text: 'string',
    tokens: 'list<string>',
  };
  if (scalars[type] !== undefined) return scalars[type];
  if (lookupDataType(types, type)?.kind === 'text-literal') return 'string';
  return reject('host-lowering', source, `The ${HOST} probe does not print a composite type.`);
}

/**
 * Print one QML component from resolved segments. Qt Quick pushes: each view
 * value is a property binding the engine tracks, so nothing here decides what
 * to update. The lines are not laid out: `qmlformat` gives the file its shape.
 */
export function emitQtQuick(
  authored: ComponentIR,
  options: { readonly support?: string } = {}
): string {
  const description = PROBES['qt-quick'];
  const lowered = lower(authored, description, {
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const unit = lowered.ir;
  const ir: ComponentBody = unit;
  if (ir.presentation)
    refuse(
      ir,
      `it requires committed view geometry for ${ir.presentation[0]!.kind}`,
      ir.presentation[0]!.source
    );
  if (ir.traits?.preferences)
    refuse(ir, 'it reads host preference metadata', ir.traits.preferences.source);
  if (ir.materialRules?.length)
    refuse(ir, 'it declares material feedback rules', ir.materialRules[0]!.source);
  if (ir.nativeControl)
    refuse(ir, `it declares a ${ir.nativeControl.kind}`, ir.nativeControl.source);
  if (unit.components.length) refuse(ir, 'it composes a child component');
  if (ir.tasks.length) refuse(ir, 'it declares a task');
  if (ir.consumes.length || ir.provides.length) refuse(ir, 'it uses Context');
  if (ir.created.length) refuse(ir, 'it runs an action when it is created');
  if (ir.connections?.length) refuse(ir, 'it connects pointer events', ir.connections[0]!.source);
  const dialect = createDialect(unit.types);
  const facts = lowered.facts.get(ir.id)!;
  const realizations = lowered.behaviors.get(ir.id)!;
  const segments = new Map<string, ResolvedSegment>();
  for (const [fn, segment] of lowered.segments.get(ir.id) ?? []) {
    if (segment.kind !== 'resolved') refuse(ir, segment.reason, segment.source);
    segments.set(fn, segment.segment);
  }
  const behaviors = new Map(ir.behaviors.map((fn) => [fn.binding.id, fn]));
  const props = new Map(ir.props.map((prop) => [prop.id, prop]));
  const fieldTypes = new Map(ir.fields.map(({ binding }) => [binding.id, binding.type]));
  const signals = new Map(ir.signals.map((signal) => [signal.id, signal]));
  const signalName = (signal: string) =>
    eventName(description.framework.eventNames, signals.get(signal)!.name);

  // The root item is the component's public surface, and it is already an Item.
  const taken = new Map<string, string>([['tokens', 'The view']]);
  const claim = (
    name: string,
    what: string,
    owner: string,
    source: SourceSpan,
    property: boolean
  ) => {
    const used = ITEM_MEMBERS.has(name) ? 'Every Item' : taken.get(name);
    if (used !== undefined)
      unsupportedHostName(
        description.name,
        name,
        source,
        `${used} already has a member of this name. Choose a distinct public name.`,
        [owner]
      );
    if (!/^[a-z_]/.test(name))
      unsupportedHostName(
        description.name,
        name,
        source,
        'A QML member begins with a lowercase letter.',
        [owner]
      );
    taken.set(name, what);
    // A property brings its own change signal.
    if (property) taken.set(`${name}Changed`, `The change signal of ${JSON.stringify(name)}`);
  };
  for (const prop of ir.props) claim(prop.name, 'An input', prop.id, prop.source, true);
  // A projection that only reports an input is that input's own property.
  const mirrors = (fn: string, name: string) => {
    const inline = realizations.get(fn)?.inline;
    return inline?.kind === 'prop' && props.get(inline.id)?.name === name;
  };
  const projections = ir.projections.filter(({ name, fn }) => !mirrors(fn, name));
  for (const { name, fn } of projections)
    claim(name, 'A projection', fn, behaviors.get(fn)!.binding.source, true);
  for (const signal of ir.signals)
    claim(signalName(signal.id), 'A signal', signal.id, signal.source, false);
  for (const { name, fn } of ir.actions)
    claim(name, 'An action', fn, behaviors.get(fn)!.binding.source, false);

  // Private state, helpers and view-only actions live in one inner object.
  const privates = new Names(['lease']);
  const members = new Map<string, string>();
  for (const { binding } of ir.fields) members.set(binding.id, `d.${privates.take(binding.name)}`);
  for (const action of ir.actions) members.set(action.fn, `root.${action.name}`);
  for (const fn of [...facts.behaviors.keys(), ...segments.keys()]) {
    const inline = realizations.get(fn)?.inline !== undefined;
    // A helper action joined its caller's segment and has no body of its own.
    const joined = behaviors.get(fn)!.phase === 'action' && !segments.has(fn);
    if (!members.has(fn) && !inline && !joined)
      members.set(fn, `d.${privates.take(behaviors.get(fn)!.binding.name)}`);
  }
  const locals = () => new Names(['root', 'd', 'Actions']);
  const bare = (member: string) => member.slice(member.indexOf('.') + 1);

  const callee = (fn: string): Callee => {
    const behavior = behaviors.get(fn)!;
    const inline = realizations.get(fn)?.inline;
    return inline
      ? { inline, params: behavior.params, type: behavior.binding.type }
      : { call: (args) => `${members.get(fn)!}(${args.join(', ')})`, type: behavior.binding.type };
  };
  const read = (id: string) => (props.has(id) ? `root.${props.get(id)!.name}` : members.get(id)!);
  const typeOf = (id: string) => props.get(id)?.type ?? fieldTypes.get(id)!;
  const printer = new Printer(dialect, { read, typeOf, behavior: callee });
  const invoke = (fn: string, source: SourceSpan) =>
    printer.value({ kind: 'call', fn, args: [] }, new Map(), source);
  const terms: Terms = {
    // Qt Quick has no batch: each write notifies its bindings at once. Holding a
    // publication cell in one property would not hide a commit's middle, because
    // every projection is a binding of its own that the engine updates in turn.
    publish: (writes) => writes.map((write) => `${members.get(write.field)!} = ${write.value};`),
    // The engine reports a handler's failure itself and returns to the emitter.
    emit(signal, value) {
      return [
        `root.${signalName(signal)}(${signals.get(signal)!.type === 'unit' ? '' : value});`,
        'return;',
      ];
    },
    fail: (reason) => [`return { status: "failed", reason: ${JSON.stringify(reason)} };`],
    leave: () => ['return;'],
  };

  // Qt reads a function with a typed parameter and no result type as returning nothing.
  const method = (
    fn: string,
    params: readonly {
      readonly name: string;
      readonly type: ValueType;
      readonly source: SourceSpan;
    }[],
    result: string,
    body: string[]
  ) => {
    const signature = params
      .map((param) => `${param.name}: ${qmlType(unit.types, param.type, param.source)}`)
      .join(', ');
    return [`function ${bare(members.get(fn)!)}(${signature}): ${result} {`, ...body, '}'];
  };
  const action = (fn: string, segment: ResolvedSegment) => {
    const printed = printSegment(
      dialect,
      segment,
      {
        field: (id) => members.get(id)!,
        fieldName: (id) => bare(members.get(id)!),
        typeOf,
        input: (id) => (props.has(id) ? read(id) : undefined),
        behavior: callee,
        terms,
      },
      locals()
    );
    // Running off the end commits, so a last bare return says nothing.
    if (printed.body.at(-1) === 'return;') printed.body.pop();
    const params = printed.params.map(({ binding, name }) => ({
      name,
      type: binding.type,
      source: binding.source,
    }));
    return method(fn, params, 'var', [
      'return Actions.dispatchAction(d.lease, () => {',
      ...printed.body,
      '});',
    ]);
  };

  const inner: string[] = [];
  const starts: string[] = [];
  if (segments.size)
    inner.push('readonly property var lease: ({ active: () => true, read: () => root })');
  for (const { binding, init } of ir.fields) {
    const declared = `property ${qmlType(unit.types, binding.type, binding.source)} ${bare(members.get(binding.id)!)}`;
    const constant =
      realizations.get(init)?.inline !== undefined && facts.behaviors.get(init)!.reads.size === 0;
    inner.push(constant ? `${declared}: ${invoke(init, binding.source)}` : declared);
    // A declared initial value would be a binding. State starts once, when the component completes.
    if (!constant) starts.push(`${members.get(binding.id)!} = ${invoke(init, binding.source)};`);
  }
  for (const [fn, member] of members) {
    const behavior = behaviors.get(fn);
    if (!behavior || !member.startsWith('d.')) continue;
    if (behavior.phase === 'action') {
      inner.push(...action(fn, segments.get(fn)!));
      continue;
    }
    const body =
      realizations.get(fn)!.structured ??
      refuse(
        ir,
        `the behavior ${JSON.stringify(behavior.binding.name)} keeps the block form`,
        behavior.binding.source
      );
    const names = locals();
    const paramBindings = behavior.params.map((param) => ({
      binding: param,
      name: names.take(param.name),
    }));
    const lines = printer.body(body, paramBindings, names, {
      ...terms,
      leave: (value) => [`return ${value};`],
    });
    const result = qmlType(unit.types, behavior.binding.type, behavior.binding.source);
    inner.push(
      ...method(
        fn,
        paramBindings.map(({ binding, name }) => ({
          name,
          type: binding.type,
          source: binding.source,
        })),
        result,
        lines
      )
    );
  }

  const item = (node: ElementView, head: string[] = [], tail: string[] = []): string[] => {
    if (node.kind === 'svg') return refuse(ir, 'it renders SVG geometry', node.source);
    const lines = [`${node.tag === 'div' || node.tag === 'section' ? 'Column' : 'Row'} {`, ...head];
    if (node.style !== undefined)
      lines.push(`property list<string> tokens: ${invoke(node.style, node.source)}`);
    if (node.disabled !== undefined) {
      lines.push(
        `enabled: ${printer.value({ kind: 'not', value: { kind: 'call', fn: node.disabled, args: [] } }, new Map(), node.source)}`
      );
    }
    lines.push(...tail);
    // A disabled item delivers no tap, so the handler needs no guard.
    if (node.activate !== undefined)
      lines.push(
        'TapHandler {',
        `onTapped: Actions.observeNativeAction(${members.get(node.activate)!}())`,
        '}'
      );
    for (const child of node.children) {
      if (child.kind === 'element') lines.push(...item(child));
      else if (child.kind === 'text')
        lines.push('Text {', `text: ${invoke(child.value, child.source)}`, '}');
      else
        refuse(
          ir,
          child.kind === 'child' ? 'it composes a child component' : `it renders ${child.kind}`,
          child.source
        );
    }
    return [...lines, '}'];
  };

  const surface: string[] = ['id: root', ''];
  for (const prop of ir.props) {
    const declared = `property ${qmlType(unit.types, prop.type, prop.source)} ${prop.name}`;
    surface.push(prop.default ? `${declared}: ${jsLiteral(prop.default)}` : `required ${declared}`);
  }
  // A projection is a binding over private state: the engine keeps it current.
  for (const { name, fn } of projections) {
    const { binding } = behaviors.get(fn)!;
    surface.push(
      `readonly property ${qmlType(unit.types, binding.type, binding.source)} ${name}: ${invoke(fn, binding.source)}`
    );
  }
  for (const signal of ir.signals) {
    surface.push(
      `signal ${signalName(signal.id)}(${signal.type === 'unit' ? '' : `value: ${qmlType(unit.types, signal.type, signal.source)}`})`
    );
  }
  const owned: string[] = [];
  for (const { fn } of ir.actions) owned.push('', ...action(fn, segments.get(fn)!));
  if (inner.length) owned.push('', 'QtObject {', 'id: d', '', ...inner, '}');
  if (starts.length) owned.push('', 'Component.onCompleted: {', ...starts, '}');
  const out = ['import QtQuick'];
  if (segments.size)
    out.push(`import ${JSON.stringify(options.support ?? 'actions.mjs')} as Actions`);
  if (ir.view.kind === 'slot') return refuse(ir, 'it projects caller content', ir.view.source);
  return `${[...out, '', ...item(ir.view, surface, owned)].join('\n')}\n`;
}
