// @vitest-environment node
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  launchBrowser,
  runtimeSelectTrigger,
  startServer,
  stopServer,
  type RuntimeId,
} from '../helpers/browser-harness';

const LIBRARIES = '/en/ui-libraries';
const LABELS = { wc: 'Web Components', react: 'React', vue: 'Vue', vue2: 'Vue 2' } as const;
// A bound for a loaded machine; these cases check what happens, not how fast.
const SOON = { timeout: 15_000 };
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer(`${LIBRARIES}/base/checkbox/`);
  browser = await launchBrowser();
}, 150_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 30_000);

/** Opens the first example of a page in one runtime, as a reader who chose it before. */
async function example(
  route: string,
  runtime: RuntimeId,
  use: (page: Page, host: Locator) => Promise<void>,
  options: Parameters<Browser['newContext']>[0] = {}
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...options,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(
    (adapter) => localStorage.setItem('preferred-prototypes-adapter', adapter),
    runtime
  );
  try {
    await page.goto(`${baseUrl}${LIBRARIES}/${route}/`);
    const previewer = page.locator('[data-previewer-id]').first();
    await previewer.scrollIntoViewIfNeeded();
    const selected = runtimeSelectTrigger(previewer);
    await selected.waitFor();
    await expect
      .poll(async () => (await selected.textContent())?.trim(), SOON)
      .toBe(LABELS[runtime]);
    await use(page, previewer.locator('.host'));
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}
const focused = (target: Locator) =>
  expect.poll(() => target.evaluate((node) => node === document.activeElement), SOON);
const paint = (target: Locator) =>
  target.evaluate((node) => {
    const parts = [node, ...node.querySelectorAll('*'), ...(node.shadowRoot?.children ?? [])];
    return parts
      .map((part) => getComputedStyle(part))
      .map((css) => [css.boxShadow, css.outline, css.borderColor].join())
      .join('\n');
  });

it.each([
  ['base/checkbox', 'wc'],
  ['shadcn/checkbox', 'react'],
  ['brutalist/components/checkbox', 'vue'],
  ['duostrap/checkbox', 'vue2'],
  ['liquid-glass/checkbox', 'react'],
] as const)(
  '%s in %s answers a press and a key, shows its focus and fits a phone',
  async (route, runtime) => {
    await example(
      route,
      runtime,
      async (page, host) => {
        const checkbox = host.getByRole('checkbox').first();
        await checkbox.waitFor();
        const checked = () => expect.poll(() => checkbox.getAttribute('aria-checked'), SOON);
        const before = await checkbox.getAttribute('aria-checked');
        const after = before === 'true' ? 'false' : 'true';
        await checkbox.click();
        await checked().toBe(after);
        await focused(checkbox).toBe(true);

        // The browser shows the ring after a key only, so leave and come back by Tab.
        await checkbox.evaluate((node: HTMLElement) => node.blur());
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
        const resting = await paint(checkbox);
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        await focused(checkbox).toBe(true);
        await expect.poll(() => paint(checkbox), SOON).not.toBe(resting);
        await page.keyboard.press('Space');
        await checked().toBe(before);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(
          0
        );
      },
      { viewport: { width: 320, height: 720 } }
    );
  },
  90_000
);

it('centers the Brutalist Checkbox glyph inside its 20px framed box', async () => {
  await example('brutalist/components/checkbox', 'vue', async (page, host) => {
    const checkbox = host.getByRole('checkbox').first();
    await checkbox.waitFor();
    await checkbox.click();
    await expect.poll(() => checkbox.getAttribute('aria-checked'), SOON).toBe('true');
    const geometry = await checkbox.evaluate((node) => {
      const rect = (el: Element | null | undefined) => {
        if (!el) return null;
        const box = el.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height];
      };
      const indicator = node.querySelector(':scope > div');
      const svg = node.querySelector('svg');
      const path = svg?.querySelector('path');
      const bbox = path instanceof SVGGraphicsElement ? path.getBBox() : null;
      return {
        root: rect(node),
        indicator: rect(indicator),
        svg: rect(svg),
        path: bbox ? [bbox.x, bbox.y, bbox.width, bbox.height] : null,
      };
    });
    const [rx, ry, rw, rh] = geometry.root!;
    expect(rw).toBeCloseTo(20, 0);
    expect(rh).toBeCloseTo(20, 0);
    // The 16px indicator fills the 16px content box inside the 2px frame and is
    // centered on both axes.
    const [ix, iy, iw, ih] = geometry.indicator!;
    expect(iw).toBeCloseTo(16, 0);
    expect(ih).toBeCloseTo(16, 0);
    expect(ix - rx).toBeCloseTo(2, 0);
    expect(iy - ry).toBeCloseTo(2, 0);
    const [sx, sy, sw, sh] = geometry.svg!;
    expect(sw).toBeCloseTo(16, 0);
    expect(sh).toBeCloseTo(16, 0);
    expect(sx - rx).toBeCloseTo(2, 0);
    expect(sy - ry).toBeCloseTo(2, 0);
    // The check path sits around the 12,12 center of the 24x24 viewBox.
    const [px, py, pw, ph] = geometry.path!;
    expect(Math.abs(px + pw / 2 - 12)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(py + ph / 2 - 12)).toBeLessThanOrEqual(1);
  });
}, 90_000);

