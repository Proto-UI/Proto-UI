import { initLibraryLiquidCardCandidate } from './library-liquid-card-client';
import { describe, it, expect } from 'vitest';
import { setElementProps } from '@proto.ui/adapter-web-component';
import { LiquidGlassSurfaceRoot } from 'virtual:proto-ui/wc/liquid-glass-surface-root';
import { initLibraryCards } from './library-card-client';
import { snapshotLibraryPart } from './library-card-snapshot';
import { renderSnapshotTokenCss } from './snapshot-prototype-style';
import { BaseSurfaceRoot } from '../generated/compiled/wc/base-surface-root';
import { BaseTextRoot } from '../generated/compiled/wc/base-text-root';
import { BrutalistCardContent } from '../generated/compiled/wc/brutalist-card-content';
import { BrutalistCardFooter } from '../generated/compiled/wc/brutalist-card-footer';
import { BrutalistCardHeader } from '../generated/compiled/wc/brutalist-card-header';
import { BrutalistCardRoot } from '../generated/compiled/wc/brutalist-card-root';
import { BrutalistSurfaceRoot } from '../generated/compiled/wc/brutalist-surface-root';
import { BrutalistTextRoot } from '../generated/compiled/wc/brutalist-text-root';
import { DuostrapSurfaceRoot } from '../generated/compiled/wc/duostrap-surface-root';
import { DuostrapTextRoot } from '../generated/compiled/wc/duostrap-text-root';
import { LiquidGlassTextRoot } from '../generated/compiled/wc/liquid-glass-text-root';
import { ShadcnCardContent } from '../generated/compiled/wc/shadcn-card-content';
import { ShadcnCardFooter } from '../generated/compiled/wc/shadcn-card-footer';
import { ShadcnCardHeader } from '../generated/compiled/wc/shadcn-card-header';
import { ShadcnCardRoot } from '../generated/compiled/wc/shadcn-card-root';
import { ShadcnSurfaceRoot } from '../generated/compiled/wc/shadcn-surface-root';
import { ShadcnTextRoot } from '../generated/compiled/wc/shadcn-text-root';
import {
  libraryCardPrototypes,
  libraryActionAppearanceForFamily,
  librarySurfaceProps,
  libraryBodyPropsForFamily,
  libraryCaptionPropsForFamily,
  type LibraryPart,
} from './library-card-prototypes';
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const paintedClasses = (element: Element): string[] =>
  element.className.split(/\s+/).filter((token) => Boolean(token) && token !== 'pui-host-root');

it('hands the serialized Library style contribution to the live Surface before native state changes', async () => {
  const owner = document.createElement('article');
  const link = document.createElement('a');
  link.href = '/liquid-glass/';
  link.dataset.libraryAction = '';
  const props = { variant: 'outline', radius: 'full', border: 'none', elevation: 'none' };
  const tokens = await snapshotLibraryPart('liquid-glass-surface', props);
  expect(tokens).toContain('bg-background');
  const surface = document.createElement('wc-library-liquid-glass-surface');
  surface.dataset.libraryPart = 'liquid-glass-surface';
  surface.dataset.libraryProps = JSON.stringify(props);
  surface.dataset.libraryStyleSeed = JSON.stringify(tokens);
  surface.setAttribute('data-pui-style', tokens.join(' '));
  const child = document.createElement('span');
  child.textContent = 'Explore Liquid Glass';
  surface.append(child);
  link.append(surface);
  owner.append(link);
  document.body.append(owner);
  const release = initLibraryCards(owner);
  await flush();
  const rendered =
    link.querySelector<InstanceType<typeof LiquidGlassSurfaceRoot>>('[data-library-part]')!;
  expect(rendered).toBeInstanceOf(LiquidGlassSurfaceRoot);
  expect(paintedClasses(rendered).sort()).toEqual([...tokens].sort());
  expect(rendered.hasAttribute('data-pui-style')).toBe(false);
  link.dispatchEvent(new Event('pointerenter'));
  await flush();
  const hovered = paintedClasses(rendered);
  expect(hovered).toContain('bg-muted');
  expect(hovered).not.toContain('bg-background');
  expect(rendered.hasAttribute('data-library-style-seed')).toBe(false);
  expect(rendered.firstElementChild).toBe(child);
  expect(link.getAttribute('href')).toBe('/liquid-glass/');
  rendered.radius = 'none';
  link.dispatchEvent(new Event('pointerleave'));
  await flush();
  expect(paintedClasses(rendered)).toContain('rounded-none');
  expect(paintedClasses(rendered)).not.toContain('rounded-full');
  expect(paintedClasses(rendered)).toContain('bg-background');
  expect(rendered.firstElementChild).toBe(child);
  release();
  owner.remove();
  await flush();
});

