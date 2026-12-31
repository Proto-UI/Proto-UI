// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { PresencePath } from '../src/web';

const length = (px: number) => ({ px, rootText: 0, ownBox: 0 });
const place = [length(0), length(0)] as const;

function panel() {
  const root = document.createElement('div');
  const cancel = vi.fn();
  const animate = vi.fn(() => ({
    cancel,
    finished: new Promise(() => {}),
    effect: { getComputedTiming: () => ({ progress: 0 }) },
  }));
  root.animate = animate as unknown as HTMLElement['animate'];
  const path = new PresencePath(root, {
    closed: { translate: { cases: { left: [length(-40), length(0)] } } },
    entered: { translate: place },
  });
  return { path, animate, cancel };
}

describe('a presence path with cases', () => {
  it('starts from the translation of its case', () => {
    const { path, animate } = panel();
    path.enter('mounting', 200, { closedCase: 'left' });
    expect(animate).toHaveBeenCalledTimes(1);
    const [frames] = animate.mock.calls[0] as unknown as [{ translate: string[] }];
    expect(frames.translate[0]).toContain('-40px');
  });

  it('ends a phase at once, and stops the last one, where the case has no translation', async () => {
    const { path, animate, cancel } = panel();
    path.enter('mounting', 200, { closedCase: 'left' });
    path.enter('unmounting', 200, { closedCase: 'toString' });
    expect(animate).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    await new Promise<void>((done) => path.settled(done));
  });
});
