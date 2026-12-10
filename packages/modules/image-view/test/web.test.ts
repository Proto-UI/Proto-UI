import { describe, expect, it, vi } from 'vitest';
import type { ImageViewPatch, ImageViewStatus } from '@proto.ui/core';
import type {
  ImageViewHostCompletion,
  ImageViewHostConnection,
  ImageViewHostLease,
} from '../src/caps';
import { createWebImageView, createWebImageViewHost, resolveWebImageLocalName } from '../src/web';

function createConnection(
  patch: ImageViewPatch,
  generation = 1,
  onStatusChange: (change: ImageViewHostCompletion) => void = () => {}
): ImageViewHostConnection {
  return { generation, patch, onStatusChange };
}

type DecodeRequest = {
  resolve(): void;
  reject(error?: unknown): void;
};

function controlDecodes(image: HTMLImageElement): DecodeRequest[] {
  const requests: DecodeRequest[] = [];
  Object.defineProperty(image, 'decode', {
    configurable: true,
    value: vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          requests.push({ resolve, reject });
        })
    ),
  });
  return requests;
}

async function flushCompletion(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('module-image-view Web host bridge', () => {
  it('resolves the portable image requirement to one img target', () => {
    expect(resolveWebImageLocalName()).toBe('img');
  });

  it('accepts a synchronous cached image completion once per generation', () => {
    const image = document.createElement('img');
    Object.defineProperties(image, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 1 },
    });
    const changes: ImageViewHostCompletion[] = [];
    const lease = createWebImageViewHost(() => image).attach(
      createConnection(
        { source: 'image:cached-a', alternativeText: 'A', a11yMode: 'informative', fit: 'contain' },
        2,
        (change) => changes.push(change)
      )
    );

    expect(changes).toEqual([{ generation: 2, status: 'loaded' }]);
    expect(lease.snapshot()).toMatchObject({ source: 'image:cached-a', loadingStatus: 'loaded' });
    image.dispatchEvent(new Event('load'));
    expect(changes).toHaveLength(1);

    lease.update({
      generation: 3,
      patch: {
        source: 'image:cached-b',
        alternativeText: 'B',
        a11yMode: 'informative',
        fit: 'cover',
      },
    });
    expect(changes).toEqual([
      { generation: 2, status: 'loaded' },
      { generation: 3, status: 'loaded' },
    ]);
    lease.dispose();
  });

  it('projects source, informative alt text, fit, and load status', async () => {
    const image = document.createElement('img');
    const requests = controlDecodes(image);
    const changes: ImageViewHostCompletion[] = [];
    const lease = createWebImageViewHost(() => image).attach(
      createConnection(
        {
          source: 'image:a',
          alternativeText: 'Image A',
          a11yMode: 'informative',
          fit: 'cover',
          loadingStatus: 'loading',
        },
        4,
        (change) => changes.push(change)
      )
    );

    expect(image.getAttribute('src')).toBe('image:a');
    expect(image.alt).toBe('Image A');
    expect(image.style.objectFit).toBe('cover');
    expect(lease.snapshot()).toEqual({ source: 'image:a', loadingStatus: 'loading', fit: 'cover' });

    requests[0].resolve();
    await flushCompletion();
    expect(changes).toEqual([{ generation: 4, status: 'loaded' }]);
    expect(lease.snapshot()).toEqual({ source: 'image:a', loadingStatus: 'loaded', fit: 'cover' });
    lease.dispose();
  });

  it('clears source on replacement/removal and excludes decorative semantics', () => {
    const image = document.createElement('img');
    const changes: ImageViewHostCompletion[] = [];
    const lease = createWebImageViewHost(() => image).attach(
      createConnection(
        {
          source: 'image:a',
          alternativeText: 'Image A',
          a11yMode: 'informative',
          fit: 'contain',
          loadingStatus: 'loading',
        },
        1,
        (change) => changes.push(change)
      )
    );

    lease.update({
      generation: 2,
      patch: {
        source: 'image:b',
        alternativeText: 'Image B',
        a11yMode: 'decorative',
        fit: 'fill',
        loadingStatus: 'loading',
      },
    });
    expect(image.getAttribute('src')).toBe('image:b');
    expect(image.alt).toBe('');
    expect(image.style.objectFit).toBe('fill');
    expect(lease.snapshot()).toEqual({ source: 'image:b', loadingStatus: 'loading', fit: 'fill' });

    lease.update({
      generation: 3,
      patch: {
        source: '',
        alternativeText: '',
        a11yMode: 'informative',
        fit: 'contain',
        loadingStatus: 'idle',
      },
    });
    expect(image.hasAttribute('src')).toBe(false);
    expect(lease.snapshot()).toEqual({ source: '', loadingStatus: 'idle', fit: 'contain' });
    expect(changes).toEqual([]);
    lease.dispose();
  });

  it('clears a reused target when attaching an empty source', () => {
    const image = document.createElement('img');
    image.src = 'image:stale';
    image.style.objectFit = 'cover';
    const lease = createWebImageViewHost(() => image).attach(
      createConnection({ source: '', loadingStatus: 'idle' })
    );

    expect(image.hasAttribute('src')).toBe(false);
    expect(image.style.objectFit).toBe('contain');
    expect(lease.snapshot()).toEqual({ source: '', loadingStatus: 'idle', fit: 'contain' });
    lease.dispose();
  });

  it('starts a new source request even when the prior patch was terminal', async () => {
    const image = document.createElement('img');
    const requests = controlDecodes(image);
    const lease = createWebImageViewHost(() => image).attach(
      createConnection({ source: 'image:a', loadingStatus: 'loading' })
    );

    requests[0].resolve();
    await flushCompletion();
    expect(lease.snapshot()?.loadingStatus).toBe('loaded');
    lease.update({ generation: 2, patch: { source: 'image:b' } });

    expect(requests).toHaveLength(2);
    expect(lease.snapshot()).toMatchObject({ source: 'image:b', loadingStatus: 'loading' });
    lease.dispose();
  });

  it('rejects a completion retained from an older source generation', async () => {
    const image = document.createElement('img');
    const requests = controlDecodes(image);
    const changes: ImageViewHostCompletion[] = [];
    const lease = createWebImageViewHost(() => image).attach(
      createConnection({ source: 'image:a', loadingStatus: 'loading' }, 7, (change) =>
        changes.push(change)
      )
    );

    lease.update({ generation: 8, patch: { source: 'image:b' } });

    expect(requests).toHaveLength(2);
    image.dispatchEvent(new Event('load'));
    image.dispatchEvent(new Event('error'));
    expect(changes).toEqual([]);
    requests[0].resolve();
    await flushCompletion();
    expect(changes).toEqual([]);
    expect(lease.snapshot()).toMatchObject({ source: 'image:b', loadingStatus: 'loading' });
    requests[1].resolve();
    await flushCompletion();
    expect(changes).toEqual([{ generation: 8, status: 'loaded' }]);
    lease.dispose();
  });

  it('propagates the current generation, suppresses raw terminal events, and disposes', async () => {
    const image = document.createElement('img');
    const requests = controlDecodes(image);
    const changes: ImageViewHostCompletion[] = [];
    const lease = createWebImageViewHost(() => image).attach(
      createConnection(
        { source: 'image:a', alternativeText: 'A', a11yMode: 'informative', fit: 'contain' },
        7,
        (change) => changes.push(change)
      )
    );

    requests[0].reject(new Error('image:a failed'));
    await flushCompletion();
    image.dispatchEvent(new Event('load'));
    image.dispatchEvent(new Event('error'));
    expect(changes).toEqual([{ generation: 7, status: 'error' }]);

    lease.update({
      generation: 8,
      patch: { source: 'image:b', alternativeText: 'B', a11yMode: 'informative', fit: 'cover' },
    });
    requests[1].resolve();
    await flushCompletion();
    expect(changes).toEqual([
      { generation: 7, status: 'error' },
      { generation: 8, status: 'loaded' },
    ]);

    lease.dispose();
    image.dispatchEvent(new Event('error'));
    expect(changes).toHaveLength(2);
  });

  it('stops completion event propagation when requested', () => {
    const image = document.createElement('img');
    const stopPropagation = vi.spyOn(Event.prototype, 'stopPropagation');
    let lease: ImageViewHostLease | null = null;
    try {
      lease = createWebImageViewHost(() => image, { stopPropagation: true }).attach(
        createConnection({
          source: 'image:a',
          alternativeText: 'A',
          a11yMode: 'informative',
          fit: 'contain',
        })
      );

      image.dispatchEvent(new Event('load', { bubbles: true }));
      expect(stopPropagation).toHaveBeenCalledOnce();
    } finally {
      lease?.dispose();
      stopPropagation.mockRestore();
    }
  });

  it('removes listeners and retires request if synchronous cached completion throws during attach', () => {
    const image = document.createElement('img');
    Object.defineProperty(image, 'complete', { configurable: true, value: true });
    Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 120 });
    const removeSpy = vi.spyOn(image, 'removeEventListener');
    expect(() =>
      createWebImageViewHost(() => image, { stopPropagation: true }).attach(
        createConnection(
          { source: 'image:cached', alternativeText: 'A', a11yMode: 'informative', fit: 'contain' },
          1,
          () => {
            throw new Error('sync-callback-boom');
          }
        )
      )
    ).toThrow('sync-callback-boom');
    expect(removeSpy).toHaveBeenCalledWith('load', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('error', expect.any(Function));
    removeSpy.mockRestore();
  });
});

