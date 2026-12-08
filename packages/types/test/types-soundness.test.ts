import { describe, expectTypeOf, it } from 'vitest';
import type {
  BoolStateSpec,
  ContextKey,
  EnumStateSpec,
  NormalizeStateSpec,
  NullifyUndefined,
  StateSpec,
  StateValueOfSpec,
  StringStateSpec,
} from '../src';

describe('@proto.ui/types soundness', () => {
  it('keeps NormalizeStateSpec as a .kind discriminated union assignable from StateSpec', () => {
    const readKind = (spec: NormalizeStateSpec) => spec.kind;
    expectTypeOf(readKind).returns.toEqualTypeOf<
      'bool' | 'enum' | 'string' | 'number.range' | 'number.discrete' | 'number.list'
    >();
    expectTypeOf<StateSpec>().toExtend<NormalizeStateSpec>();
  });

  it('enforces invariant type parameter T on ContextKey<T>', () => {
    const countKey = {} as ContextKey<{ count: number }>;
    // @ts-expect-error mismatched ContextKey value shapes must be rejected
    const labelKey: ContextKey<{ label: string }> = countKey;
    void labelKey;

    const sameKey: ContextKey<{ count: number }> = countKey;
    expectTypeOf(sameKey).toEqualTypeOf<ContextKey<{ count: number }>>();
  });

  it('distributes StateValueOfSpec over union StateSpec inputs', () => {
    expectTypeOf<StateValueOfSpec<BoolStateSpec | StringStateSpec>>().toEqualTypeOf<
      boolean | string
    >();
    expectTypeOf<StateValueOfSpec<EnumStateSpec<readonly ['a', 'b']>>>().toEqualTypeOf<'a' | 'b'>();
    expectTypeOf<StateValueOfSpec<StateSpec>>().toEqualTypeOf<
      boolean | string | number | readonly number[]
    >();
  });

  it('strips optional undefined on NullifyUndefined<T>', () => {
    type Result = NullifyUndefined<{ a?: string; b: number | undefined; c: boolean }>;
    expectTypeOf<Result['a']>().toEqualTypeOf<string | null>();
    expectTypeOf<Result['b']>().toEqualTypeOf<number | null>();
    expectTypeOf<Result['c']>().toEqualTypeOf<boolean>();
  });
});
