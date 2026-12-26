import { describe, expect, it } from 'vitest';
import { renderDemo } from '../PrototypePreviewer/demo-renderer';
import type { DemoNode } from '../PrototypePreviewer/demo-types';
import { LucideArrowRightIcon } from '../../generated/compiled/wc/lucide-arrow-right-icon';
import { LucideLayoutGridIcon } from '../../generated/compiled/wc/lucide-layout-grid-icon';
import { LucidePlusIcon } from '../../generated/compiled/wc/lucide-plus-icon';
import {
  appendHomepageGalleryActivityBars,
  appendHomepageGallerySampleBars,
  HOMEPAGE_GALLERY_ICONS,
  homepageGalleryIcon,
  prepareHomepageGalleryGlyph,
  type HomepageGalleryIcon,
} from './homepage-gallery-icons';

describe('homepage gallery decorative artwork', () => {
  it('allocates one unique ref slot per card icon', () => {
    const names = Object.keys(HOMEPAGE_GALLERY_ICONS) as HomepageGalleryIcon[];
    expect(names).toHaveLength(28);
    const slots = names.map((name) => homepageGalleryIcon(name));
    const refs: string[] = [];
    const visit = (node: DemoNode) => {
      if (node.kind === 'text') return;
      if (node.ref) refs.push(node.ref);
      for (const child of node.children ?? []) if (typeof child !== 'string') visit(child);
    };
    for (const slot of slots) visit(slot);
    expect(new Set(refs).size).toBe(names.length);
    expect(refs).toEqual(names.map((name) => `gallery-icon-${name}`));
  });

  it('renders each decorative glyph once with its selected size and real Lucide geometry', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const names = Object.keys(HOMEPAGE_GALLERY_ICONS) as HomepageGalleryIcon[];
    const view = await renderDemo({
      runtime: 'wc',
      host,
      demo: {
        type: 'demo',
        root: { kind: 'box', children: names.map((name) => homepageGalleryIcon(name, name, 14)) },
        setup({ refs }) {
          for (const name of names) prepareHomepageGalleryGlyph(refs[name]!, name, 14);
        },
      },
    });
    try {
      for (const name of names) {
        const slot = host.querySelector(`[data-gallery-icon="${name}"]`)!;
        expect(slot.querySelectorAll('svg')).toHaveLength(1);
        const svg = slot.querySelector('svg')!;
        expect(svg.getAttribute('width')).toBe('14');
        expect(svg.getAttribute('height')).toBe('14');
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        expect(svg.getAttribute('focusable')).toBe('false');
        expect(svg.getAttribute('stroke')).toBe('currentColor');
        const shapes = svg.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse');
        expect(shapes.length).toBeGreaterThan(0);
        for (const path of svg.querySelectorAll('path'))
          expect(path.getAttribute('d')?.length).toBeGreaterThan(0);
      }
      for (const [name, ctor] of [
        ['release-plus', LucidePlusIcon],
        ['nav-grid', LucideLayoutGridIcon],
        ['arrow-right', LucideArrowRightIcon],
      ] as const) {
        const slot = host.querySelector(`[data-gallery-icon="${name}"]`)!;
        expect(slot.firstElementChild).toBeInstanceOf(ctor);
        expect(slot.querySelector('[data-pui-root]')).toBeNull();
      }
    } finally {
      await view.destroy();
      host.remove();
    }
  });

  it('renders six sample bars whose heights can be observed without fabricating metrics', () => {
    const host = document.createElement('div');
    document.body.append(host);
    try {
      appendHomepageGallerySampleBars(host);
      const svg = host.querySelector('svg')!;
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      const bars = [...host.querySelectorAll('rect[data-gallery-bar]')];
      expect(bars).toHaveLength(6);
      expect(bars.map((bar) => bar.getAttribute('height'))).toEqual([
        '63',
        '107',
        '75',
        '100',
        '70',
        '88',
      ]);
      expect(svg.getAttribute('viewBox')).toBe('0 0 320 176');
      for (const bar of bars) {
        expect(bar.getAttribute('fill')).toBe('currentColor');
        const x = Number(bar.getAttribute('x')),
          width = Number(bar.getAttribute('width'));
        const y = Number(bar.getAttribute('y')),
          height = Number(bar.getAttribute('height'));
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + width).toBeLessThanOrEqual(320);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y + height).toBeLessThanOrEqual(176);
      }
    } finally {
      host.remove();
    }
  });

  it('renders Brutalist activity chart with outlined accent bars, offset shadows, and bold baseline while keeping other families monochrome', () => {
    const brutalistHost = document.createElement('div');
    const shadcnHost = document.createElement('div');
    document.body.append(brutalistHost, shadcnHost);
    try {
      appendHomepageGalleryActivityBars(brutalistHost, 'brutalist');
      appendHomepageGalleryActivityBars(shadcnHost, 'shadcn');

      const brutalistSvg = brutalistHost.querySelector('svg')!;
      expect(brutalistSvg.getAttribute('data-gallery-activity-style')).toBe('brutalist');
      const groups = [...brutalistSvg.querySelectorAll('g.home-gallery__brutalist-bar')];
      expect(groups).toHaveLength(8);
      for (const group of groups) {
        const rects = [...group.querySelectorAll('rect')];
        expect(rects).toHaveLength(2);
        expect(rects[0]!.getAttribute('fill')).toBe('#000000');
        expect(rects[1]!.getAttribute('stroke')).toBe('#000000');
        expect(rects[1]!.getAttribute('stroke-width')).toBe('2');
      }
      const baseline = brutalistSvg.querySelector('line[stroke="#000000"][stroke-width="2"]');
      expect(baseline).not.toBeNull();

      const shadcnSvg = shadcnHost.querySelector('svg')!;
      expect(shadcnSvg.getAttribute('data-gallery-activity-style')).toBeNull();
      expect(shadcnSvg.querySelectorAll('rect')).toHaveLength(8);
    } finally {
      brutalistHost.remove();
      shadcnHost.remove();
    }
  });
});
