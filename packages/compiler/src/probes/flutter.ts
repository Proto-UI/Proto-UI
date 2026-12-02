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
  type ViewNode,
} from '../targets/component-ir.ts';
import { Names } from '../targets/typescript/ast.ts';
import { reject, unsupportedHostName } from '../targets/validation/diagnostic.ts';
import { viewBindings } from '../targets/view.ts';
import { PROBES } from './hosts.ts';
import { Printer, printSegment, type Callee, type Dialect, type Terms } from './print.ts';

const HOST = 'Flutter';
const DART_RESERVED = new Set([
  'assert',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'do',
  'else',
  'enum',
  'extends',
  'false',
  'final',
  'finally',
  'for',
  'if',
  'in',
  'is',
  'new',
  'null',
  'rethrow',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'var',
  'void',
  'while',
  'with',
]);
// Words a Dart local or member cannot be, beyond those TypeScript already reserves.
const DART_WORDS = [
  ...DART_RESERVED,
  'abstract',
  'as',
  'async',
  'await',
  'covariant',
  'deferred',
  'dynamic',
  'export',
  'extension',
  'external',
  'factory',
  'Function',
  'get',
  'hide',
  'implements',
  'import',
  'interface',
  'late',
  'library',
  'mixin',
  'on',
  'operator',
  'part',
  'required',
  'sealed',
  'set',
  'show',
  'static',
  'sync',
  'typedef',
  'when',
  'yield',
];
const OBJECT_MEMBERS = new Set(['hashCode', 'runtimeType', 'toString', 'noSuchMethod']);
const WIDGET_MEMBERS = new Set([
  ...OBJECT_MEMBERS,
  'key',
  'createState',
  'createElement',
  'toStringShort',
  'toDiagnosticsNode',
  'debugFillProperties',
  'debugDescribeChildren',
]);
// Members every State already has. Backing members are private (`_...`) and public
// projections/actions live on `state.handle`, so only local variables avoid these.
const STATE_MEMBERS = [
  ...OBJECT_MEMBERS,
  'handle',
  'widget',
  'context',
  'mounted',
  'initState',
  'didUpdateWidget',
  'reassemble',
  'setState',
  'deactivate',
  'activate',
  'dispose',
  'build',
  'didChangeDependencies',
  'debugFillProperties',
  'toStringShort',
  'toDiagnosticsNode',
];
const SUPPORT = ['dispatchAction', 'sendSignal', 'sendEvent', 'observeNativeAction'];

function refuse(ir: ComponentBody, what: string, source: SourceSpan = ir.source): never {
  return reject(
    'host-lowering',
    source,
    `The ${HOST} probe does not print ${JSON.stringify(ir.name)}: ${what}.`,
    [ir.id]
  );
}

function checkPublicDartName(
  target: string,
  name: string,
  reserved: ReadonlySet<string>,
  carrierReason: string,
  source: SourceSpan,
  bindings: readonly string[]
): void {
  if (name.startsWith('_') || !/^[A-Za-z$][A-Za-z0-9_$]*$/.test(name) || DART_RESERVED.has(name)) {
    unsupportedHostName(
      target,
      name,
      source,
      'Dart cannot expose this spelling as a public identifier.',
      bindings
    );
  }
  if (reserved.has(name)) {
    unsupportedHostName(
      target,
      name,
      source,
      `${carrierReason} Choose a distinct public name.`,
      bindings
    );
  }
}

function dartString(value: string): string {
  const escapes: Record<string, string> = {
    '\\': '\\\\',
    "'": "\\'",
    $: '\\$',
    '\n': '\\n',
    '\r': '\\r',
    '\t': '\\t',
  };
  let out = '';
  for (const character of value) {
    const code = character.codePointAt(0)!;
    const control = code < 0x20 || code === 0x7f || (code >= 0xd800 && code <= 0xdfff);
    out += escapes[character] ?? (control ? `\\u{${code.toString(16)}}` : character);
  }
  return `'${out}'`;
}