it('retains the serialized public Rhea action through native facts, cleanup and re-init', async () => {
  const recipe = libraryActionAppearanceForFamily('shadcn');
  const owner = document.createElement('article');
  const link = document.createElement('a');
  link.href = '/shadcn/';
  link.dataset.libraryAction = '';
  let surface = document.createElement('wc-library-shadcn-surface');
  surface.dataset.libraryPart = 'shadcn-surface';
  surface.dataset.libraryProps = JSON.stringify(recipe.surface);
  surface.textContent = 'Explore';
  link.append(surface);
  owner.append(link);
  document.body.append(owner);
  const expectFacts = async (facts: Record<string, boolean>) => {
    await flush();
    const tokens = surface.className.split(/\s+/).filter(Boolean);
    const css = renderSnapshotTokenCss(tokens);
    expect(css).toContain('border-radius: var(--pui-radius-2xl);');
    expect(css).toContain('color: var(--pui-primary-foreground);');
    expect(css).toContain('border-color: transparent;');
    expect(css).not.toContain('0 1px 2px');
    expect(css.includes('color-mix(in oklab, var(--pui-primary) 80%, transparent)')).toBe(
      !!facts.hovered
    );
    expect(css.includes('--pui-translate-y: 1px;')).toBe(!!facts.pressed);
    expect(owner.querySelector('a')).toBe(link);
    expect(link.getAttribute('href')).toBe('/shadcn/');
    expect(surface.tabIndex).toBe(-1);
    expect(surface.hasAttribute('role')).toBe(false);
    expect(surface.dataset.libraryProps).toBe(JSON.stringify(recipe.surface));
  };
  let release = initLibraryCards(owner);
  // Read the connected upgraded host: HappyDOM may replace its pre-definition wrapper.
  surface = link.querySelector<HTMLElement>('[data-library-part]')!;
  for (let cycle = 0; cycle < 2; cycle++) {
    await expectFacts({});
    link.dispatchEvent(new Event('pointerenter'));
    await expectFacts({ hovered: true });
    const down = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    link.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    await expectFacts({ hovered: true, pressed: true });
    link.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    link.dispatchEvent(new Event('pointerleave'));
    await expectFacts({});
    link.dispatchEvent(new Event('pointerenter'));
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await expectFacts({ hovered: true, pressed: true });
    // Interrupt active state, not only an already-neutral action.
    release();
    await expectFacts({});
    link.dispatchEvent(new Event('pointerenter'));
    await expectFacts({});
    if (cycle === 0) release = initLibraryCards(owner);
  }
  owner.remove();
  await flush();
});
describe('real library card enhancement', () => {
  it.each(['shadcn', 'brutalist'] as const)(
    'publishes live %s card density to every section without reseeding on reconnect',
    async (family) => {
      const owner = document.createElement('article');
      const release = initLibraryCards(owner);
      const card = document.createElement(`wc-library-${family}-card`) as
        | ShadcnCardRoot
        | BrutalistCardRoot;
      card.dataset.libraryProps = JSON.stringify(
        family === 'shadcn' ? { styleProfile: 'luma', size: 'default' } : { size: 'default' }
      );
      const parts = ['header', 'content', 'footer'].map((part) => {
        const section = document.createElement(`wc-library-${family}-${part}`);
        card.append(section);
        return section;
      });
      const anchor = document.createElement('a');
      anchor.href = '/docs/';
      anchor.textContent = 'Documentation';
      parts[1]!.append(anchor);
      owner.append(card);
      const assertSections = async (padding: string) => {
        await flush();
        for (const section of parts) {
          expect(paintedClasses(section).filter((token) => token.startsWith('px-'))).toEqual([
            padding,
          ]);
          expect(section.parentElement).toBe(card);
        }
        expect(card.querySelector('[data-pui-root]')).toBeNull();
        expect(card.querySelector('a')).toBe(anchor);
        expect(anchor.getAttribute('href')).toBe('/docs/');
      };
      const html = document.documentElement;
      const previousTheme = html.getAttribute('data-theme');
      try {
        document.body.append(owner);
        await assertSections('px-6');
        card.size = 'sm';
        await assertSections('px-4');
        owner.remove();
        await flush();
        document.body.append(owner);
        await assertSections('px-4');
        card.size = 'default';
        if (family === 'shadcn') {
          expect(card).toBeInstanceOf(ShadcnCardRoot);
          (card as ShadcnCardRoot).styleProfile = 'rhea';
          await assertSections('px-5');
          html.dataset.theme = 'dark';
          await expect.poll(() => paintedClasses(card)).toContain('ring-foreground/10');
          html.dataset.theme = 'light';
          await expect.poll(() => paintedClasses(card)).toContain('ring-foreground/5');
          expect(paintedClasses(card)).not.toContain('ring-foreground/10');
          (card as ShadcnCardRoot).styleProfile = 'luma';
        } else expect(card).toBeInstanceOf(BrutalistCardRoot);
        await assertSections('px-6');
      } finally {
        release();
        owner.remove();
        if (previousTheme === null) html.removeAttribute('data-theme');
        else html.setAttribute('data-theme', previousTheme);
        await flush();
      }
    }
  );
  it.each(Object.keys(libraryCardPrototypes) as LibraryPart[])(
    'keeps server/client tokens and exact native children for %s',
    async (part) => {
      const props = part.endsWith('surface') ? librarySurfaceProps : {};
      const tokens = await snapshotLibraryPart(part, props);
      const owner = document.createElement('article');
      const element = document.createElement(`wc-library-${part}`);
      element.dataset.libraryPart = part;
      element.dataset.libraryProps = JSON.stringify(props);
      element.dataset.libraryStyleSeed = JSON.stringify(tokens);
      if (tokens.length) element.setAttribute('data-pui-style', tokens.join(' '));
      const anchor = document.createElement('a');
      anchor.href = '/zh-cn/ui-libraries/liquid-glass/button/';
      anchor.textContent = 'Library';
      element.append(anchor);
      owner.append(element);
      document.body.append(owner);
      initLibraryCards(owner);
      await flush();
      expect(paintedClasses(element).sort()).toEqual([...tokens].sort());
      expect(element.hasAttribute('data-pui-style')).toBe(false);
      expect(element.hasAttribute('data-pui-root')).toBe(false);
      expect(element.hasAttribute('data-library-style-seed')).toBe(false);
      expect(owner.querySelector('a')).toBe(anchor);
      expect(element.tabIndex).toBe(-1);
      expect(element.hasAttribute('role')).toBe(false);
      owner.remove();
      await flush();
    }
  );
  it('upgrades every ordinary card part to its compiled constructor', async () => {
    const release = initLibraryCards(document.createElement('div'));
    const parts = Object.keys(libraryCardPrototypes) as LibraryPart[];
    expect(parts).toHaveLength(18);
    const compiledParts: Record<LibraryPart, CustomElementConstructor> = {
      'base-surface': BaseSurfaceRoot,
      'base-text': BaseTextRoot,
      'shadcn-card': ShadcnCardRoot,
      'shadcn-header': ShadcnCardHeader,
      'shadcn-content': ShadcnCardContent,
      'shadcn-footer': ShadcnCardFooter,
      'shadcn-surface': ShadcnSurfaceRoot,
      'shadcn-text': ShadcnTextRoot,
      'brutalist-surface': BrutalistSurfaceRoot,
      'brutalist-text': BrutalistTextRoot,
      'brutalist-card': BrutalistCardRoot,
      'brutalist-header': BrutalistCardHeader,
      'brutalist-content': BrutalistCardContent,
      'brutalist-footer': BrutalistCardFooter,
      'duostrap-surface': DuostrapSurfaceRoot,
      'duostrap-text': DuostrapTextRoot,
      'liquid-glass-surface': LiquidGlassSurfaceRoot,
      'liquid-glass-text': LiquidGlassTextRoot,
    };
    for (const part of parts) {
      const tag = `wc-library-${part}`;
      await customElements.whenDefined(tag);
      const ctor = customElements.get(tag)!;
      const element = document.createElement(tag) as HTMLElement & {
        getExposes?: unknown;
        setProps?: unknown;
      };
      element.dataset.libraryProps = '{}';
      document.body.append(element);
      await flush();
      const info = `${part} ctor=${ctor.name} instanceCtor=${element.constructor.name}`;
      const compiled = compiledParts[part];
      expect(element, info).toBeInstanceOf(compiled);
      expect(element.getExposes, info).toBeUndefined();
      // A compiled part declares setProps only when its source has props;
      // brutalist-card-content is a pure context-driven slot with none.
      if (typeof Reflect.get(compiled.prototype, 'setProps') === 'function') {
        expect(typeof element.setProps, info).toBe('function');
      }
      element.remove();
    }
    release();
  });
});