it('chooses an option of a Select by keyboard and returns to it', async () => {
  await example('shadcn/select', 'vue2', async (page, host) => {
    const trigger = host.getByRole('combobox').first();
    await trigger.waitFor();
    const before = await trigger.textContent();
    await trigger.press('Enter');
    const listbox = page.getByRole('listbox');
    await listbox.waitFor();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect.poll(() => listbox.count(), SOON).toBe(0);
    expect(await trigger.textContent()).not.toBe(before);
    await focused(trigger).toBe(true);
  });
}, 90_000);

it('names a Popover by its title and returns focus on Escape', async () => {
  await example('brutalist/components/popover', 'react', async (page, host) => {
    const trigger = host.locator('[aria-haspopup="dialog"]').first();
    await trigger.waitFor();
    await trigger.click();
    const popup = page.getByRole('dialog');
    await popup.waitFor();
    const title = await popup.evaluate(
      (node) => document.getElementById(node.getAttribute('aria-labelledby') ?? '')?.textContent
    );
    expect(title?.trim()).toBeTruthy();
    expect(await page.getByRole('dialog', { name: title!.trim() }).count()).toBe(1);
    await page.keyboard.press('Escape');
    await expect.poll(() => popup.count(), SOON).toBe(0);
    await focused(trigger).toBe(true);
  });
}, 90_000);

it('describes a focused control with its Tooltip until Escape', async () => {
  await example('base/tooltip', 'vue', async (page, host) => {
    const trigger = host.locator('[data-pui-root][tabindex="0"]').first();
    await trigger.waitFor();
    await trigger.focus();
    const tooltip = page.getByRole('tooltip');
    await tooltip.waitFor();
    expect(await trigger.getAttribute('aria-describedby')).toBe(await tooltip.getAttribute('id'));
    await page.keyboard.press('Escape');
    await expect.poll(() => tooltip.count(), SOON).toBe(0);
    await focused(trigger).toBe(true);
  });
}, 90_000);

it('turns a Spinner, and rests it for a reader who asks for less motion', async () => {
  const turning = async (reducedMotion: 'reduce' | 'no-preference') => {
    let running = -1;
    await example(
      'brutalist/components/spinner',
      'wc',
      async (page, host) => {
        await host.locator('wc-brutalist-spinner-root').first().waitFor();
        running = await host.evaluate(
          (node) =>
            node
              .getAnimations({ subtree: true })
              .filter((animation) => animation.playState === 'running').length
        );
      },
      { reducedMotion }
    );
    return running;
  };
  expect(await turning('no-preference')).toBeGreaterThan(0);
  expect(await turning('reduce')).toBe(0);
}, 120_000);

