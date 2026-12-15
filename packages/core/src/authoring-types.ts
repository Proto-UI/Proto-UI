import type { ContextKey as HostKey, JsonObject, SemanticEventType } from '@proto.ui/types';
import type { Prototype } from './prototype';
import type { SvgFactories, TemplateNode } from './spec/template';
import type { StyleHandle } from './spec/feedback/style';
import type { TaskContext, TaskHandle } from './authoring-task.ts';

declare const identity: unique symbol;
declare const value: unique symbol;
declare const signature: unique symbol;
export type Handle<K extends string> = { readonly [identity]: K };
export type Invariant<T> = (item: T) => T;
export type ReadValue<T> = T extends Handle<string> | ((...args: never[]) => unknown)
  ? T
  : T extends object
    ? { readonly [K in keyof T]: ReadValue<T[K]> }
    : T;
export type Presence<T> = Readonly<{ kind: 'present'; value: T } | { kind: 'omitted' }>;
export type Option<T> = Readonly<{ kind: 'some'; value: ReadValue<T> } | { kind: 'none' }>;
export type ContextKey<T> = HostKey<JsonObject> &
  Handle<'key'> & { readonly [value]: Invariant<T> };
export type ReadHandle<T> = Handle<'prop' | 'state' | 'context' | 'derived'> & {
  readonly [value]: T;
};
export type PropHandle<T> = ReadHandle<T> & Handle<'prop'>;
export type DerivedHandle<T> = ReadHandle<T> & Handle<'derived'>;
export type ConsumedContext<T> = ReadHandle<T> & Handle<'context'>;
export type StateHandle<T> = ReadHandle<T> &
  Handle<'state'> & { readonly [signature]: Invariant<T> };
export type Operation<K extends string, A extends readonly unknown[], R> = Handle<K> & {
  readonly [signature]: Invariant<A>;
  readonly [value]: R;
};
export type ActionHandle<A extends readonly unknown[], R> = Operation<'action', A, R>;
export type EventHandle<T> = Handle<'event'> & { readonly [signature]: Invariant<T> };

type Scalar = { string: string; number: number; boolean: boolean };
export type Field =
  | { type: 'string-list' }
  | { type: 'enum'; options: readonly [string, ...string[]]; default?: string }
  | {
      [K in keyof Scalar]:
        | { type: K; default?: Scalar[K]; optional?: false; controlMode?: never }
        | { type: K; optional: true; controlMode?: 'fixed-instance' | 'dynamic'; default?: never };
    }[keyof Scalar];
type Input<F extends Field> = F extends { type: 'string-list' }
  ? readonly string[]
  : F extends { type: 'enum'; options: readonly (infer V extends string)[] }
    ? V
    : F extends { type: keyof Scalar; optional: true }
      ? Presence<Scalar[F['type']]>
      : F extends { type: keyof Scalar }
        ? Scalar[F['type']]
        : never;
export type Props<S> = {
  readonly [K in keyof S]: S[K] extends Field ? PropHandle<Input<S[K]>> : never;
};
export interface ReadContext {
  get<T>(handle: ReadHandle<T>): ReadValue<T>;
}
export interface ActionContext extends ReadContext {
  now(): number;
  set<T>(state: StateHandle<T>, next: T): void;
  emit<T>(event: EventHandle<T>, payload: T): void;
  start<A extends readonly unknown[], R>(task: TaskHandle<A, R>, ...args: A): void;
  cancel<A extends readonly unknown[], R>(task: TaskHandle<A, R>): void;
}
export interface Renderer extends ReadContext {
  svg: SvgFactories;
  slot(): TemplateNode;
  el(
    tag: string,
    options?: { style?: ReadValue<StyleHandle> },
    children?: readonly (string | TemplateNode)[]
  ): TemplateNode;
  child(
    proto: Prototype,
    options: {
      key: string | number;
      props: Readonly<Record<string, string | number | boolean | readonly string[]>>;
    }
  ): TemplateNode;
}
type Signal = ActionHandle<[], void>;
type Watch = ReadHandle<unknown>;
export interface Definition {
  props: { define<const S extends Record<string, Field>>(schema: S): Props<S> };
  state: { define<T>(name: string, options: { initialize(read: ReadContext): T }): StateHandle<T> };
  context: {
    provide<T>(key: ContextKey<T>, compute: (read: ReadContext) => T): void;
    consume<T>(key: ContextKey<T>): ConsumedContext<T>;
  };
  derive<T>(name: string, compute: (read: ReadContext) => T): DerivedHandle<T>;
  action<A extends readonly unknown[], R>(
    name: string,
    execute: (run: ActionContext, ...args: A) => R
  ): ActionHandle<A, R>;
  task<A extends readonly unknown[], R>(
    name: string,
    options: { policy: 'latest' | 'serial' | 'parallel'; lifetime?: 'view' | 'instance' },
    execute: (task: TaskContext, ...args: A) => Promise<R>
  ): TaskHandle<A, R>;
  expose: {
    state<T>(name: string, handle: ReadHandle<T>): void;
    action<A extends readonly unknown[], R>(name: string, action: ActionHandle<A, R>): void;
    event<T>(name: string): EventHandle<T>;
    controlled<T>(
      prop: PropHandle<Presence<T>>,
      request: EventHandle<T>,
      local?: StateHandle<T>
    ): void;
  };
  event: {
    on(event: SemanticEventType, action: Signal): void;
    onGlobal(event: SemanticEventType, action: Signal): void;
  };
  lifecycle: { onCreated(action: Signal): void; onUnmounted(action: Signal): void };
  observe(handle: Watch | readonly [Watch, ...Watch[]], action: Signal): void;
}
export interface AsHook<T> {
  (): T;
}
