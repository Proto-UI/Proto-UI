// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

it('rebounds on a held stop without changing the value or centre of scalar, Field and Values thumbs', async () => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      contents: `import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import { sliderRoot, sliderTrack, sliderThumb, sliderFieldThumb,
          sliderValuesRoot, sliderValuesTrack, sliderValuesThumb } from './slider';
        import { fieldRoot } from './field';
        for (const part of [fieldRoot, sliderRoot, sliderTrack, sliderThumb, sliderFieldThumb,
          sliderValuesRoot, sliderValuesTrack, sliderValuesThumb]) AdaptToWebComponent(part);
        for (const thumb of [sliderThumb, sliderFieldThumb, sliderValuesThumb]) {
          const values = thumb === sliderValuesThumb;
          const root = document.createElement((values ? sliderValuesRoot : sliderRoot).name);
          const track = document.createElement((values ? sliderValuesTrack : sliderTrack).name);
          const knob = document.createElement(thumb.name);
          const rtl = thumb === sliderFieldThumb;
          setElementProps(root, { defaultValue: values ? [50] : 50, direction: rtl ? 'rtl' : 'ltr' });
          track.style.cssText = 'display:block;position:relative;width:400px;height:6px;margin:60px';
          const p = values ? '--pui-percentage' : '--pui-display-percentage';
          knob.style.cssText = 'position:absolute;top:-9px;width:37px;height:24px;'
            + (rtl ? 'right' : 'left') + ':calc(var(' + p + ')*1% - 18.5px)';
          track.append(knob);
          root.append(track);
          if (thumb === sliderFieldThumb) {
            const field = document.createElement(fieldRoot.name);
            field.append(root);
            document.body.append(field);
          } else document.body.append(root);
        }`,
    },
    bundle: true,
    write: false,
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' });
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const knobs = page.getByRole('slider');
    expect(await knobs.count()).toBe(3);
    for (const [index, value] of ['90', '10', '90'].entries()) {
      const knob = knobs.nth(index);
      await knob.hover();
      await page.mouse.down();
      await expect.poll(() => knob.evaluate((el) => el.style.scale)).toBe('1.55');
      const box = (await knob.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x + 160, y, { steps: 10 });
      const samples = await knob.evaluate(async (el) => {
        const start = performance.now();
        const frames = [];
        do {
          await new Promise(requestAnimationFrame);
          const rect = el.getBoundingClientRect();
          frames.push({
            width: rect.width,
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2,
            value: el.getAttribute('aria-valuenow'),
          });
        } while (performance.now() - start < 1500);
        return frames;
      });
      const widths = samples.map((s) => s.width);
      const peak = Math.max(...widths);
      expect(peak).toBeGreaterThan(59);
      expect(Math.min(...widths.slice(widths.indexOf(peak)))).toBeLessThan(56);
      expect(widths.at(-1)).toBeCloseTo(37 * 1.55, 3);
      for (const sample of samples) {
        expect(sample.value).toBe(value);
        expect(sample.x).toBeCloseTo(x + 160, 1);
        expect(sample.y).toBeCloseTo(y, 1);
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect.poll(() => knob.evaluate((el) => el.getBoundingClientRect().width)).toBe(37);
      await page.mouse.move(x, y, { steps: 5 });
      expect((await knob.boundingBox())!.width).toBe(37);
      await page.mouse.up();
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
  } finally {
    await browser.close();
  }
}, 60_000);
