import { PROTO_TARGETS } from '../../frontend/types.ts';
import {
  INPUT_EVENTS,
  inputFields,
  lookupDataType,
  type Behavior,
  type Binding,
  type ComponentBody,
  type ComponentIR,
  type ContextKeyIR,
  type DataType,
  type ExternIR,
  type InputBinding,
  type SourceSpan,
} from '../component-ir.ts';
import { checkSignature } from './behavior.ts';
import { indexFamilies, indexPartEdges } from './anatomy.ts';
import { checkDelay } from './native-controls.ts';
import { checkTraits } from './traits.ts';
import { reject, requireType } from './diagnostic.ts';
import {
  checkBinding,
  checkDataTypes,
  checkStoredType,
  declarePublicName,
  id,
  list,
  literalType,
  location,
  member,
  name,
  resolve,
  shape,
  text,
  unique,
  type DataDeclarations,
} from './structure.ts';
import type { Declarations, ReadableField } from './value.ts';

export interface BodyDeclarations extends Declarations {
  readonly body: ComponentBody;
  readonly props: ReadonlyMap<string, InputBinding>;
}

export interface UnitDeclarations {
  readonly families: ReturnType<typeof indexFamilies>;
  readonly keys: ReadonlyMap<string, ContextKeyIR>;
  readonly bodies: ReadonlyMap<string, BodyDeclarations>;
}

const bodyLists = [
  'props',
  'consumes',
  'provides',
  'fields',
  'signals',
  'behaviors',
  'tasks',
  'created',
  'projections',
  'actions',
] as const;
const bodyMembers = ['id', 'name', 'source', 'view', ...bodyLists];
const unitMembers = ['version', 'types', 'keys', 'externs', 'components', ...bodyMembers];

function checkBodyShape(body: ComponentBody, root: boolean, parent?: SourceSpan): void {
  const source = location(body, 'component', parent);
  shape(
    body,
    root ? 'compilation unit' : 'linked component',
    source,
    root ? unitMembers : bodyMembers,
    [
      ...(root ? ['families'] : []),
      'nativeControl',
      'presentation',
      'anatomy',
      'prototypeName',
      'connections',
      'controlled',
      'observers',
      'unmounted',
      'traits',
      'rules',
      'materialRules',
    ]
  );
  id(body.id, 'component ID', source);
  name(body.name, 'component name', source, [body.id]);
  if (Object.hasOwn(body, 'prototypeName'))
    name(body.prototypeName, 'prototype metadata name', source, [body.id]);
  for (const key of bodyLists) list(body[key], key, source);
  for (const key of [
    'connections',
    'controlled',
    'observers',
    'unmounted',
    'rules',
    'materialRules',
    'presentation',
  ] as const) {
    if (!Object.hasOwn(body, key)) continue;
    list(body[key], key, source);
    if (!body[key]!.length)
      reject('ir-shape', source, `Omit ${key} when a component has none.`, [body.id]);
  }
}

function indexExterns(ir: ComponentIR): ReadonlyMap<string, ExternIR> {
  list(ir.externs, 'extern declarations', ir.source);
  const externs = new Map<string, ExternIR>();
  for (const entry of ir.externs) {
    const binding = member(entry, 'binding') as Binding;
    checkBinding(binding, ir.source, ir.types);
    checkStoredType(binding.type, ir.types, binding.source);
    const source = binding.source;
    shape(
      entry,
      'extern declaration',
      source,
      ['binding', 'name', 'params', 'effect', 'lifetime', 'async', 'targets'],
      ['intrinsic']
    );
    name(entry.name, 'extern registration name', source, [binding.id]);
    if (externs.has(binding.id))
      reject(
        'duplicate-binding',
        source,
        `Extern ID ${JSON.stringify(binding.id)} is declared twice.`,
        [binding.id]
      );
    if (
      entry.effect !== 'after-state-commit' ||
      entry.lifetime !== 'task' ||
      entry.async !== true
    ) {
      reject(
        'ir-shape',
        source,
        'An async task extern requires the after-state-commit effect, task lifetime and async: true.',
        [binding.id]
      );
    }
    list(entry.targets, 'extern targets', source);
    const targets = new Set<string>();
    for (const target of entry.targets) {
      if (!PROTO_TARGETS.includes(target))
        reject('ir-shape', source, 'The extern declares an unknown target.', [binding.id]);
      if (targets.has(target))
        reject('duplicate-name', source, `The extern repeats target ${JSON.stringify(target)}.`, [
          binding.id,
        ]);
      targets.add(target);
    }
    list(entry.params, 'extern parameters', source);
    const params = new Set<string>();
    for (const param of entry.params) {
      checkBinding(param, source, ir.types);
      checkStoredType(param.type, ir.types, param.source);
      unique(params, param.id, 'Extern parameter', param.source);
    }
    if (Object.hasOwn(entry, 'intrinsic')) checkDelay(entry, ir.types);
    externs.set(binding.id, entry);
  }
  return externs;
}

