import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createRendererPrimitives, isSvgTemplateNode, type TemplateChildren } from '@proto.ui/core';
import type { RuntimeHost } from '@proto.ui/runtime';
import { executeWithHost } from '@proto.ui/runtime';
import * as publicIcons from '../src';
import zoomOut, { renderLucideZoomOutIcon } from '../src/icons/zoom-out';
import lucideIcon from '../src/icon/icon.proto';
import { asLucideIcon } from '../src/icon/icon.proto';
import { renderLucideIcon } from '../src/icon/render-icon';
import {
  asLucideChevronDownIcon,
  lucideChevronDownIcon,
  renderLucideChevronDownIcon,
} from '../src/icons/chevron-down';
import {
  LUCIDE_ICON_MANIFEST,
  LUCIDE_ICON_MANIFEST_MAP,
  LUCIDE_UPSTREAM_LICENSE,
  LUCIDE_UPSTREAM_PACKAGE,
  LUCIDE_UPSTREAM_VERSION,
} from '../src/generated/manifest';
import { getLucideIconSnippet } from '../src/generated/snippets';
import { loadLucideIcon } from '../src/generated/loader';

describe('prototypes/lucide: icon', () => {
  it('keeps name-based and fixed glyphs under one Lucide Icon protocol', () => {
    // T-LUCIDE-ICON-0001-CASE-SHARED-PROTOCOL
    expect(lucideIcon.name).toBe('lucide-icon');
    expect(asLucideIcon.kind).toBe('asHook');
    expect(asLucideIcon.definition.name).toBe('as-lucide-icon');
    expect(LUCIDE_ICON_MANIFEST.length).toBeGreaterThan(1000);
  });

  it('records the exact upstream generation baseline', () => {
    // T-LUCIDE-ICON-0001-CASE-PROVENANCE
    expect(LUCIDE_UPSTREAM_PACKAGE).toBe('lucide-static');
    expect(LUCIDE_UPSTREAM_VERSION).toBe('1.8.0');
    expect(LUCIDE_UPSTREAM_LICENSE).toBe('ISC');
  });

  it('renderLucideIcon() returns svg root node from renderer.svg', () => {
    const { svg } = createRendererPrimitives();
    const node = renderLucideIcon({ svg } as any, {
      name: 'chevron-down',
      size: 20,
      strokeWidth: 1.5,
    });

    expect(isSvgTemplateNode(node)).toBe(true);
    if (!isSvgTemplateNode(node)) return;
    expect(node.tag).toBe('svg');
    if (node.tag !== 'svg') return;
    expect(node.props.width).toBe(20);
    expect(node.props.height).toBe(20);
    expect(node.props.strokeWidth).toBe(1.5);
    expect(node.children).toMatchObject({
      kind: 'svg-node',
      tag: 'path',
      props: { d: 'm6 9 6 6 6-6' },
    });
  });

  it('lucide-icon prototype renders the requested icon with validated props', () => {
    let rawProps: Record<string, unknown> = {
      name: 'x',
      size: 18,
      strokeWidth: 1.25,
      stroke: 'red',
    };
    let committed: TemplateChildren = null;

    const host: RuntimeHost<any> = {
      prototypeName: 'x-lucide-icon',
      getRawProps() {
        return rawProps as any;
      },
      commit(children, signal) {
        committed = children;
        signal?.done();
      },
      schedule(task) {
        task();
      },
    };

    const { controller } = executeWithHost(lucideIcon as any, host as any);
    expect(isSvgTemplateNode(committed)).toBe(true);
    const root = committed as any;
    expect(root.tag).toBe('svg');
    expect(root.props.width).toBe(18);
    expect(root.props.strokeWidth).toBe(1.25);
    expect(root.props.stroke).toBe('red');

    const firstChildren = Array.isArray(root.children) ? root.children : [root.children];
    expect(firstChildren).toHaveLength(2);
    expect(firstChildren[0]?.tag).toBe('path');
    expect(firstChildren[1]?.tag).toBe('path');

    rawProps = { name: 'check' };
    controller.applyRawProps(rawProps as any);
    controller.update();

    const nextRoot = committed as any;
    expect(nextRoot.tag).toBe('svg');
    expect(nextRoot.props.width).toBe(24);
    expect(nextRoot.props.strokeWidth).toBe(2);
    expect(nextRoot.props.stroke).toBe('currentColor');
    expect(nextRoot.children?.tag).toBe('path');
  });

  it('single icon module exposes render helper and fixed prototype exports', () => {
    const { svg } = createRendererPrimitives();
    const node = renderLucideChevronDownIcon({ svg } as any, { size: 14, strokeWidth: 1.25 });
    expect(isSvgTemplateNode(node)).toBe(true);
    if (!isSvgTemplateNode(node)) return;
    expect(node.tag).toBe('svg');
    if (node.tag !== 'svg') return;
    expect(node.props.width).toBe(14);
    expect(typeof asLucideChevronDownIcon).toBe('function');
    expect(typeof lucideChevronDownIcon).toBe('object');
  });

  it('matches fixed and dynamic drawing operations to every upstream icon', () => {
    const require = createRequire(import.meta.url);
    const source = require('lucide-static/icon-nodes.json') as Record<
      string,
      [string, Record<string, string | number>][]
    >;
    const renderer = createRendererPrimitives();
    const exports: Record<string, unknown> = publicIcons;
    function geometry(root: ReturnType<typeof renderLucideIcon>) {
      const children = Array.isArray(root.children) ? root.children : [root.children];
      return children.map((child) => {
        if (!isSvgTemplateNode(child)) throw new TypeError('Expected SVG geometry');
        const attrs = Object.fromEntries(
          Object.entries(child.props).map(([key, value]) => [
            key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()),
            String(value),
          ])
        );
        return [child.tag, attrs];
      });
    }
    for (const entry of LUCIDE_ICON_MANIFEST) {
      const fixed = exports[entry.renderExport] as typeof renderLucideZoomOutIcon;
      const expected = source[entry.name]!.map(([tag, attributes]) => [
        tag,
        Object.fromEntries(
          Object.entries(attributes).map(([key, value]) => [key, String(value).trim()])
        ),
      ]);
      expect(geometry(fixed(renderer)), entry.name).toEqual(expected);
      expect(geometry(renderLucideIcon(renderer, { name: entry.name })), entry.name).toEqual(
        expected
      );
    }
  }, 30_000);

  it('binds every advertised fixed prototype to a distinct public export', () => {
    const exports: Record<string, unknown> = publicIcons;
    const fixed = new Set<unknown>();
    expect(publicIcons.lucideIcon).toBe(lucideIcon);
    expect(publicIcons.lucideZoomOutIcon).toBe(zoomOut);
    expect(LUCIDE_ICON_MANIFEST.map((entry) => entry.name)).toEqual(publicIcons.LUCIDE_ICON_NAMES);
    for (const entry of LUCIDE_ICON_MANIFEST) {
      const prototype = exports[entry.prototypeExport];
      expect(prototype).toMatchObject({
        name: `lucide-${entry.name}-icon`,
        setup: expect.any(Function),
        rootSurface: publicIcons.lucideIcon.rootSurface,
      });
      expect(exports[entry.renderExport]).toBeTypeOf('function');
      expect(exports[entry.asHookExport]).toBeTypeOf('function');
      const hook = exports[entry.asHookExport] as typeof asLucideIcon;
      expect(hook.definition).not.toHaveProperty('rootSurface');
      fixed.add(prototype);
    }
    expect(fixed.size).toBe(LUCIDE_ICON_MANIFEST.length);
    expect(fixed.has(publicIcons.lucideIcon)).toBe(false);
  });

  it('preserves the complete ordered zoom-out geometry through fixed and name-based exports', () => {
    const renderer = createRendererPrimitives();
    const visual = { size: -1, strokeWidth: Number.POSITIVE_INFINITY, stroke: 'red', fill: 'blue' };
    for (const root of [
      renderLucideZoomOutIcon(renderer, visual),
      publicIcons.renderLucideIcon(renderer, { ...visual, name: 'zoom-out' }),
    ]) {
      expect(root).toMatchObject({
        tag: 'svg',
        props: {
          viewBox: '0 0 24 24',
          width: 24,
          height: 24,
          strokeWidth: 2,
          stroke: 'red',
          fill: 'blue',
        },
        children: [
          { tag: 'circle', props: { cx: 11, cy: 11, r: 8 } },
          { tag: 'line', props: { x1: 21, x2: 16.65, y1: 21, y2: 16.65 } },
          { tag: 'line', props: { x1: 8, x2: 14, y1: 11, y2: 11 } },
        ],
      });
    }
  });

  it('provides manifest/snippet metadata for docs code copy', () => {
    const entry = LUCIDE_ICON_MANIFEST_MAP['chevron-down'];
    expect(entry.importPath).toBe('@proto.ui/prototypes-lucide/icons/chevron-down');
    expect(LUCIDE_ICON_MANIFEST.length).toBeGreaterThan(1000);
    const snippet = getLucideIconSnippet('chevron-down', 'asHook');
    expect(snippet.includes('asLucideChevronDownIcon')).toBe(true);
  });

  it('supports dynamic per-icon module loading', async () => {
    const mod = await loadLucideIcon('check');
    expect(typeof mod.renderLucideCheckIcon).toBe('function');
    expect(typeof mod.asLucideCheckIcon).toBe('function');
  });
});
