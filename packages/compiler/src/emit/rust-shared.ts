/** What one Rust module takes from the modules of its shared declarations. */
import type { ComponentIR } from '../ir.ts';
import { sharedDeclaration, type SharedModules } from '../shared-declarations.ts';
import { reject } from '../targets/validate.ts';
import type { SharedData } from './rust-data.ts';

export interface RustShared {
  /** The module of each shared Context key, by the key's index. */
  readonly keys: ReadonlyMap<number, string>;
  /** Where each data type is that a shared declaration carries, by its index. */
  readonly types: ReadonlyMap<number, SharedData>;
}

/** Rust types are nominal, so a module imports each data type from the declaration that has it. */
const NOMINAL = new Set(['record', 'tagged', 'text-literal']);

export function rustShared(ir: ComponentIR, shared: SharedModules = new Map()): RustShared {
  const types = new Map<number, SharedData>();
  for (const [id, module] of shared) {
    for (const [type, moved] of sharedDeclaration(ir, id).moved) {
      const [index, to] = [type, moved].map((t) => Number(t.slice(5))) as [number, number];
      const { kind, source } = ir.types[index]!;
      if (types.has(index) && NOMINAL.has(kind))
        reject(
          'host-lowering',
          source,
          'Two shared declarations carry this data type, and each Rust module declares its own type for it.',
          [ir.id, id]
        );
      types.set(index, { module, index: to });
    }
  }
  const keys = ir.keys.flatMap(({ binding }, k): [number, string][] => {
    const module = shared.get(binding.id);
    return module === undefined ? [] : [[k, module]];
  });
  return { keys: new Map(keys), types };
}