function indexBody(
  body: ComponentBody,
  types: readonly DataType[],
  data: DataDeclarations,
  families: ReturnType<typeof indexFamilies>,
  keys: ReadonlyMap<string, ContextKeyIR>,
  externs: ReadonlyMap<string, ExternIR>
): BodyDeclarations {
  const { source } = body;
  const ids = new Set<string>();
  const props = new Map<string, InputBinding>();
  const propsById = new Map<string, InputBinding>();
  const signalNames = new Map<string, Binding>();
  const values = new Map<string, ReadableField>();
  const signals = new Map<string, Binding>();
  const functions = new Map<string, Behavior>();
  function declare(binding: Binding): void {
    unique(ids, binding.id, 'Component binding', binding.source);
  }
  for (const prop of body.props) {
    checkBinding(prop, source, types, true);
    checkStoredType(prop.type, types, prop.source);
    const optional = lookupDataType(types, prop.type)?.kind === 'presence';
    if (
      Object.hasOwn(prop, 'controlMode') &&
      (!optional || (prop.controlMode !== 'fixed-instance' && prop.controlMode !== 'dynamic'))
    ) {
      reject(
        'ir-shape',
        prop.source,
        'Only an optional presence input can declare a fixed-instance or dynamic control mode.',
        [prop.id]
      );
    }
    if (Object.hasOwn(prop, 'options')) {
      list(prop.options, 'enum options', prop.source);
      const options = prop.options!;
      for (const key of options) text(key, 'enum option', prop.source);
      if (prop.type !== 'text' || !options.length || new Set(options).size !== options.length)
        reject('ir-shape', prop.source, 'A text enum requires distinct options.');
    }
    if (Object.hasOwn(prop, 'default')) {
      if (optional)
        reject(
          'ir-shape',
          prop.source,
          'An optional presence input cannot declare a schema default.',
          [prop.id]
        );
      requireType(
        literalType(prop.default!, prop.source, [prop.id]),
        prop.type,
        'Prop default',
        prop.source,
        [prop.id]
      );
    }
    if (
      prop.options &&
      prop.default &&
      (prop.default.kind !== 'text' || !prop.options.includes(prop.default.value))
    )
      reject('ir-shape', prop.source, 'Enum default outside its options.');
    declare(prop);
    declarePublicName(props, prop.name, prop, 'Public prop');
    propsById.set(prop.id, prop);
    values.set(prop.id, { kind: 'prop', binding: prop });
  }
  for (const read of body.consumes) {
    const binding = member(read, 'binding') as Binding;
    checkBinding(binding, source, types);
    checkStoredType(binding.type, types, binding.source);
    shape(read, 'consumed Context', binding.source, ['key', 'binding']);
    const key = resolve(keys, read.key, 'Consumed Context key', binding.source, body.id);
    requireType(binding.type, key.binding.type, 'Consumed Context binding', binding.source, [
      binding.id,
      read.key,
    ]);
    declare(binding);
    values.set(binding.id, { kind: 'context', binding });
  }
  for (const field of body.fields) {
    const binding = member(field, 'binding') as Binding;
    checkBinding(binding, source, types);
    checkStoredType(binding.type, types, binding.source);
    shape(field, 'instance field', binding.source, ['kind', 'binding', 'init']);
    if (field.kind !== 'state' && field.kind !== 'capture') {
      reject(
        'ir-shape',
        binding.source,
        'An instance field must declare state or capture storage.',
        [binding.id]
      );
    }
    declare(binding);
    id(field.init, 'field initializer', binding.source);
    values.set(binding.id, { kind: field.kind, binding });
  }
  for (const signal of body.signals) {
    checkBinding(signal, source, types);
    checkStoredType(signal.type, types, signal.source);
    declare(signal);
    declarePublicName(signalNames, signal.name, signal, 'Public signal');
    signals.set(signal.id, signal);
  }
  const pairedProps = new Set<string>();
  const pairedSignals = new Set<string>();
  const pairedStates = new Set<string>();
  for (const pair of body.controlled ?? []) {
    const at = location(pair, 'controlled pair', source);
    shape(pair, 'controlled pair', at, ['prop', 'signal', 'source'], ['local'], [body.id]);
    const prop = resolve(propsById, pair.prop, 'Controlled prop', at, body.id);
    const presence = lookupDataType(types, prop.type);
    if (presence?.kind !== 'presence') {
      reject('ir-shape', at, 'A controlled pair requires an optional presence input.', [
        body.id,
        prop.id,
      ]);
    }
    const signal = resolve(signals, pair.signal, 'Controlled request signal', at, body.id);
    requireType(signal.type, presence.value, 'Controlled request signal payload', at, [
      body.id,
      prop.id,
      signal.id,
    ]);
    if (pairedProps.has(prop.id)) {
      reject(
        'duplicate-binding',
        at,
        `Controlled prop ${JSON.stringify(prop.id)} is already paired with a request signal.`,
        [body.id, prop.id]
      );
    }
    if (pairedSignals.has(signal.id)) {
      reject(
        'duplicate-binding',
        at,
        `Request signal ${JSON.stringify(signal.id)} is already paired with a controlled prop.`,
        [body.id, signal.id]
      );
    }
    if (Object.hasOwn(pair, 'local')) {
      const state = resolve(values, pair.local!, 'Controlled local state', at, body.id);
      if (prop.controlMode !== 'dynamic' || state.kind !== 'state')
        reject('ir-shape', at, 'A local ownership binding needs a dynamic input and owned state.', [
          prop.id,
          pair.local!,
        ]);
      requireType(state.binding.type, presence.value, 'Controlled local state', at, [
        prop.id,
        pair.local!,
      ]);
      unique(pairedStates, pair.local!, 'Controlled state', at);
    }
    pairedProps.add(prop.id);
    pairedSignals.add(signal.id);
  }
  for (const fn of body.behaviors) {
    checkSignature(fn, source, types);
    declare(fn.binding);
    functions.set(fn.binding.id, fn);
  }
  const tasks = new Map<string, Behavior>();
  for (const task of body.tasks) {
    const at = location(task, 'owned task', source);
    shape(task, 'owned task', at, ['fn', 'policy', 'source'], ['lifetime']);
    const fn = resolve(functions, task.fn, 'Owned task behavior', at, body.id);
    if (fn.phase !== 'task')
      reject(
        'invalid-phase',
        at,
        `Owned task ${JSON.stringify(task.fn)} requires a task-phase behavior.`,
        [body.id, task.fn]
      );
    if (task.policy !== 'latest' && task.policy !== 'parallel' && task.policy !== 'serial') {
      reject('ir-shape', at, 'An owned task needs a latest, parallel or serial policy.', [
        body.id,
        task.fn,
      ]);
    }
    if (tasks.has(task.fn))
      reject(
        'duplicate-binding',
        at,
        `Owned task ${JSON.stringify(task.fn)} is registered twice.`,
        [body.id, task.fn]
      );
    tasks.set(task.fn, fn);
  }
  for (const fn of functions.values()) {
    if (fn.phase === 'task' && !tasks.has(fn.binding.id)) {
      reject(
        'unknown-binding',
        fn.binding.source,
        'A task-phase behavior needs an owned task declaration and scheduling policy.',
        [body.id, fn.binding.id]
      );
    }
  }
  function callback(key: string, at: SourceSpan, label: string, unit = true): void {
    const fn = resolve(functions, key, label, at, body.id);
    if (fn.phase !== 'action')
      reject('invalid-phase', at, `${label} requires an action.`, [body.id, key]);
    if (fn.params.length) reject('wrong-arity', at, `${label} takes no arguments.`, [body.id, key]);
    if (unit) requireType(fn.binding.type, 'unit', label, at, [body.id, key]);
  }
  for (const key of body.created) callback(key, source, 'Created action', false);
  for (const key of body.unmounted ?? []) callback(key, source, 'View cleanup');
  for (const observer of body.observers ?? []) {
    const at = location(observer, 'change observer', source);
    shape(observer, 'change observer', at, ['watched', 'fn', 'source']);
    callback(observer.fn, at, 'Change observer');
    list(observer.watched, 'watched values', at);
    if (!observer.watched.length)
      reject('ir-shape', at, 'An observer needs a watched value.', [body.id]);
    for (const read of observer.watched) {
      const value = resolve(functions, read, 'Watched value', at, body.id);
      if (value.phase !== 'pure')
        reject('invalid-phase', at, 'A watched value requires a pure read.', [body.id, read]);
      if (value.params.length)
        reject('wrong-arity', at, 'A watched read takes no arguments.', [body.id, read]);
    }
  }
  for (const connection of body.connections ?? []) {
    const at = location(connection, 'event connection', source);
    shape(
      connection,
      'event connection',
      at,
      ['event', 'fn', 'source'],
      ['scope', 'payload', 'response'],
      [body.id]
    );
    if (!INPUT_EVENTS.includes(connection.event))
      reject('ir-shape', at, 'Unknown semantic input event.', [body.id]);
    if (
      Object.hasOwn(connection, 'scope') &&
      (connection.scope !== 'global' || connection.event.startsWith('press.'))
    )
      reject('ir-shape', at, 'Global scope requires a key or pointer input.', [body.id]);
    if (Object.hasOwn(connection, 'payload')) {
      const expected = inputFields(connection.event);
      const record = lookupDataType(types, connection.payload!);
      if (
        !expected ||
        record?.kind !== 'record' ||
        record.fields.length !== Object.keys(expected).length ||
        !record.fields.every(
          (field) => Object.hasOwn(expected, field.name) && field.type === expected[field.name]
        )
      )
        reject('type-mismatch', at, `Invalid facts record for ${connection.event}.`, [body.id]);
    }
    const fn = resolve(functions, connection.fn, 'Connected action', at, body.id);
    if (fn.phase !== 'action')
      reject('invalid-phase', at, 'An event connection must reference an action.', [
        body.id,
        connection.fn,
      ]);
    requireType(fn.binding.type, 'unit', 'Connected action outcome', at, [body.id, connection.fn]);
    const entries = [fn];
    if (Object.hasOwn(connection, 'response')) {
      const response = connection.response!;
      shape(response, 'input response', at, ['kind', 'when'], [], [body.id]);
      if (response.kind !== 'prevent-default')
        reject('illegal-effect', at, 'Unknown input response capability.', [body.id]);
      const when = resolve(functions, response.when, 'Input response predicate', at, body.id);
      if (
        when.phase !== 'pure' ||
        when.dependencies.some(
          (id) => values.get(id)?.kind !== 'state' && values.get(id)?.kind !== 'capture'
        )
      )
        reject(
          'illegal-effect',
          at,
          'An input response requires a pure predicate over event facts and committed state.',
          [body.id, response.when]
        );
      requireType(when.binding.type, 'bool', 'Input response predicate', at, [
        body.id,
        response.when,
      ]);
      entries.push(when);
    }
    for (const entry of entries) {
      if (
        entry.params.length > 1 ||
        (entry.params.length && entry.params[0]!.type !== connection.payload)
      )
        reject(
          'wrong-arity',
          at,
          'An input entry takes zero arguments or its declared facts record.',
          [body.id, entry.binding.id]
        );
    }
    if (connection.payload && !entries.some((entry) => entry.params.length))
      reject('ir-shape', at, 'Omit the payload when no input entry takes event facts.', [body.id]);
  }
  checkTraits(body, functions, values);
  return {
    body,
    types,
    ...data,
    partEdges: indexPartEdges(body, families, types, functions),
    props,
    values,
    signals,
    functions,
    tasks,
    externs,
  };
}