describe('createWebImageView lifecycle', () => {
  it('ignores pre-aborted signals without leaking listeners, mutating target, or publishing', () => {
    const preAbortedImg = document.createElement('img');
    const addSpy = vi.spyOn(preAbortedImg, 'addEventListener');
    const published: ImageViewStatus[] = [];
    const view = createWebImageView();

    view.update({ src: 'image:a', alt: 'A', fit: 'cover' });
    view.attach(preAbortedImg, AbortSignal.abort(), (status) => published.push(status));
    view.update({ src: 'image:b', alt: 'B', fit: 'fill' });

    expect(addSpy).not.toHaveBeenCalled();
    expect(preAbortedImg.hasAttribute('src')).toBe(false);
    expect(preAbortedImg.alt).toBe('');
    expect(preAbortedImg.style.objectFit).toBe('');
    expect(published).toEqual([]);

    // Passing a pre-aborted signal while another target is live must not detach the live target.
    const liveImg = document.createElement('img');
    controlDecodes(liveImg);
    const acLive = new AbortController();
    const liveStatuses: ImageViewStatus[] = [];
    view.attach(liveImg, acLive.signal, (status) => liveStatuses.push(status));
    expect(liveImg.getAttribute('src')).toBe('image:b');

    view.attach(preAbortedImg, AbortSignal.abort(), (status) => published.push(status));
    view.update({ src: 'image:c', alt: 'C', fit: 'contain' });
    expect(liveImg.getAttribute('src')).toBe('image:c');
    expect(published).toEqual([]);

    acLive.abort();
  });

  it('disposes the superseded lease on overlapping re-attach and prevents stale abort from breaking updates', async () => {
    const img1 = document.createElement('img');
    const img2 = document.createElement('img');
    const decodes1 = controlDecodes(img1);
    const decodes2 = controlDecodes(img2);
    const removeSpy1 = vi.spyOn(img1, 'removeEventListener');
    const statuses1: ImageViewStatus[] = [];
    const statuses2: ImageViewStatus[] = [];
    const view = createWebImageView();

    const ac1 = new AbortController();
    view.update({ src: 'image:one', alt: 'One' });
    view.attach(img1, ac1.signal, (status) => statuses1.push(status));
    expect(img1.getAttribute('src')).toBe('image:one');
    expect(statuses1).toEqual(['loading']);

    // Re-attach onto img2 BEFORE ac1 aborts -> img1 lease must dispose immediately.
    const ac2 = new AbortController();
    view.attach(img2, ac2.signal, (status) => statuses2.push(status));
    expect(removeSpy1).toHaveBeenCalledWith('load', expect.any(Function));
    expect(removeSpy1).toHaveBeenCalledWith('error', expect.any(Function));
    expect(img2.getAttribute('src')).toBe('image:one');
    expect(statuses2).toEqual(['loading']);

    // Settling the superseded img1 decode must not publish to statuses1.
    decodes1[0].resolve();
    await flushCompletion();
    expect(statuses1).toEqual(['loading']);

    // Aborting the superseded ac1 later must NOT detach img2 or break subsequent view.update().
    ac1.abort();
    view.update({ src: 'image:two', alt: 'Two', fit: 'cover' });
    expect(img2.getAttribute('src')).toBe('image:two');
    expect(img2.alt).toBe('Two');
    expect(img2.style.objectFit).toBe('cover');
    expect(statuses2).toEqual(['loading', 'loading']);

    decodes2[1].resolve();
    await flushCompletion();
    expect(statuses2).toEqual(['loading', 'loading', 'loaded']);

    ac2.abort();
  });

  it('rolls back listeners when initial attach validation throws and skips stale projection after reentrant detach', () => {
    const badImg = document.createElement('img');
    const removeSpy = vi.spyOn(badImg, 'removeEventListener');
    const view = createWebImageView((v, opts) => {
      if (typeof v === 'string' && (opts as readonly string[]).includes(v)) return v as never;
      throw new TypeError('invalid fit');
    });
    const acBad = new AbortController();
    view.update({ src: 'image:a', alt: 'A', fit: 'bogus' });
    expect(() => view.attach(badImg, acBad.signal)).toThrow('invalid fit');
    expect(removeSpy).toHaveBeenCalledWith('load', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('error', expect.any(Function));

    // Reentrant re-attach inside publish('loading') must not project onto the superseded target.
    const imgA = document.createElement('img');
    const imgB = document.createElement('img');
    controlDecodes(imgA);
    controlDecodes(imgB);
    const acA = new AbortController();
    const acB = new AbortController();
    const view2 = createWebImageView();
    view2.update({ src: 'image:reentrant', alt: 'Reentrant' });
    view2.attach(imgA, acA.signal, (status) => {
      if (status === 'loading') view2.attach(imgB, acB.signal);
    });

    expect(imgA.hasAttribute('src')).toBe(false);
    expect(imgB.getAttribute('src')).toBe('image:reentrant');
    acB.abort();
  });
});
