export type ReferenceScene = Readonly<{
  width: number;
  height: number;
  pixels: ArrayLike<number>;
}>;
export type ReferenceImage = Readonly<{
  columns: number;
  rows: number;
  colours: Float32Array;
  depths: Float32Array;
  average: number;
  wideAtCentre: number[];
}>;
type Difference = Readonly<{ rms: number; most: number }>;
export function blur(scene: ReferenceScene, sigma: number): Float32Array;
export function reference(input: {
  scene: ReferenceScene;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  continuous?: boolean;
  scale: number;
  scheme: 'light' | 'dark';
  variant: 'regular' | 'clear' | 'frosted' | 'lens';
  view?: readonly [number, number];
  tint?: readonly [number, number, number];
}): ReferenceImage;
export function difference(
  image: ArrayLike<number>,
  reference: Pick<ReferenceImage, 'colours' | 'depths'>
): { inside: Difference; rim: Difference };