it('observes native focus and pointer state without owning navigation, and releases observers', async () => {
  const owner = document.createElement('article');
  const link = document.createElement('a');
  link.href = '/target';
  link.dataset.libraryAction = '';
  const surface = document.createElement('wc-library-shadcn-surface');
  surface.dataset.libraryPart = 'shadcn-surface';
  surface.dataset.libraryProps = JSON.stringify({
    variant: 'solid',
    radius: 'default',
    border: 'all',
    elevation: 'raised',
  });
  surface.textContent = 'Explore';
  link.append(surface);
  owner.append(link);
  document.body.append(owner);
  const release = initLibraryCards(owner);
  await flush();
  link.dispatchEvent(new Event('pointerenter'));
  await flush();
  expect(surface.className).toContain('bg-primary/80');
  let prevented = false;
  link.addEventListener('click', (event) => {
    prevented = event.defaultPrevented;
  });
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  expect(prevented).toBe(false);
  expect(link.getAttribute('href')).toBe('/target');
  release();
  link.dispatchEvent(new Event('pointerenter'));
  await flush();
  expect(surface.className).not.toContain('bg-primary/80');
  owner.remove();
});

it('preserves live compiled action inputs across overlapping scopes and stale releases', async () => {
  const owner = document.createElement('article');
  const link = document.createElement('a');
  link.href = '/brutalist/';
  link.dataset.libraryAction = '';
  const surface = document.createElement('wc-library-brutalist-surface') as BrutalistSurfaceRoot;
  surface.dataset.libraryPart = 'brutalist-surface';
  surface.dataset.libraryProps = JSON.stringify(librarySurfaceProps);
  const child = document.createTextNode('Browse');
  surface.append(child);
  link.append(surface);
  owner.append(link);
  document.body.append(owner);
  const outer = initLibraryCards(document);
  const inner = initLibraryCards(owner);
  const live = link.querySelector<BrutalistSurfaceRoot>('[data-library-part]')!;
  try {
    expect(live).toBeInstanceOf(BrutalistSurfaceRoot);
    live.radius = 'full';
    live.variant = 'transparent';
    outer();
    link.dispatchEvent(new Event('pointerenter'));
    await flush();
    expect(live.hovered).toBe(true);
    expect(live.variant).toBe('transparent');
    expect(paintedClasses(live)).toContain('rounded-full');
    inner();
    expect(live.hovered).toBe(false);
    const again = initLibraryCards(owner);
    try {
      inner();
      link.dispatchEvent(new Event('pointerenter'));
      expect(live.hovered).toBe(true);
      expect(live.firstChild).toBe(child);
    } finally {
      again();
    }
    expect(live.radius).toBe('full');
    expect(live.variant).toBe('transparent');
    expect(live.hovered).toBe(false);
  } finally {
    outer();
    inner();
    owner.remove();
    await flush();
  }
});

