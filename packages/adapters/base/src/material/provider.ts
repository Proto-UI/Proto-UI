import type { EffectsPort } from '@proto.ui/core';
import type { VisualFeedbackSink } from '@proto.ui/module-feedback';
import type { MaterialHostProvider } from '@proto.ui/module-feedback/web';

// A compiled part writes its style before it hands on a frame, and a sink never changes the tokens.
const WRITTEN: EffectsPort = { queueStyle() {}, requestFlush() {}, flushNow() {} };

/** Gives compiled parts the glass of Adapter parts: the same sink draws and decides for both. */
export function createWebMaterialProvider(
  create: (root: HTMLElement, effects: EffectsPort) => VisualFeedbackSink
): MaterialHostProvider {
  return {
    painter(root: HTMLElement) {
      const sink = create(root, WRITTEN);
      let revision = 0;
      return {
        commit: ({ tokens, slot, candidates }) =>
          sink.commit({
            view: 0,
            revision: ++revision,
            style: { kind: 'tw', tokens },
            material: { slot, candidates },
          }),
        release: () => sink.release(0),
      };
    },
  };
}
