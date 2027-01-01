import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype } from '@proto.ui/core/authoring';
import { asSliderValuesRoot } from '@proto.ui/prototypes-base/slider/values-root/proto';
import {
  sliderValuesRoot,
  sliderValuesTrack,
  sliderValuesThumb,
  sliderValuesIndicator,
  sliderValuesLabel,
  sliderValuesValue,
} from '../src/slider';
for (const p of [
  sliderValuesRoot,
  sliderValuesTrack,
  sliderValuesThumb,
  sliderValuesIndicator,
  sliderValuesLabel,
  sliderValuesValue,
])
  AdaptToWebComponent(p);
const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
const part = (name: string, props: Record<string, unknown> = {}) => {
  const el = document.createElement(name) as any;
  setElementProps(el, props);
  return el;
};
async function fixture(props: Record<string, unknown> = {}, count = 0) {
  const root = part('base-slider-values-root', props),
    track = part('base-slider-values-track');
  const thumbs = Array.from({ length: count }, (_, index) =>
    part('base-slider-values-thumb', { index })
  );
  track.append(...thumbs);
  root.append(track);
  document.body.append(root);
  await flush();
  return {
    root,
    track,
    thumbs,
    x: root.getExposes(),
    update: async (p: Record<string, unknown>) => {
      setElementProps(root, p);
      await flush();
    },
  };
}
for (const min of [20, -30])
  it(`omitted default derives from resolved min ${min}`, async () => {
    const f = await fixture({ min, max: 100 });
    expect(f.x.getValue()).toEqual([min]);
    expect(f.x.getDisplayValue()).toEqual([min]);
  });
it('preserves unsorted owner and array shape while deriving sorted display', async () => {
  const input = Object.freeze([80, 20]);
  const f = await fixture({ value: input });
  expect(f.x.getValue()).toEqual([80, 20]);
  expect(f.x.getDisplayValue()).toEqual([20, 80]);
  expect(input).toEqual([80, 20]);
  await f.update({ value: [] });
  expect(f.x.getValue()).toEqual([]);
  expect(f.x.getDisplayValue()).toEqual([]);
  await f.update({ value: [7] });
  expect(f.x.getValue()).toEqual([7]);
});
it('does not quantize, impose global spacing or clamp array owner slots', async () => {
  const f = await fixture({
    defaultValue: [-10, 2.3, 2.3, 200],
    step: 7,
    minStepsBetweenValues: 5,
  });
  expect(f.x.getValue()).toEqual([-10, 2.3, 2.3, 200]);
  expect(f.x.getDisplayValue()).toEqual([-10, 2.3, 2.3, 200]);
});
for (const bad of [{ step: 0 }, { min: 100, max: 0 }])
  it(`recovers initial controlled policy ${JSON.stringify(bad)}`, async () => {
    const f = await fixture({ value: [20, 80], ...bad });
    expect(f.x.getValue()).toEqual([]);
    await f.update({ value: [30, 70] });
    expect(f.x.getValue()).toEqual([30, 70]);
    expect(f.x.diagnostic.get()).toBe('');
  });
it('safe creation owner survives an initially invalid policy', async () => {
  const f = await fixture({ defaultValue: [20, 80], step: 0 });
  expect(f.x.getValue()).toEqual([]);
  await f.update({ defaultValue: [30, 70], step: 1 });
  expect(f.x.getValue()).toEqual([20, 80]);
  expect(f.x.requestValues([40, 60])).toBe(true);
  expect(f.x.resetValue()).toBe(true);
  expect(f.x.getValue()).toEqual([20, 80]);
});
for (const value of [{}, [true]])
  it(`recovers wrong-shape resolved controlled input ${JSON.stringify(value)}`, async () => {
    const f = await fixture({ value });
    expect(f.x.getValue()).toEqual([0]);
    await f.update({ value: [30, 70] });
    expect(f.x.getValue()).toEqual([30, 70]);
  });
