import {
  AUTHORING_MOTION_INPUTS,
  motionInputError,
  motionSizeError,
  type AuthoringMotionInput,
} from './authoring-contract.ts';
import type { ReadContext, ReadHandle, ViewDefinition } from './authoring-types.ts';
import type { HitParticipationHandle } from './hit-participation';
import type { ImageViewHandle } from './image-view';
import type { PropsBaseType } from '@proto.ui/types';
import type { TextControlHandle } from './text-control';

export type ImageViewRuntimeFacade = {
  declare<P extends PropsBaseType = PropsBaseType>(): ImageViewHandle<P>;
};
export type HitParticipationRuntimeFacade = {
  getHitParticipation<P extends PropsBaseType = PropsBaseType>(): HitParticipationHandle<P>;
};
export type TextControlRuntimeFacade = {
  declare<P extends PropsBaseType = PropsBaseType>(): TextControlHandle<P>;
};
export type MotionValues = Partial<Record<AuthoringMotionInput, number>> &
  Record<'response' | 'damping', number> & {
    /** declareRoot 帧可在悬停和按住时只绘制局部光斑，保留原有文字颜色。 */
    hoverLight?: number;
  };
export type MotionRuntimeFacade = {
  motion?: { declareRoot(): (values: MotionValues) => void; settled(done: () => void): () => void };
};

/** Checks def.view.motion and gives the host its values whenever one of them changes. */
export function declareMotion(
  options: Parameters<ViewDefinition['motion']>[0],
  feedback: unknown,
  resolve: (read: ReadContext, input: number | ReadHandle<number>) => number,
  sync: (compute: (read: ReadContext) => unknown, apply: (value: unknown) => void) => void
): void {
  for (const name of AUTHORING_MOTION_INPUTS) {
    const error = motionInputError(name, options?.[name]);
    if (error) throw new TypeError(`[Authoring] view.motion ${name} ${error}`);
  }
  const error = motionSizeError(options);
  if (error) throw new TypeError(`[Authoring] view.motion ${error}`);
  const commit = (feedback as MotionRuntimeFacade | undefined)?.motion?.declareRoot();
  sync(
    (read) =>
      Object.fromEntries(
        AUTHORING_MOTION_INPUTS.map((name) => {
          const input = options[name];
          return [name, input === undefined ? undefined : resolve(read, input)];
        })
      ),
    (values) => commit?.(values as MotionValues)
  );
}

/** Calls `done` when the root motion of this part is at rest. Returns how to stop waiting. */
export function motionSettled(feedback: unknown, done: () => void): () => void {
  const motion = (feedback as MotionRuntimeFacade | undefined)?.motion;
  if (!motion) {
    done();
    return () => undefined;
  }
  return motion.settled(done);
}
