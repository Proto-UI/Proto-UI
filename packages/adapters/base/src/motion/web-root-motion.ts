import type { RootMotionSink } from '@proto.ui/module-feedback';
import { RootMotion } from '@proto.ui/module-feedback/web';

/** Follows the current physical root, so a replaced element starts without movement. */
export function createWebRootMotionSink(surface: () => Element | null | undefined): RootMotionSink {
  let motion: RootMotion | undefined;
  let root: Element | null = null;
  let lifetime: AbortController | null = null;
  const release = () => {
    lifetime?.abort();
    lifetime = null;
    root = null;
  };
  return {
    commit({
      scale,
      response,
      damping,
      grow,
      pull,
      light,
      opacity,
      growAcross,
      stretch,
      hoverLight,
      fromAnchor,
      offsetX,
      offsetY,
      slideX,
      slideY,
      followX,
      followY,
      sizeDelay,
      blur,
      fold,
      placeResponse,
      placeDamping,
      laidOut,
    }) {
      motion ??= new RootMotion();
      const next = surface() ?? null;
      if (next !== root) {
        release();
        if (next) {
          root = next;
          lifetime = new AbortController();
          motion.attach(next, lifetime.signal);
        }
      }
      motion.sync(
        scale,
        response,
        damping,
        grow,
        pull,
        light,
        opacity,
        growAcross,
        stretch,
        hoverLight,
        fromAnchor,
        offsetX,
        offsetY,
        slideX,
        slideY,
        followX,
        followY,
        sizeDelay,
        blur,
        fold,
        placeResponse,
        placeDamping,
        laidOut
      );
    },
    settled: (done) => (motion ??= new RootMotion()).settled(done),
    release,
  };
}
