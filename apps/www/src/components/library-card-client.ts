import { getElementProps, setElementProps } from '@proto.ui/adapter-web-component';
import { LiquidGlassSurfaceRoot } from 'virtual:proto-ui/wc/liquid-glass-surface-root';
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
import { withNativeContentLease } from './PrototypePreviewer/native-content-lease';
import { bindNativeLinkFacts } from './site-native-link-facts';
import type { LibraryPart } from './library-card-prototypes';
import { withLibraryStyleSeed } from './library-style-seed';

type CompiledLibraryElement = HTMLElement & {
  setProps?: (props: Record<string, unknown>) => void;
};

type CompiledLibraryConstructor = new (...args: any[]) => CompiledLibraryElement;

const compiledLibraryCardParts = {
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
} satisfies Record<LibraryPart, CompiledLibraryConstructor>;

type LibrarySurface = InstanceType<
  (typeof compiledLibraryCardParts)[Extract<LibraryPart, `${string}-surface`>]
>;

function withLibraryInitialProps<TCtor extends CompiledLibraryConstructor>(Base: TCtor): TCtor {
  const seeded = new WeakSet<HTMLElement>();
  const connect: unknown = Reflect.get(Base.prototype, 'connectedCallback');
  return class extends Base {
    connectedCallback() {
      // Seed serialized SSR props before the compiled WC opens its first view
      // so initial paint matches the server snapshot without default-first flicker.
      if (!seeded.has(this)) {
        if (this.dataset.libraryProps) this.setProps?.(JSON.parse(this.dataset.libraryProps));
        seeded.add(this);
      }
      if (typeof connect === 'function') Reflect.apply(connect, this, []);
    }
  };
}

const bound = new WeakMap<HTMLAnchorElement, { count: number; stop: () => void }>();
const releases = new WeakMap<ParentNode, () => void>();

function bindLibraryAction(link: HTMLAnchorElement) {
  const surface = link.querySelector<CompiledLibraryElement>('[data-library-part]')!;
  // Both Liquid tags use the same recipe ID. Only the private candidate tag
  // upgrades through the separate optical entry and its material provider.
  if (surface.localName !== 'wc-library-liquid-optical-surface') {
    // Generated setProps replaces the entire input record. Only these four
    // properties belong to the native link; preserve live recipe and preference inputs.
    const action = surface as LibrarySurface;
    return bindNativeLinkFacts(link, ({ hovered, focusVisible, pressed, current }) => {
      if (action.hovered !== hovered) action.hovered = hovered;
      if (action.focusVisible !== focusVisible) action.focusVisible = focusVisible;
      if (action.pressed !== pressed) action.pressed = pressed;
      if (action.current !== current) action.current = current;
    });
  }
  // The candidate module can register its optical host after the gallery starts.
  // Bind only the upgraded node and ignore registration after this owner retires.
  let stop: (() => void) | undefined;
  let live = true;
  const bind = () => {
    if (!live) return;
    const host = link.querySelector<HTMLElement>(surface.localName);
    if (!host) return;
    const recipe = JSON.parse(host.dataset.libraryProps ?? '{}');
    stop = bindNativeLinkFacts(link, (facts) =>
      setElementProps(host, { ...(getElementProps(host) ?? recipe), ...facts })
    );
  };
  const registry = link.ownerDocument.defaultView!.customElements;
  if (registry.get(surface.localName)) bind();
  else void registry.whenDefined(surface.localName).then(bind);
  return () => {
    live = false;
    stop?.();
  };
}

export function initLibraryCards(scope: ParentNode = document) {
  if (releases.has(scope)) return releases.get(scope)!;
  const cleanup: Array<() => void> = [];
  const doc = scope.ownerDocument ?? (scope as Document);
  const registry = doc.defaultView!.customElements;
  for (const [part, BaseCtor] of Object.entries(compiledLibraryCardParts)) {
    const tag = `wc-library-${part}`;
    if (!registry.get(tag))
      withNativeContentLease(doc.documentElement, () => {
        registry.define(tag, withLibraryStyleSeed(withLibraryInitialProps(BaseCtor)));
      });
  }
  for (const link of scope.querySelectorAll<HTMLAnchorElement>('a[data-library-action]')) {
    const binding = bound.get(link) ?? { count: 0, stop: bindLibraryAction(link) };
    bound.set(link, binding);
    binding.count++;
    cleanup.push(() => {
      if (--binding.count) return;
      bound.delete(link);
      binding.stop();
    });
  }
  const release = () => {
    if (releases.get(scope) !== release) return;
    releases.delete(scope);
    cleanup.forEach((fn) => fn());
  };
  releases.set(scope, release);
  return release;
}
