import { lower } from '../middle/pipeline.ts';
import type { ResolvedSegment } from '../middle/segments.ts';
import { eventName } from '../middle/target.ts';
import {
  lookupDataType,
  type ComponentBody,
  type ComponentIR,
  type DataRef,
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
import {
  EQUALITY,
  Printer,
  atom,
  printSegment,
  wrap,
  type Callee,
  type Dialect,
  type Printed,
  type Terms,
} from './print.ts';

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
// Words a Dart local or type name cannot be, beyond those TypeScript already reserves.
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
const SUPPORT = ['dispatchAction', 'sendSignal', 'sendEvent', 'observeNativeAction', 'sameTokens'];
const TOP_LEVEL_DART_NAMES = [
  'Object',
  'bool',
  'int',
  'double',
  'num',
  'String',
  'List',
  'Null',
  'Never',
  'Type',
  'StateError',
  'ArgumentError',
  'Widget',
  'StatefulWidget',
  'StatelessWidget',
  'InheritedWidget',
  'State',
  'BuildContext',
  'Key',
  'GlobalKey',
  'VoidCallback',
  'ValueChanged',
  'Text',
  'Column',
  'Row',
  'SizedBox',
  'GestureDetector',
  'Semantics',
  'HitTestBehavior',
  'MainAxisSize',
  'CrossAxisAlignment',
  'ActionDispatch',
  'ActionResult',
  'ActionCommitted',
  'ActionFailed',
  'ActionDisposed',
  'ActionEffectFailed',
  'ActionQueued',
  'TokenTheme',
  'TokenStyle',
  ...SUPPORT,
];
const CLASS_RESERVED = new Set([...DART_WORDS, ...TOP_LEVEL_DART_NAMES, ...OBJECT_MEMBERS]);
const DATA_MEMBER_RESERVED = new Set([
  ...OBJECT_MEMBERS,
  'Object',
  'bool',
  'int',
  'double',
  'num',
  'String',
  'List',
  'Type',
  'Null',
  'Never',
  'sameTokens',
]);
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

interface TaggedMeta {
  readonly className: string;
  readonly discriminant: string;
  readonly payloadField: string;
  readonly variants: ReadonlyMap<string, { readonly className: string; readonly payload: DataRef }>;
}

class DartData {
  readonly #target: string;
  readonly #types: readonly DataType[];
  readonly #records = new Map<DataRef, string>();
  readonly #tagged = new Map<DataRef, TaggedMeta>();
  readonly #used = new Set<DataRef>();
  readonly reservedNames: readonly string[];
  usesSameTokens = false;

  constructor(
    target: string,
    componentName: string,
    stateClass: string,
    handleClass: string,
    types: readonly DataType[]
  ) {
    this.#target = target;
    this.#types = types;
    const names = new Names([
      ...DART_WORDS,
      ...TOP_LEVEL_DART_NAMES,
      ...OBJECT_MEMBERS,
      componentName,
      stateClass,
      handleClass,
    ]);
    const allocated: string[] = [];
    for (let index = 0; index < types.length; index++) {
      const ref: DataRef = `data:${index}`;
      const data = types[index]!;
      if (data.kind === 'record') {
        const className = names.take(`${componentName}Data${index}`);
        this.#records.set(ref, className);
        allocated.push(className);
      } else if (data.kind === 'tagged') {
        const className = names.take(`${componentName}Data${index}`);
        allocated.push(className);
        const variants = new Map<
          string,
          { readonly className: string; readonly payload: DataRef }
        >();
        for (const item of data.cases) {
          const suffix = /^[A-Za-z0-9$]+$/.test(item.tag)
            ? item.tag
            : item.tag.replace(/[^A-Za-z0-9$]+/g, '_').replace(/^_+|_+$/g, '') || 'case';
          const variantClass = names.take(`${className}_${suffix}`);
          allocated.push(variantClass);
          variants.set(item.tag, { className: variantClass, payload: item.payload });
        }
        this.#tagged.set(ref, {
          className,
          discriminant: data.discriminant,
          payloadField: data.discriminant === 'payload' ? '$payload' : 'payload',
          variants,
        });
      }
    }
    this.reservedNames = allocated;
  }

  #isTokens(type: ValueType): boolean {
    return type === 'tokens';
  }

  #isOptionalTokens(type: ValueType): boolean {
    const data = lookupDataType(this.#types, type);
    return data?.kind === 'presence' && data.value === 'tokens';
  }

  #use(ref: DataRef, source?: SourceSpan): DataType {
    const data = lookupDataType(this.#types, ref);
    if (!data) {
      return reject('host-lowering', source, `The ${HOST} probe could not resolve ${ref}.`);
    }
    if (this.#used.has(ref)) return data;
    this.#used.add(ref);
    switch (data.kind) {
      case 'text-literal':
        break;
      case 'presence': {
        if (data.value === 'unit') {
          reject(
            'host-lowering',
            source ?? data.source,
            `The ${HOST} probe does not print an optional unit type.`
          );
        }
        if (lookupDataType(this.#types, data.value)?.kind === 'presence') {
          reject(
            'host-lowering',
            source ?? data.source,
            `The ${HOST} probe does not print nested presence types because Dart flattens nullable types.`
          );
        }
        this.valueType(data.value, data.source);
        break;
      }
      case 'record': {
        for (const field of data.fields) {
          checkPublicDartName(
            this.#target,
            field.name,
            DATA_MEMBER_RESERVED,
            'Dart reserves this member name on generated data classes.',
            field.source,
            [`${ref}.${field.name}`]
          );
          this.valueType(field.type, field.source);
          if (this.#isTokens(field.type) || this.#isOptionalTokens(field.type)) {
            this.usesSameTokens = true;
          }
        }
        break;
      }
      case 'tagged': {
        checkPublicDartName(
          this.#target,
          data.discriminant,
          DATA_MEMBER_RESERVED,
          'Dart reserves this member name on generated data classes.',
          data.source,
          [`${ref}.${data.discriminant}`]
        );
        for (const item of data.cases) {
          this.valueType(item.payload, item.source);
        }
        break;
      }
    }
    return data;
  }

  valueType(type: ValueType, source?: SourceSpan): string {
    switch (type) {
      case 'bool':
        return 'bool';
      case 'number':
        return 'double';
      case 'text':
        return 'String';
      case 'tokens':
        return 'List<String>';
      case 'unit':
        return reject(
          'host-lowering',
          source,
          `The ${HOST} probe does not print a unit value slot.`
        );
    }
    const data = this.#use(type, source);
    switch (data.kind) {
      case 'text-literal':
        return 'String';
      case 'presence':
        return `${this.valueType(data.value, data.source)}?`;
      case 'record':
        return this.#records.get(type)!;
      case 'tagged':
        return this.#tagged.get(type)!.className;
    }
  }

  returnType(type: ValueType, source?: SourceSpan): string {
    return type === 'unit' ? 'void' : this.valueType(type, source);
  }

  equal(left: Printed, right: Printed, type: ValueType, source: SourceSpan): Printed {
    this.valueType(type, source);
    if (this.#isTokens(type) || this.#isOptionalTokens(type)) {
      this.usesSameTokens = true;
      return atom(`sameTokens(${left.text}, ${right.text})`);
    }
    return {
      text: `${wrap(left, EQUALITY + 1)} == ${wrap(right, EQUALITY + 1)}`,
      level: EQUALITY,
    };
  }

  record(
    type: DataRef,
    fields: readonly { readonly name: string; readonly value: string }[],
    source: SourceSpan
  ): string {
    this.#use(type, source);
    const className = this.#records.get(type)!;
    return `${className}(${fields.map((field) => `${field.name}: ${field.value}`).join(', ')})`;
  }

  member(object: string, field: string, type: DataRef, source: SourceSpan): string {
    this.#use(type, source);
    return `${object}.${field}`;
  }

  tagged(type: DataRef, tag: string, payload: string, source: SourceSpan): string {
    this.#use(type, source);
    const variant = this.#tagged.get(type)!.variants.get(tag)!;
    return `${variant.className}(${payload})`;
  }

  tag(object: string, type: DataRef, source: SourceSpan): string {
    this.#use(type, source);
    return `${object}.${this.#tagged.get(type)!.discriminant}`;
  }

  match(
    subject: string,
    type: DataRef,
    arms: readonly {
      readonly tag: string;
      readonly payload?: string;
      readonly body: string[];
      readonly fallsThrough: boolean;
    }[],
    source: SourceSpan
  ): string[] {
    this.#use(type, source);
    const meta = this.#tagged.get(type)!;
    const out = [`switch (${subject}) {`];
    for (const arm of arms) {
      const variantClass = meta.variants.get(arm.tag)!.className;
      const pattern =
        arm.payload === undefined
          ? `${variantClass}()`
          : arm.payload === meta.payloadField
            ? `${variantClass}(:final ${arm.payload})`
            : `${variantClass}(${meta.payloadField}: final ${arm.payload})`;
      out.push(`case ${pattern}:`, ...arm.body);
      if (arm.fallsThrough) out.push('break;');
    }
    out.push('}');
    return out;
  }

  declarations(): string[] {
    const out: string[] = [];
    for (let index = 0; index < this.#types.length; index++) {
      const ref: DataRef = `data:${index}`;
      if (!this.#used.has(ref)) continue;
      const data = this.#types[index]!;
      if (data.kind === 'record') {
        const className = this.#records.get(ref)!;
        out.push(`final class ${className} {`);
        if (data.fields.length === 0) {
          out.push(`const ${className}();`);
        } else {
          const parameters: string[] = [];
          const initializers: string[] = [];
          for (const field of data.fields) {
            const optional = lookupDataType(this.#types, field.type)?.kind === 'presence';
            if (this.#isTokens(field.type)) {
              parameters.push(`required List<String> ${field.name}`);
              initializers.push(`${field.name} = List<String>.unmodifiable(${field.name})`);
            } else if (this.#isOptionalTokens(field.type)) {
              parameters.push(`List<String>? ${field.name}`);
              initializers.push(
                `${field.name} = ${field.name} == null ? null : List<String>.unmodifiable(${field.name})`
              );
            } else if (optional) {
              parameters.push(`this.${field.name}`);
            } else {
              parameters.push(`required this.${field.name}`);
            }
          }
          const header = `${initializers.length ? '' : 'const '}${className}({${parameters.join(', ')}})`;
          out.push(
            initializers.length ? `${header} : ${initializers.join(', ')};` : `${header};`,
            '',
            ...data.fields.map(
              (field) => `final ${this.valueType(field.type, field.source)} ${field.name};`
            )
          );
        }
        const checks = data.fields.map((field) => {
          const lhs = field.name === 'other' ? 'this.other' : field.name;
          return this.#isTokens(field.type) || this.#isOptionalTokens(field.type)
            ? `sameTokens(${lhs}, other.${field.name})`
            : `${lhs} == other.${field.name}`;
        });
        const hashTerms = data.fields.map((field) => {
          const lhs = field.name === 'other' ? 'this.other' : field.name;
          if (this.#isTokens(field.type)) return `Object.hashAll(${lhs})`;
          if (this.#isOptionalTokens(field.type)) {
            return `(${lhs} == null ? null : Object.hashAll(${lhs}!))`;
          }
          return lhs;
        });
        const hashExpr =
          data.fields.length === 0
            ? `(${className}).hashCode`
            : data.fields.length < 20
              ? `Object.hash(${[className, ...hashTerms].join(', ')})`
              : `Object.hashAll([${[className, ...hashTerms].join(', ')}])`;
        out.push(
          '',
          '@override',
          `bool operator ==(Object other) => ${[`other is ${className}`, ...checks].join(' && ')};`,
          '',
          '@override',
          `int get hashCode => ${hashExpr};`,
          '}',
          ''
        );
      } else if (data.kind === 'tagged') {
        const meta = this.#tagged.get(ref)!;
        out.push(
          `sealed class ${meta.className} {`,
          `const ${meta.className}();`,
          '',
          `String get ${meta.discriminant};`,
          '}',
          ''
        );
        for (const item of data.cases) {
          const variant = meta.variants.get(item.tag)!;
          const payloadType = this.valueType(item.payload, item.source);
          const payloadField = meta.payloadField;
          out.push(
            `final class ${variant.className} extends ${meta.className} {`,
            `const ${variant.className}(this.${payloadField});`,
            '',
            `final ${payloadType} ${payloadField};`,
            '',
            '@override',
            `String get ${meta.discriminant} => ${dartString(item.tag)};`,
            '',
            '@override',
            `bool operator ==(Object other) => other is ${variant.className} && ${payloadField} == other.${payloadField};`,
            '',
            '@override',
            `int get hashCode => Object.hash(${variant.className}, ${payloadField});`,
            '}',
            ''
          );
        }
      }
    }
    return out;
  }
}

function createDialect(types: readonly DataType[], data: DartData): Dialect {
  return {
    host: HOST,
    types,
    literal: dartLiteral,
    equal: (left, right, type, source) => data.equal(left, right, type, source),
    hasValue: (value) => `${value} != null`,
    local: (name, value) => `final ${name} = ${value};`,
    join: (name, binding) => `${data.valueType(binding.type, binding.source)} ${name};`,
    workingCopy: (name, value) => `var ${name} = ${value};`,
    record: (type, fields, source) => data.record(type, fields, source),
    member: (object, field, type, source) => data.member(object, field, type, source),
    tagged: (type, tag, payload, source) => data.tagged(type, tag, payload, source),
    tag: (object, type, source) => data.tag(object, type, source),
    match: (subject, type, arms, source) => data.match(subject, type, arms, source),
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
    CLASS_RESERVED,
    'Dart reserves this type name.',
    ir.source,
    [ir.id]
  );

  const stateClass = `${ir.name}State`;
  const handleClass = `${ir.name}Handle`;
  const data = new DartData(description.name, ir.name, stateClass, handleClass, unit.types);
  const dialect = createDialect(unit.types, data);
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
  const fixed = ir.props.filter((prop) => prop.controlMode === 'fixed-instance');
  const signals = new Map(ir.signals.map((signal) => [signal.id, signal]));
  const callback = (signal: string) =>
    eventName(description.framework.eventNames, signals.get(signal)!.name);
  const hasHandle = ir.projections.length > 0 || ir.actions.length > 0;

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
    new Names([
      ...DART_WORDS,
      ...STATE_MEMBERS,
      ...SUPPORT,
      ...data.reservedNames,
      inputsMember,
      ...members.values(),
    ]);

  const callee = (fn: string, receiver = ''): Callee => {
    const behavior = behaviors.get(fn)!;
    const inline = realizations.get(fn)?.inline;
    return inline
      ? { inline, params: behavior.params, type: behavior.binding.type }
      : {
          call: (args) => `${receiver}${members.get(fn)!}(${args.join(', ')})`,
          type: behavior.binding.type,
        };
  };
  const read = (id: string) =>
    props.has(id) ? `${inputsMember}.${props.get(id)!.name}` : members.get(id)!;
  const typeOf = (id: string) => props.get(id)?.type ?? fieldTypes.get(id)!;
  const printer = new Printer(dialect, { read, typeOf, behavior: (fn) => callee(fn) });
  const handlePrinter = new Printer(dialect, {
    read: (id) => `_state.${read(id)}`,
    typeOf,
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

  // The widget is its configuration: inputs and listeners.
  const body: string[] = [`class ${ir.name} extends StatefulWidget {`];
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
    declarations.push(`final ${data.valueType(prop.type, prop.source)} ${prop.name};`);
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
      `final ${signal.type === 'unit' ? 'VoidCallback' : `ValueChanged<${data.valueType(signal.type, signal.source)}>`}? ${name};`
    );
  }
  body.push(`const ${ir.name}({${parameters.join(', ')}});`, '', ...declarations, '');
  body.push('@override', `State<${ir.name}> createState() => ${stateClass}();`, '}', '');

  // The State holds private fields and behaviors; `handle` exposes the imperative surface.
  body.push(`class ${stateClass} extends State<${ir.name}> {`);
  if (fixed.length) body.push(`late ${ir.name} ${inputsMember};`);
  if (hasHandle) body.push(`late final ${handleClass} handle = ${handleClass}._(this);`);
  const starts: string[] = fixed.length ? [`${inputsMember} = widget;`] : [];
  for (const { binding, init } of ir.fields) {
    const type = data.valueType(binding.type, binding.source);
    const immutable = facts.written.has(binding.id) ? '' : 'final ';
    const member = members.get(binding.id)!;
    const constant =
      realizations.get(init)?.inline !== undefined && facts.behaviors.get(init)!.reads.size === 0;
    if (constant) body.push(`${immutable}${type} ${member} = ${invoke(init, binding.source)};`);
    else {
      // State starts once, from the first inputs and the fields declared before it.
      body.push(`late ${immutable}${type} ${member};`);
      starts.push(`${member} = ${invoke(init, binding.source)};`);
    }
  }
  if (starts.length)
    body.push('', '@override', 'void initState() {', 'super.initState();', ...starts, '}');
  if (fixed.length) {
    const checks = fixed.map(
      (prop) =>
        `if ((${inputsMember}.${prop.name} == null) != (widget.${prop.name} == null)) { throw ArgumentError(${dartString(`Fixed-instance input "${prop.name}" cannot change presence.`)}); }`
    );
    body.push(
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
    const structured =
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
    const signature = paramBindings
      .map(
        ({ binding, name: paramName }) =>
          `${data.valueType(binding.type, binding.source)} ${paramName}`
      )
      .join(', ');
    const lines = printer.body(structured, paramBindings, names, {
      ...terms,
      leave: (value) => (value === undefined ? ['return;'] : [`return ${value};`]),
    });
    body.push(
      '',
      `${data.returnType(behavior.binding.type, behavior.binding.source)} ${name}(${signature}) {`,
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
        typeOf,
        input: (id) => (props.has(id) ? read(id) : undefined),
        behavior: callee,
        terms,
      },
      names
    );
    const signature = printed.params
      .map(({ binding, name }) => `${data.valueType(binding.type, binding.source)} ${name}`)
      .join(', ');
    body.push(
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
    if (node.activate !== undefined || node.disabled !== undefined) {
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
    }
    return content;
  };
  body.push(
    '',
    '@override',
    'Widget build(BuildContext context) {',
    `return ${element(ir.view)};`,
    '}',
    '}'
  );

  if (hasHandle) {
    body.push(
      '',
      `class ${handleClass} {`,
      `${handleClass}._(this._state);`,
      '',
      `final ${stateClass} _state;`
    );
    for (const { name, fn } of ir.projections) {
      const behavior = behaviors.get(fn)!;
      body.push(
        '',
        `${data.valueType(behavior.binding.type, behavior.binding.source)} get ${name} {`,
        `if (!_state.mounted) { throw StateError('This component has been disposed.'); }`,
        `return ${invokeFromHandle(fn, behavior.binding.source)};`,
        '}'
      );
    }
    for (const { name, fn } of ir.actions) {
      const behavior = behaviors.get(fn)!;
      const paramNames = new Names([
        ...DART_WORDS,
        ...OBJECT_MEMBERS,
        ...SUPPORT,
        ...data.reservedNames,
        '_state',
      ]);
      const params = behavior.params.map((param) => ({
        type: data.valueType(param.type, param.source),
        name: paramNames.take(param.name),
      }));
      const signature = params.map((param) => `${param.type} ${param.name}`).join(', ');
      const args = params.map((param) => param.name).join(', ');
      body.push('', `ActionDispatch ${name}(${signature}) => _state.${members.get(fn)!}(${args});`);
    }
    body.push('}');
  }

  const dataDeclarations = data.declarations();
  const usesSupport =
    segments.size !== 0 ||
    ir.actions.length !== 0 ||
    data.usesSameTokens ||
    viewBindings(ir.view).some((binding) => binding.role === 'style');
  const out: string[] = [`import 'package:flutter/widgets.dart';`, ''];
  if (usesSupport) out.push(`import ${dartString(options.support ?? 'proto_support.dart')};`, '');
  out.push(...dataDeclarations, ...body);
  return `${out.join('\n')}\n`;
}
