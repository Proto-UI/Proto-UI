// @vitest-environment node
import { expect, it } from 'vitest';
// @ts-expect-error The build scripts have no declarations.
import { planDemos } from '../../../scripts/native-preview/plan.mjs';

/** The tokens go through the library vocabulary, as those of a real demo do. */
function reasonsOf(target: string, tokens: string[]) {
  const demos = new Map(
    tokens.map((className) => [
      className,
      { id: className, file: '', spec: { root: { kind: 'box', className } } },
    ])
  );
  return Object.fromEntries(planDemos(target, demos, new Map()).reasons);
}

it('leaves out a demo with a token that the renderer of the target does not draw', () => {
  const common = ['p-2', 'flex', 'items-center', 'w-full', 'cursor-pointer', 'shrink-0'];
  const layout = ['absolute', 'top-0', 'overflow-hidden', 'flex-1', 'self-start'];
  const flutter = reasonsOf('flutter', [...common, ...layout]);
  expect(Object.keys(flutter).sort()).toEqual([...layout].sort());
  expect(flutter.absolute).toBe('absolute: Flutter does not draw position: absolute.');
  const gpui = reasonsOf('gpui', [...common, ...layout, 'scale-95']);
  expect(Object.keys(gpui).sort()).toEqual(['scale-95']);
});
