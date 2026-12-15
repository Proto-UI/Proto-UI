/** Extern binding manifest validation and lookup for five targets and the Flutter probe. */
import type { ExternIR, SourceSpan } from '../ir.ts';
import { reject } from './validate.ts';

export interface EsmBinding {
  readonly module: string;
  readonly export: string;
}
export interface GpuiBinding {
  readonly path: string;
}
export interface FlutterBinding {
  readonly import: string;
  readonly name: string;
}

interface TargetBindingMap {
  react: EsmBinding;
  gpui: GpuiBinding;
  vue2: EsmBinding;
  vue3: EsmBinding;
  'web-components': EsmBinding;
  flutter: FlutterBinding;
}

const ESM_FIELDS = ['module', 'export'] as const;
const REQUIRED_FIELDS = {
  react: ESM_FIELDS,
  gpui: ['path'],
  vue2: ESM_FIELDS,
  vue3: ESM_FIELDS,
  'web-components': ESM_FIELDS,
  flutter: ['import', 'name'],
} as const;

export type EsmTarget = 'react' | 'vue2' | 'vue3' | 'web-components';
export type EsmExternBindings = Readonly<Record<string, EsmBinding>>;
type BindingTable<T extends keyof TargetBindingMap> = Readonly<Record<string, TargetBindingMap[T]>>;
export type ReactExternBindings = BindingTable<'react'>;
export type GpuiExternBindings = BindingTable<'gpui'>;
export type FlutterExternBindings = BindingTable<'flutter'>;
export type ExternBindingTarget = keyof TargetBindingMap;
export type ExternBindingDocument = { readonly [T in ExternBindingTarget]?: BindingTable<T> };

export function isEsmTarget(target: ExternBindingTarget): target is EsmTarget {
  return REQUIRED_FIELDS[target] === ESM_FIELDS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasExactNonEmptyStrings(value: unknown, fields: readonly string[]): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => typeof value[field] === 'string' && value[field].length > 0)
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
    if (!name || !hasExactNonEmptyStrings(entry, fields)) {
      throw new Error(
        `The ${target} binding for ${JSON.stringify(name)} must declare ${fields.join(' and ')}.`
      );
    }
  }
  return table as BindingTable<T>;
}

export function requireExternBinding<T extends keyof TargetBindingMap>(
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
  return hasExactNonEmptyStrings(entry, REQUIRED_FIELDS[target])
    ? (entry as TargetBindingMap[T])
    : reject(
        'extern-unbound',
        source,
        `Register extern ${JSON.stringify(extern.name)} for target ${target}.`,
        callPath
      );
}
