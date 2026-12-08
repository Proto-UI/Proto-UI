import type { ExternIR, SourceSpan } from './component-ir.ts';
import { reject } from './validation/diagnostic.ts';

/** A JavaScript host binds an extern to an export of an ES module. */
interface EsmBinding {
  readonly module: string;
  readonly export: string;
}

interface TargetBinding {
  react: EsmBinding;
  vue3: EsmBinding;
  vue2: EsmBinding;
  'web-components': EsmBinding;
  gpui: { readonly path: string };
}

const esm = ['module', 'export'] as const;
// In the order of PROTO_TARGETS, which a message lists.
const requiredFields = {
  react: esm,
  gpui: ['path'],
  vue2: esm,
  vue3: esm,
  'web-components': esm,
} as const;
export type EsmTarget = Exclude<keyof TargetBinding, 'gpui'>;
export type EsmExternBindings = Readonly<Record<string, EsmBinding>>;

type BindingTable<Target extends keyof TargetBinding> = Readonly<
  Record<string, TargetBinding[Target]>
>;
export type ReactExternBindings = BindingTable<'react'>;
export type GpuiExternBindings = BindingTable<'gpui'>;
export type ExternBindingTarget = keyof TargetBinding;
/** A host binding document: one optional table per target, keyed by declared extern name. */
export type ExternBindingDocument = {
  readonly [Target in ExternBindingTarget]?: BindingTable<Target>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Check a host binding document and return the selected target's table. Only that
 * table is checked. `subject` names the document in a message, such as `--bindings`. */
export function selectExternBindings<Target extends ExternBindingTarget>(
  document: unknown,
  target: Target,
  subject: string
): BindingTable<Target> | undefined {
  if (
    !isRecord(document) ||
    Object.keys(document).some((key) => !Object.hasOwn(requiredFields, key))
  ) {
    throw new Error(
      `${subject} requires an object with optional tables named ${Object.keys(requiredFields).join(', ')}.`
    );
  }
  if (!Object.hasOwn(document, target)) return undefined;
  const table = document[target];
  if (!isRecord(table)) {
    throw new Error(`The ${target} binding table must be an object keyed by extern name.`);
  }
  const fields: readonly string[] = requiredFields[target];
  for (const [name, entry] of Object.entries(table)) {
    if (!name) throw new Error(`The ${target} binding table contains an empty extern name.`);
    if (
      !isRecord(entry) ||
      Object.keys(entry).length !== fields.length ||
      !fields.every((key) => {
        const value = Object.hasOwn(entry, key) ? entry[key] : undefined;
        return typeof value === 'string' && value.length > 0;
      })
    ) {
      throw new Error(
        `The ${target} binding for ${JSON.stringify(name)} requires exactly the nonempty string fields ${fields.join(', ')}.`
      );
    }
  }
  return table as BindingTable<Target>;
}

/** Resolve a reached extern by its declared public name in the selected target's table. */
export function requireExternBinding<Target extends keyof TargetBinding>(
  external: ExternIR,
  target: Target,
  bindings: BindingTable<NoInfer<Target>> | undefined,
  source: SourceSpan,
  callPath: readonly string[]
): TargetBinding[Target] {
  if (!external.targets.includes(target)) {
    return reject(
      'extern-unbound',
      source,
      `Extern ${JSON.stringify(external.name)} does not declare the ${target} target. Select a declared target or add a supported binding to the declaration and host.`,
      callPath
    );
  }
  const binding =
    bindings && Object.hasOwn(bindings, external.name) ? bindings[external.name] : undefined;
  const fields = requiredFields[target];
  if (
    binding == null ||
    typeof binding !== 'object' ||
    Array.isArray(binding) ||
    !fields.every((field) => {
      const value = Object.hasOwn(binding, field)
        ? (binding as Record<string, unknown>)[field]
        : undefined;
      return typeof value === 'string' && value.length > 0;
    })
  ) {
    return reject(
      'extern-unbound',
      source,
      `Register extern ${JSON.stringify(external.name)} in the ${target} host binding table with nonempty string fields ${fields.join(', ')}.`,
      callPath
    );
  }
  return binding;
}
