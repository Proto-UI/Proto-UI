/// <reference no-default-lib="true" />
export {};
declare const asyncResult: unique symbol;
declare global {
  type Record<K extends string | number | symbol, V> = { [P in K]: V };
  type Readonly<T> = { readonly [P in keyof T]: T[P] };
  type Partial<T> = { [P in keyof T]?: T[P] };
  type ReturnType<T extends (...args: never[]) => unknown> = T extends (...args: never[]) => infer R
    ? R
    : never;
  type Pick<T, K extends keyof T> = { [P in K]: T[P] };
  type Exclude<T, U> = T extends U ? never : T;
  type Omit<T, K extends string | number | symbol> = Pick<T, Exclude<keyof T, K>>;
  // The legacy NumberField declaration selects these standard formatting option types.
  // This namespace supplies only type metadata: no Intl value or formatter is admitted.
  namespace Intl {
    interface NumberFormatOptions {
      style?: 'decimal' | 'currency' | 'percent' | 'unit';
      currency?: string;
      currencyDisplay?: 'code' | 'symbol' | 'name' | 'narrowSymbol';
      currencySign?: 'standard' | 'accounting';
      useGrouping?: boolean | 'min2' | 'auto' | 'always' | 'true' | 'false';
      minimumIntegerDigits?: number;
      minimumFractionDigits?: number;
      maximumFractionDigits?: number;
      minimumSignificantDigits?: number;
      maximumSignificantDigits?: number;
      signDisplay?: 'auto' | 'never' | 'always' | 'exceptZero' | 'negative';
    }
  }
  interface Object {}
  interface Function {}
  interface CallableFunction extends Function {}
  interface NewableFunction extends Function {}
  interface Boolean {}
  interface Number {}
  interface String {}
  interface RegExp {}
  interface IArguments {
    readonly length: number;
    readonly [i: number]: unknown;
  }
  interface Array<T> {
    readonly length: number;
    readonly [i: number]: T;
    map<U>(project: (value: T, index: number, array: T[]) => U): U[];
    includes(searchElement: T, fromIndex?: number): boolean;
  }
  interface ReadonlyArray<T> {
    readonly length: number;
    readonly [i: number]: T;
    map<U>(project: (value: T, index: number, array: readonly T[]) => U): U[];
    includes(searchElement: T, fromIndex?: number): boolean;
  }
  // The producer lowers throws to a failure reason, including a coded Error.
  interface Error {
    readonly message: string;
  }
  const Error: { new (message: string): Error };
  const Object: {
    assign(error: Error, fields: { code: string }): Error & { code: string };
    is(left: unknown, right: unknown): boolean;
    // SetupRun freezes declaration records in its own realm before IR capture.
    freeze<T extends object>(value: T): Readonly<T>;
  };
  function Boolean(value?: unknown): boolean;
  // setup 可按键连接句柄。运行期表达式仍需通过 producer 的独立检查。
  interface Map<K, V> {
    has(key: K): boolean;
    get(key: K): V | undefined;
    set(key: K, value: V): this;
  }
  const Map: { new <K, V>(): Map<K, V> };
  const NaN: number, Infinity: number, Promise: unique symbol;
  interface Promise<T> {
    readonly [asyncResult]: T;
  }
  type Awaited<T> = T extends Promise<infer U> ? Awaited<U> : T;
}
