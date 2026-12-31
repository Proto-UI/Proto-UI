/** A Context key or anatomy family that several compiled modules import from one module. */
import { ComponentIRDiagnostic } from './targets/validate.ts';
import {
  lookupDataType,
  type AnatomyFamilyIR,
  type ComponentIR,
  type ContextKeyIR,
  type DataType,
  type ValueType,
} from './ir.ts';

/** Where the module of a shared declaration is, by the declaration's id in the component. */
export type SharedModules = ReadonlyMap<string, string>;

type SharedDeclaration = {
  readonly types: readonly DataType[];
  /** The declaration's own type for each component type it uses. A nominal host names it there. */
  readonly moved: ReadonlyMap<ValueType, ValueType>;
} & (
  | { readonly key: ContextKeyIR; readonly family?: undefined }
  | { readonly family: AnatomyFamilyIR; readonly key?: undefined }
);

/** One declaration and the types it needs, numbered by its own structure. Components number
 * types by use, and every component has to print the same module for one declaration. */
export function sharedDeclaration(
  ir: Pick<ComponentIR, 'types' | 'keys' | 'families'>,
  id: string
): SharedDeclaration {
  const types: DataType[] = [];
  const moved = new Map<ValueType, ValueType>();
  const move = <T extends ValueType>(type: T): T => {
    const known = moved.get(type);
    if (known) return known as T;
    const data = lookupDataType(ir.types, type);
    if (!data) return type;
    let copy: DataType;
    if (data.kind === 'presence' || data.kind === 'nullable')
      copy = { ...data, value: move(data.value) };
    else if (data.kind === 'open-record') copy = { ...data, value: move(data.value) };
    else if (data.kind === 'record') copy = { ...data, fields: data.fields.map(moveField) };
    else if (data.kind === 'tagged')
      copy = {
        ...data,
        cases: data.cases.map((arm) => ({ ...arm, payload: move(arm.payload) })),
      };
    else if (data.kind === 'part' || data.kind === 'parts')
      throw new ComponentIRDiagnostic(
        'host-lowering',
        data.source,
        'A Context value or an anatomy family cannot carry anatomy parts to another module.',
        [id],
        'backend-missing'
      );
    else copy = data;
    const next: ValueType = `data:${types.push(copy) - 1}`;
    moved.set(type, next);
    return next as T;
  };
  const moveField = <T extends { readonly type: ValueType }>(field: T): T => ({
    ...field,
    type: move(field.type),
  });
  const key = ir.keys.find((item) => item.binding.id === id);
  if (key) {
    const binding = moveField(key.binding);
    return { types, moved, key: { ...key, binding, exportName: binding.name } };
  }
  const family = ir.families?.find((item) => item.id === id);
  if (!family) throw new TypeError(`The component has no declaration ${id}.`);
  return {
    types,
    moved,
    family: {
      ...family,
      roles: family.roles.map((role) => ({
        ...role,
        states: role.states.map(moveField),
        actions: role.actions.map((action) => ({ ...action, params: action.params.map(move) })),
      })),
    },
  };
}