it('keeps the candidate native action recipe when the ordinary gallery registers first', async () => {
  const owner = document.createElement('article'),
    link = document.createElement('a');
  link.href = '/liquid-glass/';
  link.dataset.libraryAction = '';
  const surface = document.createElement('wc-library-liquid-optical-surface');
  surface.dataset.libraryPart = 'liquid-glass-surface';
  surface.dataset.libraryProps = JSON.stringify({
    variant: 'outline',
    radius: 'full',
    border: 'none',
    elevation: 'none',
  });
  surface.textContent = 'Explore Liquid Glass';
  link.append(surface);
  owner.append(link);
  document.body.append(owner);
  const releaseGallery = initLibraryCards(owner);
  const release = initLibraryLiquidCardCandidate(owner);
  await flush();
  const rendered = link.querySelector<HTMLElement>('wc-library-liquid-optical-surface')!;
  expect(rendered).not.toBeInstanceOf(LiquidGlassSurfaceRoot);
  expect(typeof Reflect.get(rendered, 'getExposes')).toBe('function');
  expect(rendered.getAttribute('data-pui-style')).toContain('rounded-full');
  link.dispatchEvent(new Event('pointerenter'));
  await flush();
  expect(rendered.getAttribute('data-pui-style')).toContain('bg-muted');
  expect(rendered.getAttribute('data-pui-style')).not.toContain('bg-primary');
  setElementProps(rendered, { ...JSON.parse(rendered.dataset.libraryProps!), radius: 'none' });
  link.dispatchEvent(new Event('pointerleave'));
  await flush();
  expect(rendered.getAttribute('data-pui-style')).toContain('rounded-none');
  expect(rendered.getAttribute('data-pui-style')).not.toContain('rounded-full');
  expect(link.hasAttribute('tabindex')).toBe(false);
  expect(link.localName).toBe('a');
  expect(rendered.tabIndex).toBe(-1);
  expect(rendered.hasAttribute('role')).toBe(false);
  expect(link.getAttribute('href')).toBe('/liquid-glass/');
  release();
  releaseGallery();
  owner.remove();
  await flush();
});

it.each(['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const)(
  'preserves the %s body/caption weight recipe through real WC enhancement',
  async (family) => {
    const owner = document.createElement('article');
    for (const props of [libraryBodyPropsForFamily(family), libraryCaptionPropsForFamily(family)]) {
      const element = document.createElement(`wc-library-${family}-text`);
      element.dataset.libraryPart = `${family}-text`;
      element.dataset.libraryProps = JSON.stringify(props);
      element.textContent = 'Family text';
      const tokens = await snapshotLibraryPart(`${family}-text`, props);
      element.dataset.libraryStyleSeed = JSON.stringify(tokens);
      element.setAttribute('data-pui-style', tokens.join(' '));
      owner.append(element);
    }
    document.body.append(owner);
    const release = initLibraryCards(owner);
    await flush();
    for (const element of owner.children) {
      const tokens = paintedClasses(element);
      expect(tokens.filter((token) => /^font-(normal|medium|semibold|bold)$/.test(token))).toEqual([
        family === 'brutalist' ? 'font-medium' : 'font-normal',
      ]);
    }
    release();
    owner.remove();
    await flush();
  }
);