it.each(['wc', 'react', 'vue', 'vue2'] as const)(
  'keeps a Dialog in focus until Escape and lets a small screen reach all of it (%s)',
  async (runtime) => {
    await example(
      'shadcn/dialog',
      runtime,
      async (page, host) => {
        const trigger = host.locator('[aria-haspopup="dialog"]').first();
        await trigger.waitFor();
        await page.addStyleTag({ content: 'html { font-size: 200% }' });
        await trigger.press('Enter');
        const dialog = page.getByRole('dialog');
        await dialog.waitFor();
        const inside = () =>
          dialog.evaluate((node) => {
            const active = document.activeElement;
            return active !== null && active !== document.body && node.contains(active);
          });
        await expect.poll(inside, SOON).toBe(true);
        const actions = dialog.getByRole('button', { name: /^(Cancel|Save changes)$/ });
        await expect
          .poll(
            () =>
              actions.evaluateAll((buttons) => {
                if (buttons.length !== 2) return null;
                let footer = buttons[0].parentElement;
                while (footer && !footer.contains(buttons[1])) footer = footer.parentElement;
                if (!footer) return null;
                const { display, flexWrap } = getComputedStyle(footer);
                return [display, flexWrap];
              }),
            SOON
          )
          .toEqual(['flex', 'wrap-reverse']);
        for (let step = 0; step < 6; step++) {
          await page.keyboard.press('Tab');
          expect(await inside()).toBe(true);
        }
        const box = (await dialog.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        expect(box.y + box.height).toBeLessThanOrEqual(480);
        const last = dialog.getByRole('button').last();
        await last.scrollIntoViewIfNeeded();
        const action = (await last.boundingBox())!;
        expect(action.y).toBeGreaterThanOrEqual(box.y);
        expect(action.y + action.height).toBeLessThanOrEqual(box.y + box.height);
        await page.keyboard.press('Escape');
        await expect.poll(() => dialog.count(), SOON).toBe(0);
        await focused(trigger).toBe(true);
      },
      { viewport: { width: 320, height: 480 } }
    );
  },
  90_000
);

it('moves through a Dropdown Menu by arrow keys and closes on a choice', async () => {
  await example('duostrap/dropdown-menu', 'react', async (page, host) => {
    const trigger = host.locator('[aria-haspopup="menu"]').first();
    await trigger.waitFor();
    await trigger.press('Enter');
    const menu = page.getByRole('menu').first();
    await menu.waitFor();
    const current = () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return active?.getAttribute('role')?.startsWith('menuitem') ? active.textContent : null;
      });
    await expect.poll(current, SOON).toBeTruthy();
    const first = await current();
    await page.keyboard.press('ArrowDown');
    await expect.poll(current, SOON).not.toBe(first);
    expect(await current()).toBeTruthy();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.getByRole('menu').count(), SOON).toBe(0);
    await focused(trigger).toBe(true);
  });
}, 90_000);

