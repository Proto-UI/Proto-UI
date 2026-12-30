import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
import { BRUTALIST_STYLE_TOKENS } from '../../../cli/src/generated/brutalist-style-tokens';
import { datePickerRoot, datePickerContent, datePickerDay } from '../src/date-picker';

for (const proto of [datePickerRoot, datePickerContent, datePickerDay]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const tokens = (el: HTMLElement) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('brutalist-date-picker-day today rule ordering', () => {
  it('gates today bg-transparent off hovered, rangePending, and rangeMiddle while keeping bold font', async () => {
    const root = document.createElement(datePickerRoot.name);
    setElementProps(root, {
      mode: 'single',
      defaultOpen: true,
      defaultMonth: '2026-06',
      today: '2026-06-15',
      value: '2026-06-10',
    });
    const content = document.createElement(datePickerContent.name);
    const todayCell = document.createElement(datePickerDay.name);
    setElementProps(todayCell, { date: '2026-06-15' });
    const firstCell = document.createElement(datePickerDay.name);
    setElementProps(firstCell, { date: '2026-06-01' });
    content.append(firstCell, todayCell);
    root.append(content);
    document.body.append(root);
    await flush();

    expect(firstCell.textContent).toBe('1');
    expect(todayCell.textContent).toBe('15');
    const actual = tokens(todayCell);
    const gatedTodayBg =
      'data-[today]:not-[data-hovered]:not-[data-range-middle]:not-[data-range-pending]:not-[data-selected]:bg-transparent';
    expect(actual).toContain(gatedTodayBg);
    expect(actual).not.toContain('data-[today]:not-[data-selected]:bg-transparent');
    expect(actual).toContain('data-[today]:not-[data-selected]:font-bold');
    expect(actual).toContain('data-[today]:not-[data-selected]:font-heading');
    expect(BRUTALIST_STYLE_TOKENS).toContain(gatedTodayBg);

    const css = renderProtoStyleTokenCss(actual);
    expect(css).not.toContain('Unsupported Proto UI style tokens');
    expect(css).toContain(
      '[data-today]:not([data-hovered]):not([data-range-middle]):not([data-range-pending]):not([data-selected])'
    );

    todayCell.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(todayCell.hasAttribute('data-today')).toBe(true);
    expect(todayCell.hasAttribute('data-hovered')).toBe(true);
    expect(todayCell.hasAttribute('data-selected')).toBe(false);
  });
});
