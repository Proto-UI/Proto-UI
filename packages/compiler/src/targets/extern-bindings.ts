/** Extern binding manifest validation and lookup for five targets and the Flutter probe. */
import type { ExternIR, ProtoTarget, SourceSpan } from '../ir.ts';
import { reject } from './validate.ts';

const ESM_FIELDS = ['module', 'export'] as const;
const REQUIRED_FIELDS = {
  react: ESM_FIELDS,
  gpui: ['path'],
  vue2: ESM_FIELDS,
  vue3: ESM_FIELDS,
  'web-components': ESM_FIELDS,
  flutter: ['import', 'name'],
} as const satisfies Record<ProtoTarget, readonly string[]>;

type TargetBindingMap = {
  [T in ProtoTarget]: Readonly<Record<(typeof REQUIRED_FIELDS)[T][number], string>>;
};
export type EsmBinding = Readonly<Record<(typeof ESM_FIELDS)[number], string>>;
export type GpuiBinding = TargetBindingMap['gpui'];
export type FlutterBinding = TargetBindingMap['flutter'];
export type EsmTarget = {
  [T in ProtoTarget]: TargetBindingMap[T] extends EsmBinding ? T : never;
}[ProtoTarget];
export type EsmExternBindings = Readonly<Record<string, EsmBinding>>;
type BindingTable<T extends ProtoTarget> = Readonly<Record<string, TargetBindingMap[T]>>;
export type ReactExternBindings = BindingTable<'react'>;
export type GpuiExternBindings = BindingTable<'gpui'>;
export type FlutterExternBindings = BindingTable<'flutter'>;
export type ExternBindingTarget = ProtoTarget;
export type ExternBindingDocument = { readonly [T in ExternBindingTarget]?: BindingTable<T> };

export function isEsmTarget(target: ExternBindingTarget): target is EsmTarget {
  return REQUIRED_FIELDS[target] === ESM_FIELDS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasExactNonEmptyStrings<T extends ProtoTarget>(
  value: unknown,
  target: T
): value is TargetBindingMap[T] {
  const fields: readonly string[] = REQUIRED_FIELDS[target];
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every(
      (field) =>
        Object.hasOwn(value, field) && typeof value[field] === 'string' && value[field].length > 0
    )
  );
}

export function selectExternBindings<T extends ExternBindingTarget>(
  document: unknown,
  target: T,
  subject: string
): BindingTable<T> | undefined {
  if (
    !isRecord(document) ||
    Object.keys(document).some((key) => !Object.hasOwn(REQUIRED_FIELDS, key))
  ) {
    throw new Error(`${subject} invalid binding document.`);
  }
  if (!Object.hasOwn(document, target)) return undefined;
  const table = document[target];
  const fields: readonly string[] = REQUIRED_FIELDS[target];
  if (!isRecord(table)) throw new Error(`${target} binding table must be an object.`);
  for (const [name, entry] of Object.entries(table)) {
    if (!name || !hasExactNonEmptyStrings(entry, target)) {
      throw new Error(
        `The ${target} binding for ${JSON.stringify(name)} must declare ${fields.join(' and ')}.`
      );
    }
  }
  return table as BindingTable<T>;
}

export function requireExternBinding<T extends ProtoTarget>(
  extern: ExternIR,
  target: T,
  bindings: BindingTable<NoInfer<T>> | undefined,
  source: SourceSpan,
  callPath: readonly string[]
): TargetBindingMap[T] {
  if (!extern.targets.includes(target)) {
    return reject(
      'extern-unbound',
      source,
      `Extern ${extern.name} does not declare target ${target}.`,
      callPath
    );
  }
  const entry =
    bindings && Object.hasOwn(bindings, extern.name) ? bindings[extern.name] : undefined;
  return hasExactNonEmptyStrings(entry, target)
    ? entry
    : reject(
        'extern-unbound',
        source,
        `Register extern ${JSON.stringify(extern.name)} for target ${target}.`,
        callPath
      );
}