function dartLiteral(value: LiteralValue): string {
  switch (value.kind) {
    case 'bool':
      return String(value.value);
    case 'text':
      return dartString(value.value);
    case 'tokens':
      return `const [${value.values.map(dartString).join(', ')}]`;
  }
  const bits = new DataView(new ArrayBuffer(8));
  bits.setBigUint64(0, BigInt(`0x${value.bits}`));
  const number = bits.getFloat64(0);
  if (Number.isNaN(number)) return 'double.nan';
  if (!Number.isFinite(number)) return number < 0 ? 'double.negativeInfinity' : 'double.infinity';
  const text = Object.is(number, -0) ? '-0' : String(number);
  // A Dart literal without a point or an exponent is an int.
  return /[.e]/.test(text) ? text : `${text}.0`;
}

function scalarDartType(type: ValueType): string | undefined {
  const types: Partial<Record<ValueType, string>> = {
    bool: 'bool',
    number: 'double',
    text: 'String',
    tokens: 'List<String>',
    unit: 'void',
  };
  return types[type];
}

function dartType(types: readonly DataType[], type: ValueType, source?: SourceSpan): string {
  const scalar = scalarDartType(type);
  if (scalar !== undefined) return scalar;
  const data = lookupDataType(types, type);
  if (data?.kind === 'presence') {
    const inner = scalarDartType(data.value);
    if (inner !== undefined && inner !== 'void') return `${inner}?`;
  }
  return reject('host-lowering', source, `The ${HOST} probe does not print a composite type.`);
}

function createDialect(types: readonly DataType[]): Dialect {
  return {
    host: HOST,
    literal: dartLiteral,
    equal: (left, right) => `${left} == ${right}`,
    hasValue: (value) => `${value} != null`,
    local: (name, value) => `final ${name} = ${value};`,
    join: (name, binding) => `${dartType(types, binding.type, binding.source)} ${name};`,
    workingCopy: (name, value) => `var ${name} = ${value};`,
  };
}

/** Print one Dart library of Flutter widgets from resolved segments. The lines
 * are not laid out: `dart format` gives the file its shape. */
