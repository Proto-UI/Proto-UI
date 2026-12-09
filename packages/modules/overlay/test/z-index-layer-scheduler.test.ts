import { describe, expect, it } from 'vitest';
import { createZIndexOverlayLayerScheduler } from '../src/web/z-index-layer-scheduler';

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest])
  );
}

describe('overlay z-index layer scheduler', () => {
  it.each(['dialog', 'alertDialog', 'drawer'] as const)(
    'keeps %s masks below content for every attach order',
    (family) => {
      const roles = [`${family}-mask`, `${family}-content`, 'overlay'] as const;
      for (const order of permutations(roles)) {
        const scheduler = createZIndexOverlayLayerScheduler();
        const targets = new Map(roles.map((role) => [role, document.createElement('div')]));
        const releases = order.map((role) =>
          scheduler.attach(targets.get(role)!, {
            role,
            offset: 0,
            modal: false,
            portal: false,
          })
        );
        const mask = Number(targets.get(`${family}-mask`)!.style.zIndex);
        const content = Number(targets.get(`${family}-content`)!.style.zIndex);
        expect(content, JSON.stringify(order)).toBeGreaterThan(mask);
        for (const release of releases.reverse()) release();
        for (const target of targets.values()) expect(target.style.zIndex).toBe('');
      }
    }
  );
});
