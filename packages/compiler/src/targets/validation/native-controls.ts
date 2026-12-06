import { PROTO_TARGETS } from '../../frontend/types.ts';
import {
  lookupDataType,
  nativeControls,
  type Behavior,
  type ComponentBody,
  type DataType,
  type ExternIR,
  type ValueType,
} from '../component-ir.ts';
import { reject } from './diagnostic.ts';
import { list, location, member, name, resolve, shape } from './structure.ts';

type Domain =
  | string
  | { record: Record<string, Domain> }
  | { tagged: Record<string, Record<string, Domain>> };
const option = (value: Domain): Domain => ({ tagged: { none: {}, some: { value } } });
const facts: Record<keyof typeof nativeControls, Domain> = {
  'file-picker': { record: { count: 'number', totalBytes: 'number', names: 'text-list' } },
  'image-view': 'text',
  'text-control': {
    record: {
      type: 'text',
      value: 'text',
      composing: 'bool',
      data: option('text'),
      inputType: option('text'),
      selection: option({ record: { start: 'number', end: 'number', direction: 'text' } }),
    },
  },
};
export function matches(types: readonly DataType[], type: ValueType, domain: Domain): boolean {
  const data = lookupDataType(types, type);
  if (typeof domain === 'string')
    return domain === 'optional-text'
      ? data?.kind === 'presence' && data.value === 'text'
      : domain === 'text-list'
        ? data?.kind === 'text-list'
        : domain.startsWith('=')
          ? data?.kind === 'text-literal' && data.value === domain.slice(1)
          : type === domain;
  if ('record' in domain)
    return (
      data?.kind === 'record' &&
      data.fields.length === Object.keys(domain.record).length &&
      data.fields.every(
        (f) =>
          Object.hasOwn(domain.record, f.name) && matches(types, f.type, domain.record[f.name]!)
      )
    );
  return (
    data?.kind === 'tagged' &&
    data.discriminant === 'kind' &&
    data.cases.length === Object.keys(domain.tagged).length &&
    data.cases.every(
      (c) =>
        Object.hasOwn(domain.tagged, c.tag) &&
        matches(types, c.payload, { record: domain.tagged[c.tag]! })
    )
  );
}
export function checkDelay(entry: ExternIR, types: readonly DataType[]) {
  if (
    entry.intrinsic !== 'delay' ||
    entry.name !== 'delay' ||
    !PROTO_TARGETS.every((target) => entry.targets.includes(target)) ||
    entry.params.length !== 1 ||
    entry.params[0]?.type !== 'number' ||
    !matches(types, entry.binding.type, {
      tagged: { ok: { value: 'number' }, err: { error: '=invalid-duration' } },
    })
  )
    reject(
      'type-mismatch',
      entry.binding.source,
      'An owned delay takes milliseconds and returns Result<number, invalid-duration>.',
      [entry.binding.id]
    );
}
export function checkNativeControl(
  body: ComponentBody,
  types: readonly DataType[],
  functions: ReadonlyMap<string, Behavior>
) {
  const native = body.nativeControl;
  const root = body.view.kind === 'element' && body.view.tag === 'native-control';
  if (!Object.hasOwn(body, 'nativeControl')) {
    if (root) reject('ir-shape', body.view.source, 'Bind the native renderer to its declaration.');
    return;
  }
  const at = location(native, 'native control', body.source);
  const kind = member(native, 'kind');
  if (!native || typeof kind !== 'string' || !Object.hasOwn(nativeControls, kind) || !root)
    reject('ir-shape', at, 'A native declaration requires its own native root.', [body.id]);
  const text = native.kind === 'text-control';
  shape(
    native,
    'native control',
    at,
    ['kind', 'source', 'inputs', ...(text ? ['lineMode'] : [])],
    ['callback', ...(native.kind === 'file-picker' ? ['reset'] : [])]
  );
  if (text && native.lineMode !== 'single' && native.lineMode !== 'multiline')
    reject('ir-shape', at, 'Invalid text line mode.');
  const schema: Readonly<Record<string, string>> = nativeControls[native.kind].inputs;
  list(native.inputs, 'native inputs', at);
  const seen = new Set<string>();
  for (const input of native.inputs) {
    const site = location(input, 'native input', at);
    shape(input, 'native input', site, ['name', 'fn', 'source']);
    name(input.name, 'native input name', site);
    const fn = resolve(functions, input.fn, 'native input', site, body.id);
    if (
      seen.has(input.name) ||
      !Object.hasOwn(schema, input.name) ||
      fn.phase !== 'pure' ||
      fn.params.length ||
      !matches(types, fn.binding.type, schema[input.name]!)
    )
      reject('type-mismatch', site, `Invalid native input ${input.name}.`, [body.id, input.fn]);
    seen.add(input.name);
  }
  if (native.kind === 'image-view' && !seen.has('src'))
    reject('ir-shape', at, 'An image requires a source binding.');
  if (Object.hasOwn(native, 'callback')) {
    const fn = resolve(functions, native.callback!, 'native callback', at, body.id);
    if (
      fn.phase !== 'action' ||
      fn.binding.type !== 'unit' ||
      fn.params.length !== 1 ||
      !matches(types, fn.params[0]!.type, facts[native.kind])
    )
      reject('type-mismatch', at, 'Native callbacks receive their immutable host facts.', [
        body.id,
        fn.binding.id,
      ]);
  }
  if (Object.hasOwn(native, 'reset')) {
    name(native.reset, 'file reset method', at);
    if (
      [...body.actions, ...body.projections].some((e) => e.name === native.reset) ||
      body.traits?.focus?.command === native.reset
    )
      reject('duplicate-name', at, 'The picker reset requires its own public method.');
  }
}
