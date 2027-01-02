import { LIQUID_GLASS_OPTICS as K } from './liquid-glass-optics.generated';

const scales = [1, K.qualityBalanced, K.qualityEconomy] as const;
export type GlassDensity = (typeof scales)[number];
export type GlassQuality = 'full' | 'balanced' | 'economy';

/** Per surface. Only fresh work can change the next picture. No timers or invalidation loop. */
export class GlassSampling {
  private limit = 0;
  private tier = 0;
  private streak = 0;
  private automatic = false;

  configure(quality: GlassQuality = 'full', adaptive = false): GlassDensity {
    const limit = quality === 'balanced' ? 1 : quality === 'economy' ? 2 : 0;
    if (this.limit !== limit || this.automatic !== adaptive) {
      this.tier = this.limit = limit;
      this.automatic = adaptive;
      this.streak = 0;
    }
    return scales[this.tier]!;
  }

  start(): number | undefined {
    return this.automatic ? performance.now() : undefined;
  }

  finish(start: number | undefined) {
    if (start !== undefined) this.sample(performance.now() - start);
  }

  sample(milliseconds: number) {
    if (!this.automatic || !Number.isFinite(milliseconds) || milliseconds <= 0) return;
    const budget = 8;
    if (milliseconds > budget) this.streak = Math.max(0, this.streak) + 1;
    else if (milliseconds < budget * K.qualityHeadroom) this.streak = Math.min(0, this.streak) - 1;
    else this.streak = 0;
    if (this.streak >= K.qualitySlow) {
      this.tier = Math.min(scales.length - 1, this.tier + 1);
      this.streak = 0;
    } else if (this.streak <= -K.qualityFast) {
      this.tier = Math.max(this.limit, this.tier - 1);
      this.streak = 0;
    }
  }
}

export type GlassKernel = Readonly<{
  level: number;
  scale: number;
  reach: number;
  weight: number;
  taps: Float32Array;
}>;

// The plan has no source pixels, WebGL handles or page state. Reuse it even across uploads.
const kernels = new Map<number, GlassKernel>();
export function glassKernel(radius: number, density: GlassDensity = 1): GlassKernel {
  const quarters = Math.round(radius * 4);
  const sigma = quarters / 4;
  // Keep narrow kernels at full precision. Otherwise downsampling can exceed their variance.
  const scale = sigma < 2 ? 1 : density;
  const key = quarters * 8 + scale * 4;
  const cached = kernels.get(key);
  if (cached) return cached;
  const base = Math.max(sigma < 4.3 ? 0 : 1, Math.floor(Math.log2(sigma / 4)));
  const level = base + (scale === K.qualityEconomy ? 1 : 0);
  const step = 2 ** base / scale;
  const variance = step === 1 ? 0 : (4 ** level - 1) / 12 + (step * step) / 6;
  const rest = Math.sqrt(Math.max(0, sigma * sigma - variance)) / step;
  // The mip selection keeps rest below 8. Each linear texture tap reads two neighbours.
  const reach = Math.ceil(3 * rest);
  const taps = new Float32Array(2 * Math.ceil(reach / 2));
  let weight = 1;
  for (let i = 1; i <= reach; i += 2) {
    const near = Math.exp(-(i * i) / (2 * rest * rest));
    const far = i < reach ? Math.exp(-((i + 1) ** 2) / (2 * rest * rest)) : 0;
    const share = near + far;
    taps[i - 1] = i + far / share;
    taps[i] = share;
    weight += 2 * share;
  }
  const kernel = { level, scale: 1 / step, reach, weight, taps };
  if (kernels.size >= 32) kernels.delete(kernels.keys().next().value!);
  kernels.set(key, kernel);
  return kernel;
}
