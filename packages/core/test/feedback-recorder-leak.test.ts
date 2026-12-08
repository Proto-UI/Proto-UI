import { describe, expect, it } from 'vitest';
import { FeedbackStyleRecorder, tw } from '../src';

describe('FeedbackStyleRecorder chunk eviction', () => {
  it('evicts removed chunks immediately instead of retaining unbounded tombstones', () => {
    const recorder = new FeedbackStyleRecorder();
    const keepFirst = recorder.use(tw('px-2'));
    const keepLast = recorder.use(tw('text-sm'));

    for (let i = 0; i < 200; i++) {
      const offRuntime = recorder.useRuntime(tw('bg-primary'));
      const offUnsafe = recorder.useUnsafe(tw('data-[hovered]:bg-accent'));
      expect(recorder.export().tokens).toContain('bg-primary');
      expect(recorder.export().tokens).toContain('data-[hovered]:bg-accent');
      offRuntime();
      offRuntime(); // idempotent
      offUnsafe();
      offUnsafe(); // idempotent
    }

    expect((recorder as unknown as { chunks: Set<unknown> }).chunks.size).toBe(2);
    expect(recorder.export().tokens).toEqual(['px-2', 'text-sm']);

    keepFirst();
    keepLast();
    expect((recorder as unknown as { chunks: Set<unknown> }).chunks.size).toBe(0);
    expect(recorder.export().tokens).toEqual([]);
  });
});