export function emitFlutter(
  authored: ComponentIR,
  options: { readonly support?: string } = {}
): string {
  const description = PROBES.flutter;
  const lowered = lower(authored, description, {
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const unit = lowered.ir;
  const ir: ComponentBody = unit;
  if (unit.components.length) refuse(ir, 'it composes a child component');
  if (ir.tasks.length) refuse(ir, 'it declares a task');
  if (ir.consumes.length || ir.provides.length) refuse(ir, 'it uses Context');
  if (ir.created.length) refuse(ir, 'it runs an action when it is created');
  if (ir.connections?.length) refuse(ir, 'it connects pointer events', ir.connections[0]!.source);
  checkPublicDartName(
    description.name,
    ir.name,
    OBJECT_MEMBERS,
    'Dart reserves this type name.',
    ir.source,
    [ir.id]
  );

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
  const fixed = ir.props.filter((prop) => prop.controlMode === 'fixed-instance');
  const signals = new Map(ir.signals.map((signal) => [signal.id, signal]));
  const callback = (signal: string) =>
    eventName(description.framework.eventNames, signals.get(signal)!.name);
  const hasHandle = ir.projections.length > 0 || ir.actions.length > 0;
  const stateClass = `${ir.name}State`;
  const handleClass = `${ir.name}Handle`;

  // Projections and public actions live on their own handle class so State's
  // lifecycle members (`activate`, `build`, `dispose`, `context`) never collide.
  const handleMembers = new Map<string, string>();
  for (const { name, fn } of [...ir.projections, ...ir.actions]) {
    const source = behaviors.get(fn)!.binding.source;
    checkPublicDartName(
      description.name,
      name,
      OBJECT_MEMBERS,
      'Every Dart Object already has a member of this name.',
      source,
      [fn]
    );
    if (handleMembers.has(name)) {
      unsupportedHostName(
        description.name,
        name,
        source,
        'A projection and an action share this name.',
        [handleMembers.get(name)!, fn]
      );
    }
    handleMembers.set(name, fn);
  }

  const privates = new Names();
  const inputsMember = fixed.length ? `_${privates.take('inputs')}` : 'widget';
  const members = new Map<string, string>();
  for (const { binding } of ir.fields) members.set(binding.id, `_${privates.take(binding.name)}`);
  for (const fn of [...facts.behaviors.keys(), ...segments.keys()]) {
    const inline = realizations.get(fn)?.inline !== undefined;
    // A helper action joined its caller's segment and has no body of its own.
    const joined = behaviors.get(fn)!.phase === 'action' && !segments.has(fn);
    if (!members.has(fn) && !inline && !joined)
      members.set(fn, `_${privates.take(behaviors.get(fn)!.binding.name)}`);
  }
  const locals = () =>
    new Names([...DART_WORDS, ...STATE_MEMBERS, ...SUPPORT, inputsMember, ...members.values()]);

  const callee = (fn: string, receiver = ''): Callee => {
    const behavior = behaviors.get(fn)!;
    const inline = realizations.get(fn)?.inline;
    return inline
      ? { inline, params: behavior.params }
      : { call: (args) => `${receiver}${members.get(fn)!}(${args.join(', ')})` };
  };
  const read = (id: string) =>
    props.has(id) ? `${inputsMember}.${props.get(id)!.name}` : members.get(id)!;
  const printer = new Printer(dialect, { read, behavior: (fn) => callee(fn) });
  const handlePrinter = new Printer(dialect, {
    read: (id) => `_state.${read(id)}`,
    behavior: (fn) => callee(fn, '_state.'),
  });
  const invoke = (fn: string, source: SourceSpan) =>
    printer.value({ kind: 'call', fn, args: [] }, new Map(), source);
  const invokeFromHandle = (fn: string, source: SourceSpan) =>
    handlePrinter.value({ kind: 'call', fn, args: [] }, new Map(), source);

  // A field the view reads is set inside setState. Any other is a plain assignment.
  const rendered = new Set<string>();
  for (const binding of viewBindings(ir.view)) {
    if (binding.role !== 'activate')
      for (const id of facts.behaviors.get(binding.fn)!.reads) rendered.add(id);
  }
  const terms: Terms = {
    publish(writes) {
      const assignments = writes.map((write) => `${members.get(write.field)!} = ${write.value};`);
      return writes.some((write) => rendered.has(write.field))
        ? ['setState(() {', ...assignments, '});']
        : assignments;
    },
    emit(signal, value) {
      const listener = `${inputsMember}.${callback(signal)}`;
      return [
        signals.get(signal)!.type === 'unit'
          ? `return sendEvent(${listener});`
          : `return sendSignal(${listener}, ${value});`,
      ];
    },
    fail: (reason) => [`return const ActionFailed(${dartString(reason)});`],
    leave: () => ['return const ActionCommitted();'],
    finish: () => ['return const ActionCommitted();'],
  };

  const out: string[] = [`import 'package:flutter/widgets.dart';`, ''];
  const usesSupport =
    segments.size !== 0 ||
    ir.actions.length !== 0 ||
    viewBindings(ir.view).some((binding) => binding.role === 'style');
  if (usesSupport) out.push(`import ${dartString(options.support ?? 'proto_support.dart')};`, '');

  // The widget is its configuration: inputs and listeners.
  out.push(`class ${ir.name} extends StatefulWidget {`);
  const parameters = ['super.key'];
  const declarations: string[] = [];
  const widgetFields = new Map<string, string>();
  for (const prop of ir.props) {
    checkPublicDartName(
      description.name,
      prop.name,
      WIDGET_MEMBERS,
      'Every StatefulWidget already has a member of this name.',
      prop.source,
      [prop.id]
    );
    widgetFields.set(prop.name, prop.id);
    const optional = lookupDataType(unit.types, prop.type)?.kind === 'presence';
    parameters.push(
      optional
        ? `this.${prop.name}`
        : prop.default
          ? `this.${prop.name} = ${dartLiteral(prop.default)}`
          : `required this.${prop.name}`
    );
    declarations.push(`final ${dartType(unit.types, prop.type, prop.source)} ${prop.name};`);
  }
  for (const signal of ir.signals) {
    const name = callback(signal.id);
    checkPublicDartName(
      description.name,
      name,
      WIDGET_MEMBERS,
      'Every StatefulWidget already has a member of this name.',
      signal.source,
      [signal.id]
    );
    const existing = widgetFields.get(name);
    if (existing !== undefined) {
      unsupportedHostName(
        description.name,
        signal.name,
        signal.source,
        `Its listener is the field ${JSON.stringify(name)}, which another Widget member already uses.`,
        [existing, signal.id]
      );
    }
    widgetFields.set(name, signal.id);
    parameters.push(`this.${name}`);
    declarations.push(
      `final ${signal.type === 'unit' ? 'VoidCallback' : `ValueChanged<${dartType(unit.types, signal.type, signal.source)}>`}? ${name};`
    );
  }
  out.push(`const ${ir.name}({${parameters.join(', ')}});`, '', ...declarations, '');
  out.push('@override', `State<${ir.name}> createState() => ${stateClass}();`, '}', '');

  // The State holds private fields and behaviors; `handle` exposes the imperative surface.
  out.push(`class ${stateClass} extends State<${ir.name}> {`);
  if (fixed.length) out.push(`late ${ir.name} ${inputsMember} = widget;`);
  if (hasHandle) out.push(`late final ${handleClass} handle = ${handleClass}._(this);`);
  const starts: string[] = [];
  for (const { binding, init } of ir.fields) {
    const type = dartType(unit.types, binding.type, binding.source);
    const immutable = facts.written.has(binding.id) ? '' : 'final ';
    const member = members.get(binding.id)!;
    const constant =
      realizations.get(init)?.inline !== undefined && facts.behaviors.get(init)!.reads.size === 0;
    if (constant) out.push(`${immutable}${type} ${member} = ${invoke(init, binding.source)};`);
    else {
      // State starts once, from the first inputs and the fields declared before it.
      out.push(`late ${immutable}${type} ${member};`);
      starts.push(`${member} = ${invoke(init, binding.source)};`);
    }
  }
  if (starts.length)
    out.push('', '@override', 'void initState() {', 'super.initState();', ...starts, '}');
  if (fixed.length) {
    const checks = fixed.map(
      (prop) =>
        `if ((${inputsMember}.${prop.name} == null) != (widget.${prop.name} == null)) { throw ArgumentError(${dartString(`Fixed-instance input "${prop.name}" cannot change presence.`)}); }`
    );
    out.push(
      '',
      '@override',
      `void didUpdateWidget(covariant ${ir.name} oldWidget) {`,
      'super.didUpdateWidget(oldWidget);',
      ...checks,
      `${inputsMember} = widget;`,
      '}'
    );
  }
  for (const [fn, name] of members) {
    const behavior = behaviors.get(fn);
    if (!behavior || behavior.phase === 'action') continue;
    const body =
      realizations.get(fn)!.structured ??
      refuse(
        ir,
        `the behavior ${JSON.stringify(behavior.binding.name)} keeps the block form`,
        behavior.binding.source
      );
    const names = locals();
    const params = new Map(behavior.params.map((param) => [param.id, names.take(param.name)]));
    const signature = behavior.params
      .map((param) => `${dartType(unit.types, param.type, param.source)} ${params.get(param.id)!}`)
      .join(', ');
    const lines = printer.body(body, params, names, {
      ...terms,
      leave: (value) => [`return ${value};`],
    });
    out.push(
      '',
      `${dartType(unit.types, behavior.binding.type, behavior.binding.source)} ${name}(${signature}) {`,
      ...lines,
      '}'
    );
  }
  for (const [fn, segment] of segments) {
    const names = locals();
    const printed = printSegment(
      dialect,
      segment,
      {
        field: (id) => members.get(id)!,
        fieldName: (id) => members.get(id)!.slice(1),
        input: (id) => (props.has(id) ? read(id) : undefined),
        behavior: callee,
        terms,
      },
      names
    );
    const signature = printed.params
      .map(({ binding, name }) => `${dartType(unit.types, binding.type, binding.source)} ${name}`)
      .join(', ');
    out.push(
      '',
      `ActionDispatch ${members.get(fn)!}(${signature}) {`,
      'return dispatchAction(this, () {',
      ...printed.body,
      '});',
      '}'
    );
  }

  // Each element is the host widget its tag stands for, chosen here and not at run time.
  const widget = (node: ViewNode): string => {
    if (node.kind === 'text') return `Text(${invoke(node.value, node.source)})`;
    if (node.kind === 'child') return refuse(ir, 'it composes a child component', node.source);
    return element(node);
  };
  const element = (node: ElementView): string => {
    const children = node.children.map(widget);
    const block = node.tag === 'div' || node.tag === 'section';
    const layout = block
      ? 'Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, '
      : 'Row(mainAxisSize: MainAxisSize.min, ';
    let content =
      children.length === 0
        ? 'const SizedBox.shrink()'
        : children.length === 1
          ? children[0]!
          : `${layout}children: [${children.join(', ')},],)`;
    if (node.style !== undefined)
      content = `TokenStyle(tokens: ${invoke(node.style, node.source)}, child: ${content},)`;
    if (node.activate === undefined && node.disabled === undefined) return content;
    const disabled = node.disabled === undefined ? undefined : invoke(node.disabled, node.source);
    const semantics = [`button: ${node.tag === 'button'}`];
    if (node.disabled !== undefined) {
      semantics.push(
        `enabled: ${printer.value({ kind: 'not', value: { kind: 'call', fn: node.disabled, args: [] } }, new Map(), node.source)}`
      );
    }
    if (node.activate !== undefined) {
      const press = `() => observeNativeAction(${members.get(node.activate)!}())`;
      const onTap = disabled === undefined ? press : `${disabled} ? null : ${press}`;
      content = `GestureDetector(onTap: ${onTap}, behavior: HitTestBehavior.opaque, child: ${content},)`;
    }
    return `Semantics(${semantics.join(', ')}, child: ${content},)`;
  };
  out.push(
    '',
    '@override',
    'Widget build(BuildContext context) {',
    `return ${element(ir.view)};`,
    '}',
    '}'
  );

  if (hasHandle) {
    out.push(
      '',
      `class ${handleClass} {`,
      `${handleClass}._(this._state);`,
      '',
      `final ${stateClass} _state;`
    );
    for (const { name, fn } of ir.projections) {
      const behavior = behaviors.get(fn)!;
      out.push(
        '',
        `${dartType(unit.types, behavior.binding.type, behavior.binding.source)} get ${name} {`,
        `if (!_state.mounted) { throw StateError('This component has been disposed.'); }`,
        `return ${invokeFromHandle(fn, behavior.binding.source)};`,
        '}'
      );
    }
    for (const { name, fn } of ir.actions) {
      const behavior = behaviors.get(fn)!;
      const paramNames = new Names([...DART_WORDS, ...OBJECT_MEMBERS, '_state']);
      const params = behavior.params.map((param) => ({
        type: dartType(unit.types, param.type, param.source),
        name: paramNames.take(param.name),
      }));
      const signature = params.map((param) => `${param.type} ${param.name}`).join(', ');
      const args = params.map((param) => param.name).join(', ');
      out.push('', `ActionDispatch ${name}(${signature}) => _state.${members.get(fn)!}(${args});`);
    }
    out.push('}');
  }
  return `${out.join('\n')}\n`;
}
