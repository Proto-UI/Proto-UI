import { readFileSync } from 'node:fs';
import { docsSchema } from '@astrojs/starlight/schema';
import { z } from 'astro/zod';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { LucideArrowRightIcon } from '../../generated/compiled/wc/lucide-arrow-right-icon';
import { renderDemo } from '../PrototypePreviewer/demo-renderer';
import { prepareHomeActionGlyph, homeActionIcon, HOME_ACTION_ICONS } from './home-action-icons';
import { createHomepageContent } from './homepage-runtime-client';

describe('bounded hero decorative icon mapping', () => {
  it('consumes both actual homepage frontmatters through the installed Starlight schema', () => {
    // These homepage fixtures have no hero image; image admission is outside this test.
    const schema = docsSchema()({
      image: () =>
        z.object({
          src: z.string(),
          width: z.number(),
          height: z.number(),
          format: z.union([
            z.literal('png'),
            z.literal('jpg'),
            z.literal('jpeg'),
            z.literal('tiff'),
            z.literal('webp'),
            z.literal('gif'),
            z.literal('svg'),
            z.literal('avif'),
          ]),
        }),
    });
    for (const locale of ['en', 'zh-cn']) {
      const source = readFileSync(`apps/www/src/content/docs/${locale}/index.mdx`, 'utf8');
      const frontmatter = YAML.parse(source.match(/^---\n([\s\S]*?)\n---/)![1]!);
      const parsed = schema.parse(frontmatter);
      const action = parsed.hero!.actions.find(({ link }) => link === '#home-demo-previewer')!;
      // The Demo CTA targets an in-page anchor and paints as the family's
      // gray secondary button, so it carries no configured decorative glyph.
      expect(action.icon).toBeUndefined();
      expect(action.text).toBe(locale === 'zh-cn' ? '试试 Demo' : 'Try the components');
    }
  });
  it('maps a configured named icon through the installed Starlight schema normalization', () => {
    // Starlight normalizes a named frontmatter icon to an object before the
    // page renders it, so the bounded mapper has to accept that shape.
    const schema = docsSchema()({
      image: () =>
        z.object({
          src: z.string(),
          width: z.number(),
          height: z.number(),
          format: z.union([
            z.literal('png'),
            z.literal('jpg'),
            z.literal('jpeg'),
            z.literal('tiff'),
            z.literal('webp'),
            z.literal('gif'),
            z.literal('svg'),
            z.literal('avif'),
          ]),
        }),
    });
    const parsed = schema.parse({
      title: 'T',
      description: 'D',
      template: 'splash',
      hero: {
        tagline: 'T',
        actions: [{ text: 'Try the components', link: '#home-demo-previewer', icon: 'external' }],
      },
    });
    const action = parsed.hero!.actions[0]!;
    expect(action.icon).toEqual({ type: 'icon', name: 'external' });
    expect(homeActionIcon(action.icon)).toBe('external');
  });
  it('accepts the configured external icon without interpreting arbitrary inputs', () => {
    expect(homeActionIcon('external')).toBe('external');
    for (const value of [
      undefined,
      null,
      '',
      'github',
      'unknown',
      '<svg/>',
      {},
      1,
      { type: 'raw', html: '<svg/>' },
      { type: 'raw', name: 'external' },
      { type: 'icon', name: 'github' },
      { name: 'external' },
    ])
      expect(homeActionIcon(value)).toBeUndefined();
  });
  it('uses one compiled Lucide arrow with matching SSR and runtime paint', async () => {
    expect(homeActionIcon('arrow-right')).toBe('arrow-right');
    expect(homeActionIcon({ type: 'icon', name: 'arrow-right' })).toBe('arrow-right');
    const host = document.createElement('div');
    const source = document.createElement('a');
    source.href = '/docs/';
    source.textContent = 'Docs';
    source.dataset.homeActionIcon = 'arrow-right';
    document.body.append(host);
    const demo = createHomepageContent(
      {
        root: host,
        fallback: host,
        mount: host,
        ownerId: 'hero-icon',
        links: [source],
        theme: false,
        runtime: false,
      },
      'wc',
      () => true
    );
    const view = await renderDemo({ host, runtime: 'wc', demo });
    try {
      const link = host.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('/docs/');
      expect(link.textContent).toBe('Docs');
      expect(link.querySelectorAll('svg')).toHaveLength(1);
      const svg = link.querySelector('svg')!;
      expect(svg.parentElement).toBeInstanceOf(LucideArrowRightIcon);
      expect(svg.getAttribute('width')).toBe('18');
      expect(svg.style.marginInlineStart).toBe('0.5rem');
      const paths = [...svg.querySelectorAll('path')];
      expect(paths).toHaveLength(2);
      expect(paths.map((path) => path.getAttribute('d'))).toEqual(['M5 12h14', 'm12 5 7 7-7 7']);
      expect(svg.getAttribute('fill')).toBe(HOME_ACTION_ICONS['arrow-right'].fill);
      expect(svg.getAttribute('stroke')).toBe(HOME_ACTION_ICONS['arrow-right'].stroke);
      const ssr = readFileSync('apps/www/src/components/Homepage/HomeActions.astro', 'utf8');
      expect(ssr).toContain('.paths.map((d) => (');
      expect(ssr).toContain('d={d}');
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
      link.dispatchEvent(new Event('pointerenter'));
      await Promise.resolve();
      expect(link.querySelector('svg')).toBe(svg);
    } finally {
      await view.destroy();
      host.remove();
    }
  });

  it('keeps relative arrowhead moves at their own origin and rejects concatenated-path geometry', () => {
    // Minimal line-path interpreter for this exact Lucide M/m/h artwork.
    // Unknown commands fail closed; repeated pairs after m are relative lines.
    const vertices = (d: string) => {
      const tokens = d.match(/[a-zA-Z]|-?\d+(?:\.\d+)?/g)!;
      const points: number[][] = [];
      let x = 0,
        y = 0,
        command = '';
      while (tokens.length) {
        if (/^[a-zA-Z]$/.test(tokens[0]!)) command = tokens.shift()!;
        if (command === 'M' || command === 'm' || command === 'l') {
          const dx = Number(tokens.shift()),
            dy = Number(tokens.shift());
          x = command === 'M' ? dx : x + dx;
          y = command === 'M' ? dy : y + dy;
          if (command === 'm') command = 'l';
        } else if (command === 'h') x += Number(tokens.shift());
        else throw new Error(`Unexpected command ${command}`);
        points.push([x, y]);
      }
      return points;
    };
    expect(HOME_ACTION_ICONS['arrow-right'].paths.map(vertices)).toEqual([
      [
        [5, 12],
        [19, 12],
      ],
      [
        [12, 5],
        [19, 12],
        [12, 19],
      ],
    ]);
    const joined = vertices(HOME_ACTION_ICONS['arrow-right'].paths.join(' '));
    expect(joined[2]).toEqual([31, 17]);
    expect(joined.some(([x, y]) => x! > 24 || y! > 24)).toBe(true);
  });
  it('creates passive artwork with no name or focus owner', () => {
    const slot = document.createElement('span');
    prepareHomeActionGlyph(slot, 'external');
    const svg = slot.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
    expect(svg.style.marginInlineStart).toBe('0.5rem');
    expect(svg.querySelector('path')?.getAttribute('d')).toBeTruthy();
    expect(slot.textContent).toBe('');
    expect(slot.querySelector('a,button,[tabindex],[role]')).toBeNull();
  });
});
