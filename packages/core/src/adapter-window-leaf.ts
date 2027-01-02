import type { WindowSample } from './authoring-types';
import type { ScrollAxis } from './scroll';

export type AdapterWindowLeaf = Readonly<{
  owner: object;
  generation: number;
  axis: ScrollAxis;
  inputs: Readonly<{
    keys: readonly string[];
    itemExtent: number;
    overscan: number;
    limit: number;
  }>;
  current(): boolean;
  sample(value: WindowSample): void;
}>;

// The authored template and its physical commit share this internal identity.
// It is not a user-declared native element kind or a JSON prop.
const leaves = new WeakMap<object, AdapterWindowLeaf>();
export function markAdapterWindowLeaf<T extends object>(node: T, leaf: AdapterWindowLeaf): T {
  leaves.set(node, leaf);
  return node;
}
export function readAdapterWindowLeaf(node: unknown): AdapterWindowLeaf | undefined {
  return node && typeof node === 'object' ? leaves.get(node) : undefined;
}
