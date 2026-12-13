import { describe, expect, it } from 'vitest';
import { createQueue, deliver } from '../src/authoring-publication';
import { InputRejection, inputValue } from '../src/authoring-input';
import { createContextKey, equals, text } from '@proto.ui/core/authoring';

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

  it('disambiguates nominal keys from equal records and folds text by Unicode decomposition', () => {
    const key = createContextKey<string>('query');
    expect(equals(key, createContextKey<string>('query'))).toBe(false);
    expect(equals(key, key)).toBe(true);
    expect(equals({ ...key }, { ...key })).toBe(true);
    expect(text.contains(text.fold('École Ｔｏｋｙｏ'), 'ecole tokyo')).toBe(true);
  });

  it('reports the original falsy listener error, retains the return and defers reentry in FIFO order', async () => {
    const queue = createQueue();
    const trace: string[] = [];
    const reserved: Promise<unknown>[] = [];
    const schedule = (next: string) => {
      const result = queue.dispatch(() => { trace.push(next); return deliver([]); });
      if (result.status !== 'queued') throw new Error('unexpected synchronous entry');
      reserved.push(result.completion);
    };
    const result = queue.dispatch(() => {
      schedule('observer');
      return deliver([
        () => { trace.push('listener'); schedule('reentry'); throw false; },
        () => { trace.push('later effect'); },
      ], 17);
    });
    expect(result).toEqual({ status: 'effect-failed', errors: [false], value: 17 });
    await Promise.all(reserved);
    expect(trace).toEqual(['listener', 'later effect', 'observer', 'reentry']);
  });
});