/** Index all schemas before inspecting any child invocation, irrespective of declaration order. */
export function indexUnit(ir: ComponentIR): UnitDeclarations {
  checkBodyShape(ir, true);
  const { source, types } = ir;
  if (ir.version !== 5)
    reject('ir-shape', source, 'This component IR receiver requires version 5.');
  const data = checkDataTypes(types, source);
  const externs = indexExterns(ir);
  const families = indexFamilies(ir);
  list(ir.keys, 'Context keys', source);
  list(ir.components, 'linked components', source);
  const keys = new Map<string, ContextKeyIR>();
  const exports = new Map<string, Pick<Binding, 'id' | 'source'>>();
  for (const key of ir.keys) {
    const binding = member(key, 'binding') as Binding;
    checkBinding(binding, source, types);
    checkStoredType(binding.type, types, binding.source);
    shape(key, 'Context key declaration', binding.source, ['binding', 'debugName'], ['exportName']);
    text(key.debugName, 'Context key debug name', binding.source, [binding.id]);
    if (keys.has(binding.id))
      reject(
        'duplicate-binding',
        binding.source,
        `Context key ${JSON.stringify(binding.id)} is declared twice.`,
        [binding.id]
      );
    keys.set(binding.id, key);
    if (Object.hasOwn(key, 'exportName')) {
      name(key.exportName, 'Context key export name', binding.source, [binding.id]);
      declarePublicName(exports, key.exportName!, binding, 'Compilation unit export');
    }
  }
  const bodies = new Map<string, BodyDeclarations>();
  function addBody(body: ComponentBody): void {
    if (bodies.has(body.id))
      reject(
        'duplicate-binding',
        body.source,
        `Component ID ${JSON.stringify(body.id)} is declared twice.`,
        [body.id]
      );
    declarePublicName(exports, body.name, body, 'Compilation unit export');
    bodies.set(body.id, indexBody(body, types, data, families, keys, externs));
  }
  addBody(ir);
  for (const body of ir.components) {
    checkBodyShape(body, false, source);
    addBody(body);
  }
  return { keys, bodies, families };
}
