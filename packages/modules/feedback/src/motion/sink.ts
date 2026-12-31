import { cap, type StyleHandle, type ResidentMotionDeclaration } from '@proto.ui/core';
export type ResidentMotionFrame = Readonly<{
  view: number;
  revision: number;
  style: StyleHandle;
  declarations: readonly ResidentMotionDeclaration[];
  /** Exact exposed numeric State inputs, resolved by Feedback, never by a host CSS read. */
  numbers?: Readonly<Record<string, number>>;
  sourceDiagnostics?: readonly string[];
}>;
/** Projection owns only presentation. The frame retains the unmodified final target. */
export interface ResidentMotionSink {
  commit(frame: ResidentMotionFrame): void;
  release(view: number): void;
  diagnostics?(): readonly string[];
}
export const RESIDENT_MOTION_SINK_CAP = cap<ResidentMotionSink>(
  '@proto.ui/feedback/resident-motion-v1'
);

/** The size of the root's paint and the spring that leads to it. */
export type RootMotionValues = Readonly<{
  scale?: number;
  /** Growth of the longer side in CSS px, whatever the size of the root. */
  grow?: number;
  /** Growth of the shorter side in CSS px. Without it, that side grows in proportion. */
  growAcross?: number;
  /** 沿长轴按指针速度形变的强度，范围为 0 到 1。 */
  stretch?: number;
  /** Share of the pull towards the pointer that holds the root, from 0 to 1. */
  pull?: number;
  /** Share of the light under that pointer, from 0 to 1. */
  light?: number;
  /** 悬停光斑的强度，范围 0 到 1。按下后由 light 接管。 */
  hoverLight?: number;
  /** 1 while the root stands in the box of its anchor, 0 at its own place. */
  fromAnchor?: number;
  /** Painted place from the own one, in CSS px. */
  offsetX?: number;
  offsetY?: number;
  /** The same in sizes of the root. Both add up. */
  slideX?: number;
  slideY?: number;
  /** Above 0 while a hand moves the root along that axis: it is there at once, and its speed stays. */
  followX?: number;
  followY?: number;
  /** Seconds that a new size waits before its spring leads there. The place does not wait. */
  sizeDelay?: number;
  /** Blur of the whole root, in CSS px. It follows the spring of the place. */
  blur?: number;
  /** Share of its height that a panel hides at the side away from its anchor. */
  fold?: number;
  /** A spring for the place alone. Without it the place follows that of the size. */
  placeResponse?: number;
  placeDamping?: number;
  /** Above 0 where layout already puts the root at its offset and slide. */
  laidOut?: number;
  /** Opacity of the root, from 0 to 1. It moves with reduced motion too. */
  opacity?: number;
  response: number;
  damping: number;
}>;
/** Works beside the style and material sinks, because it touches neither. */
export interface RootMotionSink {
  commit(values: RootMotionValues): void;
  /** Calls `done` once the motion asked for so far is at rest. Returns how to stop waiting. */
  settled(done: () => void): () => void;
  release(): void;
}
export const ROOT_MOTION_SINK_CAP = cap<RootMotionSink>('@proto.ui/feedback/root-motion-v1');
