import { describe, expect, it, vi } from 'vitest';
import Vue from 'vue';
import { createVue2ArraySnapshot } from '../src/observed';

describe('Vue 2 observed prop arrays', () => {
  it('reuses dense array snapshots until an item changes', () => {
    const snapshot = createVue2ArraySnapshot(Vue.observable);
    const values = Vue.observable(['apple']);
    const first = snapshot(values);
    expect(Object.getPrototypeOf(first)).toBe(Array.prototype);
    expect(Reflect.ownKeys(first as object)).toEqual(['0', 'length']);
    expect(snapshot(values)).toBe(first);
    values.splice(0, 1, 'pear');
    expect(snapshot(values)).toEqual(['pear']);
    expect(first).toEqual(['apple']);
  });

  it('leaves foreign, sparse, accessor and extended arrays untouched', () => {
    const snapshot = createVue2ArraySnapshot(Vue.observable);
    const source = Vue.observable([1]);
    const stolen = Object.setPrototypeOf([1], Object.getPrototypeOf(source));
    Object.defineProperty(stolen, '__ob__', {
      value: Object.getOwnPropertyDescriptor(source, '__ob__')!.value,
    });
    const sparse = Vue.observable(new Array(1));
    const extra = Object.defineProperty(Vue.observable([1]), Symbol(), { value: true });
    const get = vi.fn(() => 1);
    const accessor = Object.defineProperty(Vue.observable([1]), '0', { get });
    for (const value of [stolen, sparse, extra, accessor]) expect(snapshot(value)).toBe(value);
    expect(get).not.toHaveBeenCalled();
    expect(createVue2ArraySnapshot(undefined)(source)).toBe(source);
  });
});
