import { describe, expect, it } from 'vitest';
import { createQueue, deliver } from '../src/authoring-publication';
import { snapshot } from '../src/authoring-values';
import { InputRejection, inputValue } from '../src/authoring-input';
import { createContextKey, equals, list, text } from '@proto.ui/core/authoring';

describe('authoring input and publication boundaries', () => {
  it('rejects explicit undefined, invalid text, and mode swaps without changing the accepted value', () => {
    const field = { type: 'string', optional: true, controlMode: 'fixed-instance' } as const;
    const read = (input: object, previous?: unknown) =>
      inputValue('q', field, { ...input }, previous);
    const saved = read({ q: '' });
    expect(read({ q: 'A' }, saved)).toEqual({ kind: 'present', value: 'A' });
    expect(() => read({ q: undefined })).toThrow(InputRejection);
    expect(() => read({ q: '\ud800' }, saved)).toThrow(InputRejection);
    expect(() => read({}, saved)).toThrow(InputRejection);
    expect(() => read({ q: 'B' }, read({}))).toThrow(InputRejection);
    expect(saved).toEqual({ kind: 'present', value: '' });
    expect(read({ q: '東京' })).toEqual({ kind: 'present', value: '東京' });
  });

  it('uses the runtime-resolved fallback for missing, empty, invalid, and own-undefined values', () => {
    const field = { type: 'boolean', empty: 'fallback', default: false } as const;

    expect(inputValue('busy', field, {}, true, { busy: false })).toBe(false);
    expect(inputValue('busy', field, { busy: null }, true, { busy: true })).toBe(true);
    expect(inputValue('busy', field, { busy: 'invalid' }, true, { busy: true })).toBe(true);
    expect(inputValue('busy', field, { busy: undefined }, true, { busy: false })).toBe(false);
    expect(inputValue('busy', field, { busy: 'invalid' })).toBe(false);
  });

  it('uses a non-empty resolved candidate for explicit empty:error values', () => {
    const field = { type: 'boolean', empty: 'error', default: false } as const;

    expect(inputValue('busy', field, { busy: null }, true, { busy: true })).toBe(true);
    expect(inputValue('busy', field, { busy: 'invalid' }, true, { busy: true })).toBe(true);
  });

  it('captures string-list getters once, freezes the snapshot, and rejects the captured invalid value', () => {
    const field = { type: 'string-list' } as const;
    let reads = 0;
    let current = '東京';
    const source: unknown[] = [];
    Object.defineProperty(source, 0, {
      configurable: true,
      enumerable: true,
      get() {
        reads += 1;
        return current;
      },
    });

    const captured = inputValue('q', field, { q: source });
    current = '変更';
    source.length = 0;
    expect(reads).toBe(1);
    expect(captured).toEqual(['東京']);
    expect(Object.isFrozen(captured)).toBe(true);
    expect(() => (captured as string[]).push('追加')).toThrow(TypeError);

    let invalidReads = 0;
    const invalid: unknown[] = [];
    Object.defineProperty(invalid, 0, {
      enumerable: true,
      get() {
        invalidReads += 1;
        return invalidReads === 1 ? '\ud800' : 'valid';
      },
    });
    expect(() => inputValue('q', field, { q: invalid })).toThrow(InputRejection);
    expect(invalidReads).toBe(1);
  });

  it('仅复用已校验的列表快照，外部冻结列表仍会递归采样', () => {
    let reads = 0;
    const item = { label: '原值' };
    const source = Object.freeze([
      {
        get data() {
          reads++;
          return item;
        },
      },
    ]);
    const captured = snapshot(source);
    item.label = '新值';
    expect(captured).toEqual([{ data: { label: '原值' } }]);
    // 只把比较结果交给断言库，避免格式化原数组时再次调用 getter。
    expect(Object.is(captured, source)).toBe(false);
    expect(Object.isFrozen(captured)).toBe(true);
    expect(snapshot(captured)).toBe(captured);
    expect(reads).toBe(1);
    expect(() => snapshot(Object.freeze(['\ud800']))).toThrow('invalid Unicode');
  });

  it('preserves scalar text at native UTF-16 selection boundaries', () => {
    const value = 'a🦀b';
    expect(text.utf16Length(value)).toBe(4);
    expect(text.sliceUtf16(value, 1.5, -1)).toBe('🦀');
    expect(text.sliceUtf16(value, 2, Infinity)).toBe('\uFFFDb');
    expect(text.sliceUtf16(value, NaN, 2)).toBe('a\uFFFD');
    expect(text.sliceUtf16(value, 3, 1)).toBe('');
    expect(text.keep('1a 🦀2-', '🦀0123')).toBe('1🦀2');
    expect(text.trim('\uFEFF\t\u0085\n')).toBe('\u0085');
  });

  it('disambiguates nominal keys from equal records and folds text by Unicode decomposition', () => {
    const key = createContextKey<string>('query');
    expect(equals(key, createContextKey<string>('query'))).toBe(false);
    expect(equals(key, key)).toBe(true);
    expect(equals({ ...key }, { ...key })).toBe(true);
    expect(text.contains(text.fold('École Ｔｏｋｙｏ'), 'ecole tokyo')).toBe(true);
    expect(text.fromNumber(0)).toBe('0');
    expect(text.fromNumber(-0)).toBe('0');
    expect(text.fromNumber(50)).toBe('50');
    expect(text.fromNumber(-42)).toBe('-42');
    expect(text.fromNumber(12.5)).toBe('12.5');
    expect(text.fromNumber(-3.25)).toBe('-3.25');
    expect(text.fromNumber(1e-6)).toBe('0.000001');
    expect(text.fromNumber(1e-7)).toBe('1e-7');
    expect(text.fromNumber(1e20)).toBe('100000000000000000000');
    expect(text.fromNumber(1e21)).toBe('1e+21');
    expect(text.fromNumber(NaN)).toBe('NaN');
    expect(text.fromNumber(Infinity)).toBe('Infinity');
    expect(text.fromNumber(-Infinity)).toBe('-Infinity');
    expect(() => text.fromNumber('50' as unknown as number)).toThrow(TypeError);
  });

  it('keeps portable list operations ordered, deduplicated, and bounded', () => {
    const values = ['', 'a', 'b', 'a'];
    const copied = list.copy(values);
    expect(copied).toEqual(values);
    expect(copied).not.toBe(values);
    copied.push('mutated');
    expect(values).toEqual(['', 'a', 'b', 'a']);
    expect(list.contains(values, 'b')).toBe(true);
    expect(list.contains(values, 'z')).toBe(false);
    expect(list.unique(values)).toEqual(['', 'a', 'b']);
    expect(list.without(values, '')).toEqual(['a', 'b', 'a']);
    expect(list.append(values, 'c')).toEqual(['', 'a', 'b', 'a', 'c']);
    expect(list.take(values, 2)).toEqual(['', 'a']);
    expect(list.take(values, 0)).toEqual([]);
    expect(list.take(values, -1)).toEqual([]);
    expect(list.take(values, Number.NaN)).toEqual([]);
    expect(list.take(values, Infinity)).toEqual(values);
    expect(list.indexOf(values, 'b')).toBe(2);
    expect(list.indexOf(values, 'z')).toBe(-1);
  });

  it('names items by position and never throws for another index', () => {
    const sizes = Object.freeze([1.5, 2, 4]);
    expect(list.at(sizes, -0, 9)).toBe(1.5);
    expect(list.with(sizes, 2, 7)).toEqual([1.5, 2, 7]);
    expect(list.withoutAt(['a', 'b'], 0)).toEqual(['b']);
    for (const index of [-1, 3, 0.5, NaN, Infinity]) {
      expect(list.at(sizes, index, 9)).toBe(9);
      expect(list.with(sizes, index, 7)).toEqual(sizes);
      expect(list.withoutAt(sizes, index)).toEqual(sizes);
    }
    expect([-1, 0, 2.7, NaN, Infinity].map((end) => list.sum(sizes, end))).toEqual([
      0, 0, 3.5, 0, 7.5,
    ]);
    expect(Object.is(list.sum([-0], 1), 0)).toBe(true);
  });

  it('follows a hierarchy of two lists and rejects an ambiguous one', () => {
    const keys = ['a', 'c', 'b', 'd'];
    const parents = ['', 'b', 'a', ''];
    expect(list.children(keys, parents, '')).toEqual(['a', 'd']);
    expect(list.ancestors(keys, parents, 'c')).toEqual(['b', 'a']);
    expect(list.ancestors(keys, parents, 'z')).toEqual([]);
    expect(list.preorder(keys, parents, keys)).toEqual(['a', 'b', 'c', 'd']);
    expect(list.preorder(keys, parents, ['b'])).toEqual(['a', 'd']);
    expect(list.preorder(['a', 'a'], ['', ''], [])).toEqual([]);
    expect(list.preorder(['a'], ['z'], [])).toEqual([]);
    expect(list.preorder(['a', 'b'], ['b', 'a'], ['a', 'b'])).toEqual([]);
    expect(list.ancestors(['a', 'b'], ['b', 'a'], 'a')).toEqual(['b', 'a']);
  });

  it('reports the original falsy listener error, retains the return and defers reentry in FIFO order', async () => {
    const queue = createQueue();
    const trace: string[] = [];
    const reserved: Promise<unknown>[] = [];
    const schedule = (next: string) => {
      const result = queue.dispatch(() => {
        trace.push(next);
        return deliver([]);
      });
      if (result.status !== 'queued') throw new Error('unexpected synchronous entry');
      reserved.push(result.completion);
    };
    const result = queue.dispatch(() => {
      schedule('observer');
      return deliver(
        [
          () => {
            trace.push('listener');
            schedule('reentry');
            throw false;
          },
          () => {
            trace.push('later effect');
          },
        ],
        17
      );
    });
    expect(result).toEqual({ status: 'effect-failed', errors: [false], value: 17 });
    await Promise.all(reserved);
    expect(trace).toEqual(['listener', 'later effect', 'observer', 'reentry']);
  });
});
