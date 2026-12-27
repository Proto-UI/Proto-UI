import { afterEach, describe, expect, it } from 'vitest';
import { createRendererPrimitives, isSvgTemplateNode } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import lucideIcon from '../src/icon/icon.proto';
import { renderLucideIcon } from '../src/icon/render-icon';
import { lucideChevronDownIcon } from '../src/icons/chevron-down';

for (const proto of [lucideIcon, lucideChevronDownIcon]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('prototypes/lucide: reactivity and registry guard', () => {
  it('re-renders lucide-icon SVG reactively when props change on Web Component', async () => {
    const el = document.createElement(lucideIcon.name);
    setElementProps(el, { name: 'circle', size: 16, strokeWidth: 1.5, stroke: '#111' });
    document.body.append(el);
    await flush();

    let svg = el.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('16');
    expect(svg?.getAttribute('stroke')).toBe('#111');
    expect(svg?.querySelector('circle')).not.toBeNull();

    setElementProps(el, { name: 'chevron-down', size: 28, strokeWidth: 2.5, stroke: '#f00' });
    await flush();

    svg = el.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('28');
    expect(svg?.getAttribute('stroke-width')).toBe('2.5');
    expect(svg?.getAttribute('stroke')).toBe('#f00');
    expect(svg?.querySelector('path')).not.toBeNull();
  });

  it('re-renders fixed Lucide icons reactively when visual props change', async () => {
    const el = document.createElement(lucideChevronDownIcon.name);
    setElementProps(el, { size: 18, stroke: '#222' });
    document.body.append(el);
    await flush();

    const initialSvg = el.querySelector('svg');
    expect(initialSvg?.getAttribute('width')).toBe('18');
    expect(initialSvg?.parentElement).toBe(el);
    expect(el.getAttribute('data-pui-root-layout')).toBe('inline-block');
    expect(el.querySelectorAll('svg')).toHaveLength(1);
    expect(el.querySelector('[part~="surface"]')).toBeNull();
    setElementProps(el, { size: 32, stroke: '#00f', fill: '#ff0' });
    await flush();

    const svg = el.querySelector('svg');
    expect(svg?.parentElement).toBe(el);
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe('m6 9 6 6 6-6');
    expect(el.querySelectorAll('svg')).toHaveLength(1);
    expect(svg?.getAttribute('width')).toBe('32');
    expect(svg?.getAttribute('stroke')).toBe('#00f');
    expect(svg?.getAttribute('fill')).toBe('#ff0');
  });

  it('falls back to circle in renderLucideIcon for unknown or Object.prototype names', () => {
    const { svg } = createRendererPrimitives();
    const expectedCircle = renderLucideIcon({ svg } as any, { name: 'circle' });

    for (const badName of ['does-not-exist', 'toString', 'constructor', '__proto__']) {
      const node = renderLucideIcon({ svg } as any, { name: badName as any });
      expect(isSvgTemplateNode(node)).toBe(true);
      expect(node).toEqual(expectedCircle);
    }
  });
});
