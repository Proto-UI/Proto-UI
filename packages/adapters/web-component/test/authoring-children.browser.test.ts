// @vitest-environment node
import { expect, it } from 'vitest';
import type { RunHandle } from '@proto.ui/core';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';

const harness = useShadowBrowserHarness();

async function observe(profile: 'omitted' | 'direct' | 'split') {
  const page = await harness.browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: harness.script });
    const result = await page.evaluate(
      async ({ profile, artifact }) => {
        const { adapt, define, author } = (window as any).Closeout;
        let run!: RunHandle<any>;
        const leaf = define({
          name: 'keyed-leaf',
          setup(def: any) {
            def.lifecycle.onCreated((owner: RunHandle<any>) => {
              run = owner;
            });
            def.expose('capture', () => run.lifecycle.captureViewOperation());
            return (r: any) => r.slot();
          },
        });
        let renders = 0;
        const parent = author({
          name: 'keyed-parent',
          setup() {
            return (r: any) => {
              renders++;
              return r.el('section', {}, [r.child(leaf, { key: 'stable', props: {} })]);
            };
          },
        });
        const options =
          profile === 'omitted'
            ? {}
            : {
                shadow:
                  profile === 'direct'
                    ? true
                    : { mode: 'open', presentation: 'split', styleArtifact: artifact },
              };
        const Root = adapt(parent, options);
        const root = new Root();
        document.body.append(root);
        const child = () =>
          (root.shadowRoot ?? root).querySelector('section').firstElementChild as HTMLElement;
        const first = child();
        const input = document.createElement('input');
        first.append(input);
        input.focus();
        const focused = () => (root.shadowRoot ?? document).activeElement === input;
        const pending = (first as any).getExposes().capture();
        const before = { focus: focused(), current: pending.isCurrent(), renders };
        const complete = Promise.resolve().then(() => {
          if (pending.isCurrent()) input.value = 'done';
        });
        root.update();
        await complete;
        const after = {
          focus: focused(),
          current: pending.isCurrent(),
          retained: child() === first,
          value: input.value,
          renders,
        };
        const shadow = first.shadowRoot;
        const surface = shadow?.querySelector('[part="surface"]');
        const split = !!surface?.querySelector('slot');
        const styled =
          !!shadow && (shadow.adoptedStyleSheets.length > 0 || !!shadow.querySelector('style'));
        root.remove();
        return { shadow: !!shadow, split, styled, before, after, withdrawn: !pending.isCurrent() };
      },
      { profile, artifact: renderProtoShadowSplitStyleArtifact([]) }
    );
    expect(errors).toEqual([]);
    return result;
  } finally {
    await page.close();
  }
}

it('keeps authored children in Light DOM when shadow is omitted', async () => {
  expect((await observe('omitted')).shadow).toBe(false);
});

it('preserves direct Shadow DOM on authored children', async () => {
  expect(await observe('direct')).toMatchObject({ shadow: true, split: false });
});

it('passes the generated split profile and its styles to authored children', async () => {
  expect(await observe('split')).toMatchObject({ shadow: true, split: true, styled: true });
});

it('preserves focus and the pending child view operation across a split parent rerender', async () => {
  const { before, after, withdrawn } = await observe('split');
  expect(before).toMatchObject({ focus: true, current: true });
  expect(after.renders).toBeGreaterThan(before.renders);
  expect(after).toMatchObject({ retained: true, focus: true, current: true, value: 'done' });
  expect(withdrawn).toBe(true);
});