it.each([
  ['duostrap/accordion', 'vue2'],
  ['base/collapsible', 'wc'],
] as const)(
  '%s in %s opens its content by key and fits a phone with enlarged text',
  async (route, runtime) => {
    await example(
      route,
      runtime,
      async (page, host) => {
        await page.addStyleTag({ content: 'html { font-size: 200% }' });
        const triggers = host.locator('[aria-expanded]');
        await triggers.first().waitFor();
        const states = await triggers.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('aria-expanded'))
        );
        expect(states).toContain('false');
        const trigger = triggers.nth(states.indexOf('false'));
        await trigger.press('Enter');
        await expect.poll(() => trigger.getAttribute('aria-expanded'), SOON).toBe('true');
        const content = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`);
        await content.waitFor();
        expect(await content.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
        await trigger.press('Space');
        await expect.poll(() => content.isVisible(), SOON).toBe(false);
      },
      { viewport: { width: 320, height: 720 } }
    );
  },
  90_000
);

it('moves a Slider by key and by pointer', async () => {
  await example('shadcn/slider', 'wc', async (page, host) => {
    const slider = host.getByRole('slider').first();
    await slider.waitFor();
    const value = async () => Number(await slider.getAttribute('aria-valuenow'));
    const start = await value();
    await slider.press('ArrowRight');
    await expect.poll(value, SOON).toBeGreaterThan(start);
    const stepped = await value();
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(value, SOON).toBeLessThan(stepped);
  });
}, 90_000);

it('names a Field by its label, ties an error to it and clears the error', async () => {
  await example('shadcn/field', 'react', async (page, host) => {
    const name = host.getByRole('textbox', { name: 'Username' });
    await name.waitFor();
    const invalid = () => name.getAttribute('aria-invalid');
    await host.getByText('Username', { exact: true }).click();
    await focused(name).toBe(true);
    await name.fill('ab');
    await host.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(invalid, SOON).toBe('true');
    const message = await name.evaluate((node) =>
      `${node.getAttribute('aria-describedby') ?? ''} ${node.getAttribute('aria-errormessage') ?? ''}`
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
    );
    expect(message.replace('Must be at least 3 characters.', '').trim()).not.toBe('');
    await name.fill('alex');
    await host.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(invalid, SOON).not.toBe('true');
  });
}, 90_000);

it('scrolls a Scroll Area by dragging its bar', async () => {
  await example('shadcn/scroll-area', 'vue', async (page, host) => {
    const scrolled = () =>
      host.evaluate((node) =>
        Math.max(...[...node.querySelectorAll('*')].map((element) => element.scrollTop))
      );
    const thumb = host.locator('[data-demo-ref="verticalThumb"]');
    await host.hover();
    await thumb.waitFor();
    expect(await scrolled()).toBe(0);
    const box = (await thumb.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    await expect.poll(scrolled, SOON).toBeGreaterThan(0);
  });
}, 90_000);

it('operates and names a control through its separate Label', async () => {
  await example('liquid-glass/label', 'vue', async (page, host) => {
    const control = host.getByRole('checkbox').first();
    await control.waitFor();
    const name = await control.evaluate((node) =>
      (node.getAttribute('aria-labelledby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .trim()
    );
    expect(name).not.toBe('');
    expect(await host.getByRole('checkbox', { name, exact: true }).count()).toBe(1);
    const before = await control.getAttribute('aria-checked');
    await host.getByText(name, { exact: true }).click();
    await expect.poll(() => control.getAttribute('aria-checked'), SOON).not.toBe(before);
    await focused(control).toBe(true);
  });
}, 90_000);

it('shows the full Web Components adapt label inside the progress card', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => localStorage.setItem('preview-engine', 'adapter'));
  const page = await context.newPage();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  try {
    await page.route('**/wc-adapter*', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`${baseUrl}/zh-cn/ui-libraries/liquid-glass/toggle/`);
    const label = page
      .locator('[data-previewer-id] [data-preview-progress] .pui-preview-progress__label')
      .first();
    await label.waitFor({ timeout: 45_000 });
    await expect
      .poll(async () => (await label.textContent())?.trim(), SOON)
      .toBe('正在适配 Web Components');
    const metrics = await label.evaluate((node) => {
      const el = node as HTMLElement;
      const card = el.closest('.pui-preview-progress__card') as HTMLElement;
      const preview = el.closest('.proto-previewer__preview') as HTMLElement;
      const cardRect = card.getBoundingClientRect();
      const previewRect = preview.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        text: el.textContent?.trim() ?? '',
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        textOverflow: style.textOverflow,
        whiteSpace: style.whiteSpace,
        cardWidth: cardRect.width,
        cardHeight: cardRect.height,
        withinPreview:
          cardRect.left >= previewRect.left - 1 && cardRect.right <= previewRect.right + 1,
      };
    });
    expect(metrics.text).toBe('正在适配 Web Components');
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    expect(metrics.textOverflow).not.toBe('ellipsis');
    expect(metrics.cardWidth).toBeLessThanOrEqual(216.5);
    expect(metrics.withinPreview).toBe(true);
  } finally {
    release();
    await context.close();
  }
}, 90_000);
