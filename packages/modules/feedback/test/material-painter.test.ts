// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import type { MaterialCandidate, MaterialSlot } from '@proto.ui/core';
import { MaterialSurface, type MaterialHostProvider, type MaterialPaintFrame } from '../src/web';

const slot: MaterialSlot = {
  version: 2,
  shape: { kind: 'rounded-rect', geometry: 'style' },
  source: { kind: 'in-app-backdrop' },
  fallback: { fill: 'style', foreground: 'style' },
};
const glass: MaterialCandidate = { intent: 'liquid-glass', variant: 'regular' };

it('hands style and candidates to a host that paints by itself, and lets go of the root once', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const painter = () => {
    const frames: MaterialPaintFrame[] = [];
    const release = vi.fn();
    const provider: MaterialHostProvider = {
      painter: vi.fn(
        (): ReturnType<NonNullable<MaterialHostProvider['painter']>> => ({
          commit: (frame: MaterialPaintFrame) => void frames.push(frame),
          release,
        })
      ),
      // The host decides alone, so nobody asks it for facts.
      get facts(): never {
        throw new Error('facts were read');
      },
    };
    return { provider, frames, release };
  };
  const [first, second] = [painter(), painter()];
  let landed = () => {};
  let candidates: MaterialCandidate[] = [];
  const surface = new MaterialSurface();
  const life = new AbortController();
  const geometry = {
    current: () => ({
      root,
      generation: 1,
      revision: 1,
      bounds: root.getBoundingClientRect(),
      measurable: true,
    }),
    listen: (_: AbortSignal, listener: (frame: never) => void) =>
      void (landed = () => listener(undefined as never)),
  };
  surface.attach(
    geometry,
    root,
    life.signal,
    slot,
    () => candidates,
    undefined,
    undefined,
    first.provider
  );
  expect(first.provider.painter).not.toHaveBeenCalled();

  surface.commitStyle('bg-card text-card-foreground');
  landed();
  candidates = [glass];
  landed();
  expect(first.provider.painter).toHaveBeenCalledTimes(1);
  expect(first.frames).toEqual([
    { tokens: ['bg-card', 'text-card-foreground'], slot, candidates: [] },
    { tokens: ['bg-card', 'text-card-foreground'], slot, candidates: [glass] },
  ]);
  expect(root.getAttribute('style')).toBeNull();

  surface.commitStyle('');
  candidates = [];
  landed();
  expect(first.frames.at(-1)).toEqual({ tokens: [], slot, candidates: [] });
  surface.commitStyle('bg-card');

  surface.update(undefined, second.provider);
  expect(first.release).toHaveBeenCalledTimes(1);
  expect(second.frames).toHaveLength(1);
  life.abort();
  expect(first.release).toHaveBeenCalledTimes(1);
  expect(second.release).toHaveBeenCalledTimes(1);
});
