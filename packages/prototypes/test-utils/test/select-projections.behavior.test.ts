import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as bootstrap from '../../duostrap/src/select';
import * as glass from '../../liquid-glass/src/select';
import { styleContains } from '../style';
const families = [
  ['duostrap', bootstrap],
  ['liquid-glass', glass],
] as const;
for (const [family, projection] of families) {
  const {
    selectContent,
    selectSurface,
    selectViewport,
    selectItem,
    selectItemText,
    selectRoot,
    selectTrigger,
    selectValue,
  } = projection;

  AdaptToWebComponent(selectRoot as any);
  AdaptToWebComponent(selectTrigger as any);
  AdaptToWebComponent(selectValue as any);
  AdaptToWebComponent(selectContent as any);
  AdaptToWebComponent(selectSurface);
  AdaptToWebComponent(selectViewport);
  AdaptToWebComponent(selectItem as any);
  AdaptToWebComponent(selectItemText);

  async function flush(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await flush();
  }

  function createSelect(options?: {
    root?: Record<string, unknown>;
    trigger?: Record<string, unknown>;
    value?: Record<string, unknown>;
    content?: Record<string, unknown>;
    items?: Array<Record<string, unknown>>;
  }) {
    const root = document.createElement(`${family}-select-root`) as any;
    const trigger = document.createElement(`${family}-select-trigger`) as any;
    const value = document.createElement(`${family}-select-value`) as any;
    const content = document.createElement(`${family}-select-content`) as any;
    const surface = document.createElement(`${family}-select-surface`);
    const viewport = document.createElement(`${family}-select-viewport`);
    const items = (
      options?.items ?? [
        { value: 'alpha', textValue: 'Alpha' },
        { value: 'beta', textValue: 'Beta' },
        { value: 'gamma', textValue: 'Gamma' },
      ]
    ).map((props) => {
      const item = document.createElement(`${family}-select-item`) as any;
      const text = document.createElement(`${family}-select-item-text`);
      setElementProps(item, props);
      text.textContent = String(props.textValue ?? props.value ?? 'Option');
      item.appendChild(text);
      viewport.appendChild(item);
      return item;
    });
    setElementProps(root, options?.root ?? {});
    setElementProps(trigger, options?.trigger ?? {});
    setElementProps(value, options?.value ?? { placeholder: 'Pick one' });
    setElementProps(content, options?.content ?? {});
    trigger.appendChild(value);
    surface.appendChild(viewport);
    content.appendChild(surface);
    root.append(trigger, content);
    document.body.appendChild(root);
    return { root, trigger, value, content, surface, viewport, items };
  }

  afterEach(async () => {
    document.body.replaceChildren();
    await flush();
    vi.useRealTimers();
  });

  describe(`${family}: own paint around the Base Select`, () => {
    it('preserves wrapping slots, logical alignment and collision-bounded paint through the connected parts', async () => {
      vi.useFakeTimers();
      const long = 'LongUnbrokenOptionLabels'.repeat(15);
      const { root, trigger, value, content, surface, viewport, items } = createSelect({
        root: { defaultValue: 'long' },
        items: [{ value: 'long', textValue: long }],
      });
      await settle();
      expect(value.textContent).toBe(long);
      for (const host of [root, trigger, value, items[0]])
        expect(styleContains(host, 'min-w-0')).toBe(true);
      for (const host of [trigger, value, items[0]]) {
        expect(styleContains(host, 'text-start')).toBe(true);
        expect(styleContains(host, 'whitespace-normal')).toBe(true);
        expect(
          (host.getAttribute('data-pui-style') ?? '')
            .split(/\s+/)
            .some((token: string) => /^h-/.test(token))
        ).toBe(false);
      }
      expect(styleContains(value, 'pointer-events-none')).toBe(true);
      trigger.click();
      await settle();
      expect(content.getExposes().isPresent.get()).toBe(true);
      const paint = family === 'liquid-glass' ? surface : content;
      expect(styleContains(paint, family === 'duostrap' ? 'bg-white' : 'bg-secondary')).toBe(true);
      expect(styleContains(paint, 'max-w-[var(--proto-ui-available-width)]')).toBe(true);
      expect(styleContains(paint, 'max-h-[var(--proto-ui-available-height)]')).toBe(true);
      expect(styleContains(viewport, 'overflow-y-auto')).toBe(true);
      expect(styleContains(content, 'overflow-y-auto')).toBe(false);
      expect(styleContains(surface, 'overflow-y-auto')).toBe(false);
      expect(viewport.contains(items[0])).toBe(true);
      expect(items[0].querySelector('svg path')).not.toBeNull();
      expect(trigger.querySelector('svg')).not.toBeNull();
    });
  });
}
