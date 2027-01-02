import { isCoreHandle } from './handle.ts';
import type { AuthoringLayer } from './authoring-layer.ts';
import type {
  PresenceConfigurePatch,
  PresenceInterrupt,
  PresenceViewHandle,
  ViewDefinition,
} from './authoring-types.ts';

function validateInterrupt(value: unknown): PresenceInterrupt {
  if (value !== 'reverse' && value !== 'wait' && value !== 'immediate')
    throw new TypeError(`[Authoring] invalid presence interrupt: ${String(value)}`);
  return value;
}

export function createPresenceViewHandle(
  layer: AuthoringLayer,
  options: Parameters<ViewDefinition['presence']>[0]
): PresenceViewHandle {
  if (options.content !== undefined && options.content !== 'retain')
    throw new TypeError('[Authoring] invalid retained presence content');
  if (typeof options.interrupt === 'string') validateInterrupt(options.interrupt);
  else if (options.interrupt !== undefined && !isCoreHandle(options.interrupt))
    throw new TypeError('[Authoring] invalid presence interrupt');
  layer.presence(options);
  return Object.freeze({
    controls: Object.freeze({
      capturePreparation() {
        return layer.capturePreparation?.() ?? null;
      },
      enter() {
        layer.presenceControl?.('enter');
      },
      leave() {
        layer.presenceControl?.('leave');
      },
      complete() {
        layer.presenceControl?.('complete');
      },
    }),
    configure(patch: PresenceConfigurePatch) {
      if (!patch || typeof patch !== 'object')
        throw new TypeError('[Authoring] view.presence configure requires an object');
      if (patch.interrupt !== undefined) {
        if (typeof patch.interrupt === 'string') validateInterrupt(patch.interrupt);
        else if (!isCoreHandle(patch.interrupt))
          throw new TypeError('[Authoring] invalid presence interrupt');
      }
      layer.presenceConfigure?.(patch);
    },
    interrupt(mode: Parameters<PresenceViewHandle['interrupt']>[0]) {
      const next = isCoreHandle(mode) ? mode : validateInterrupt(mode);
      layer.presenceInterrupt?.(next as never);
    },
    setPresent(shown: boolean) {
      if (typeof shown !== 'boolean')
        throw new TypeError('[Authoring] view.presence setPresent requires a boolean');
      layer.presenceSetPresent?.(shown);
    },
    owner() {
      const owner = layer.presenceOwner?.();
      if (!owner) throw new Error('[Authoring] view.presence owner is unavailable');
      return owner;
    },
  });
}