it('follows an owner that comes and goes, and no empty spelling counts as one', async () => {
  const f = await fixture({ defaultValue: [20] });
  await f.update({ defaultValue: [20], value: undefined });
  expect(f.x.getValue()).toEqual([20]);
  await f.update({ value: [30] });
  expect(f.x.requestValues([40])).toBe(true);
  expect(f.x.getValue()).toEqual([30]);
  await f.update({ defaultValue: [20] });
  expect(f.x.getValue()).toEqual([30]);
  expect(f.x.requestValues([40])).toBe(true);
  expect(f.x.getValue()).toEqual([40]);
});
it('controlled ignored proposal remains the last eligible commit even after same-owner no-op', async () => {
  const f = await fixture({ value: [50] }),
    changes: any[] = [],
    commits: any[] = [];
  f.root.addEventListener('valueChange', (e: CustomEvent) => changes.push(e.detail.value));
  f.root.addEventListener('valueCommit', (e: CustomEvent) => commits.push(e.detail.value));
  expect(f.x.beginInteraction()).toBe(true);
  expect(f.x.requestValues([60])).toBe(true);
  expect(f.x.requestValues([50])).toBe(false);
  expect(f.x.getValue()).toEqual([50]);
  expect(f.x.commitValue()).toBe(true);
  expect(f.x.commitValue()).toBe(false);
  expect(changes).toEqual([[60]]);
  expect(commits).toEqual([[60]]);
});
it('net-zero logical roundtrip can commit, and cancellation does not restore owner', async () => {
  const f = await fixture({ defaultValue: [50] }),
    commits: any[] = [];
  f.root.addEventListener('valueCommit', (e: CustomEvent) => commits.push(e.detail.value));
  f.x.beginInteraction();
  f.x.requestValues([60]);
  f.x.requestValues([50]);
  expect(f.x.commitValue()).toBe(true);
  expect(commits).toEqual([[50]]);
  f.x.beginInteraction();
  f.x.requestValues([70]);
  f.x.cancelInteraction();
  expect(f.x.getValue()).toEqual([70]);
  expect(f.x.commitValue()).toBe(false);
});
it('controlled comparisons use the given order and the given value, not what the Thumbs show', async () => {
  const f = await fixture({ value: [80, 20] });
  expect(f.x.requestValues([20, 80])).toBe(true);
  expect(f.x.getValue()).toEqual([80, 20]);
  await f.update({ value: [200], max: 100 });
  expect(f.x.getDisplayValue()).toEqual([200]);
  expect(f.x.requestValues([100])).toBe(true);
  expect(f.x.getValue()).toEqual([200]);
});
it('indexed keyboard reaches only its current mapped slot and projects ARIA', async () => {
  const f = await fixture({ defaultValue: [20, 80], step: 5 }, 2);
  const thumb = f.thumbs[0],
    x = thumb.getExposes();
  expect(x.value.get()).toBe(20);
  x.focusSelf();
  await flush();
  thumb.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await flush();
  expect(f.x.getValue()).toEqual([25, 80]);
  expect(x.value.get()).toBe(25);
  expect(thumb.getAttribute('aria-valuenow')).toBe('25');
  expect(thumb.getAttribute('aria-valuemin')).toBe('0');
  expect(thumb.getAttribute('aria-valuemax')).toBe('100');
});
it('mapping invalidity blocks edits then recovers, including empty owner and retained nodes', async () => {
  const f = await fixture({ value: [20, 80] }, 2);
  setElementProps(f.thumbs[1], { index: 0 });
  await flush();
  expect(f.x.requestThumbValue(0, 30)).toBe(false);
  setElementProps(f.thumbs[1], { index: 1 });
  await flush();
  expect(f.x.requestThumbValue(0, 30)).toBe(true);
  await f.update({ value: [] });
  expect(f.thumbs[0].getExposes().disabled.get()).toBe(true);
  expect(f.x.requestThumbValue(0, 30)).toBe(false);
  await f.update({ value: [20, 80] });
  expect(f.thumbs[0].getExposes().disabled.get()).toBe(false);
});
it('direction changes only horizontal keys and readOnly blocks editing but preserves owner', async () => {
  const f = await fixture(
    { defaultValue: [20, 80], step: 5, direction: 'rtl', orientation: 'vertical' },
    2
  );
  expect(f.x.requestKeyboardValue(0, 'ArrowRight')).toBe(true);
  expect(f.x.getValue()).toEqual([15, 80]);
  expect(f.x.requestKeyboardValue(0, 'ArrowUp')).toBe(true);
  expect(f.x.getValue()).toEqual([20, 80]);
  await f.update({ readOnly: true });
  expect(f.x.requestKeyboardValue(0, 'End')).toBe(false);
  expect(f.x.getValue()).toEqual([20, 80]);
});
it('multiple indicators and Value read derived sorted display', async () => {
  const f = await fixture({ value: [80, 20, 50] }, 3),
    a = part('base-slider-values-indicator'),
    b = part('base-slider-values-indicator', { startIndex: 0, endIndex: 1 }),
    v = part('base-slider-values-value');
  f.track.append(a, b);
  f.root.append(v);
  await flush();
  expect(a.getExposes().startPercentage.get()).toBe(20);
  expect(a.getExposes().endPercentage.get()).toBe(80);
  expect(b.getExposes().extent.get()).toBe(30);
  expect(v.textContent).toBe('20, 50, 80');
});
it('effective disabled/readOnly facts still follow Props when numerical configuration is invalid', async () => {
  const f = await fixture({ value: [20, 80], step: 0, disabled: true });
  expect(f.x.disabled.get()).toBe(true);
  await f.update({ value: [20, 80], step: 0, readOnly: true });
  expect(f.x.readOnly.get()).toBe(true);
  // Limits that make no sense disable the group, with and without a Field.
  expect(f.x.disabled.get()).toBe(true);
  expect(f.x.getValue()).toEqual([]);
  await f.update({ value: [20, 80], step: 1, readOnly: true });
  expect(f.x.disabled.get()).toBe(false);
});

it('lets a skin read and follow both original axis inputs without redeclaring them', async () => {
  const skin = definePrototype({
    name: 'test-slider-values-axis-skin',
    setup(def) {
      const { orientation, direction } = asSliderValuesRoot();
      const layout = def.derive<string>(
        'skinLayout',
        (read) => read.get(orientation) + ':' + read.get(direction)
      );
      def.expose.state('skinLayout', layout);
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });
  AdaptToWebComponent(skin);
  const root = part(skin.name, { defaultValue: [20, 80] });
  document.body.append(root);
  await flush();
  const x = root.getExposes();
  expect(x.skinLayout.get()).toBe('horizontal:ltr');
  setElementProps(root, { orientation: 'vertical', direction: 'rtl' });
  await flush();
  expect(x.skinLayout.get()).toBe('vertical:rtl');
  expect(x.getValue()).toEqual([20, 80]);
  setElementProps(root, { direction: 'ltr' });
  await flush();
  expect(x.skinLayout.get()).toBe('horizontal:ltr');
});
