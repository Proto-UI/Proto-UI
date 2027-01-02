import { expect, it } from 'vitest';
import { glassKernel, GlassSampling } from '../src/material/glass-sampling';

it('changes only one tier after consecutive observations and respects the application ceiling', () => {
  const surface = new GlassSampling();
  const density = () => surface.configure('balanced', true);
  const samples = (count: number, ms: number) => {
    for (let i = 0; i < count; i++) surface.sample(ms);
    return density();
  };
  expect(surface.start()).toBeUndefined();
  expect(density()).toBe(0.75);
  expect(samples(2, 9)).toBe(0.75);
  expect(samples(1, 8)).toBe(0.75);
  expect(samples(2, 9)).toBe(0.75);
  expect(samples(1, 9)).toBe(0.5);
  expect(samples(45, 6)).toBe(0.5);
  expect(samples(44, 5)).toBe(0.5);
  expect(samples(1, 5)).toBe(0.75);
  expect(samples(45, 1)).toBe(0.75);
  expect(samples(3, 9)).toBe(0.5);
  expect(surface.configure('full', false)).toBe(1);
  expect(surface.start()).toBeUndefined();
  expect(surface.configure('economy', false)).toBe(0.5);
});

it('plans normalized bilinear taps within the shader uniform limit for every mip transition', () => {
  for (const density of [1, 0.75, 0.5] as const) {
    for (let quarter = 0; quarter <= 4096; quarter++) {
      const radius = quarter / 4;
      const { taps, weight, reach, scale } = glassKernel(radius, density);
      if (reach > 24 || taps.length > 24 || scale > 1) throw new Error(String(radius));
      let sum = 1;
      for (let i = 0; i < taps.length; i += 2) {
        if (!(taps[i]! >= i + 1 && taps[i]! <= i + 2)) throw new Error(String(radius));
        sum += taps[i + 1]! * 2;
      }
      if (!(Math.abs(sum / weight - 1) < 1e-6)) throw new Error(String(radius));
    }
  }
  expect(glassKernel(4.51)).toBe(glassKernel(4.49));
  expect(glassKernel(1.5, 0.5)).toBe(glassKernel(1.5));
  expect(glassKernel(12, 0.5).scale).toBe(glassKernel(12).scale / 2);
});
