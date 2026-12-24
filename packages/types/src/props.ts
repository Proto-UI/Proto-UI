export type PropsBaseType = Record<string, any>;

export type PropType = 'any' | 'boolean' | 'string' | 'number' | 'object' | 'enum';
export type EmptyBehavior = 'fallback' | 'accept' | 'error';

export type PropSpec = {
  type: PropType;
  empty?: EmptyBehavior;
  /** Read a host `undefined` as a missing key. By default it is an empty value, like `null`. */
  omitUndefined?: boolean;

  options?: readonly string[];
  range?: { min?: number; max?: number };
  validator?: (v: any) => boolean;
  default?: any;
};

type Extends<A, B> = [A] extends [B] ? true : false;

type HasNull<V> = Extends<null, V>;

type AllowedTypesFor<V> = V extends boolean
  ? 'boolean' | 'any'
  : V extends string
    ? 'string' | 'enum' | 'any'
    : V extends number
      ? 'number' | 'any'
      : V extends object
        ? 'object' | 'any'
        : 'any';

// empty: "accept" is only permitted when the value type includes null.
type AllowedEmptyFor<V> =
  HasNull<V> extends true ? EmptyBehavior : Exclude<EmptyBehavior, 'accept'>;

type SpecShape<K extends PropType, V> = Omit<PropSpec, 'type' | 'empty'> & {
  type: K;
  empty?: AllowedEmptyFor<V>;
};

type EnumSpecShape<V> = Omit<PropSpec, 'type' | 'empty' | 'options'> & {
  type: 'enum';
  options: readonly Extract<V, string>[];
  empty?: AllowedEmptyFor<V>;
};

export type SpecForValue<V> = {
  [K in AllowedTypesFor<V>]: K extends 'enum' ? EnumSpecShape<V> : SpecShape<K, V>;
}[AllowedTypesFor<V>];

export type PropsSpecMap<P extends Record<string, any>> = {
  [K in keyof P & string]-?: SpecForValue<P[K]>;
};
