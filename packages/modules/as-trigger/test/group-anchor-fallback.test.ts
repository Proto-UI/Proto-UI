import { describe, expect, it, vi } from 'vitest';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import {
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '../src/caps';
import { AsTriggerModuleImpl } from '../src/impl';

describe('AsTriggerModuleImpl legacy fallback without group event target cap', () => {
  it.each([false, true])(
    'redirects nested triggers to groupAnchor with explicit carriers=%s',
    (explicit) => {
      const outer = new EventTarget();
      const inner = new EventTarget();
      const parents = new Map<unknown, unknown>([
        [outer, null],
        [inner, outer],
      ]);
      const proto = {
        name: 'legacy-trigger',
        setup() {},
        __asHooks: [{ name: 'as-trigger' }],
        ...(explicit
          ? {
              rootSurface: {
                resolution: { kind: 'host' },
                layout: { kind: 'explicit', targets: { react: 'block' } },
              },
            }
          : {}),
      };

      const makeModule = (instance: EventTarget) => {
        const caps = new CapsVault();
        caps.attachBase([
          [SYS_CAP, { ensureSetup() {} } as any],
          [AS_TRIGGER_INSTANCE_CAP, instance],
          [AS_TRIGGER_PARENT_CAP, (token: unknown) => parents.get(token) ?? null],
          [AS_TRIGGER_GET_PROTO_CAP, () => proto as any],
        ]);
        const redirectSemanticRoot = vi.fn();
        const mod = new AsTriggerModuleImpl(caps, 'legacy-trigger', {
          redirectSemanticRoot,
        } as any);
        return { mod, redirectSemanticRoot };
      };

      const outerMod = makeModule(outer);
      const innerMod = makeModule(inner);

      outerMod.mod.apply();
      expect(outerMod.redirectSemanticRoot).toHaveBeenCalledWith(outer);

      innerMod.mod.apply();
      expect(innerMod.redirectSemanticRoot).toHaveBeenCalledWith(outer);
    }
  );
});
