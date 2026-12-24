import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import LiquidGlassSurface from '@proto.ui/prototypes-liquid-glass/surface';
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
import { withLibraryStyleSeed } from './library-style-seed';

type CompiledLibraryElement = HTMLElement & {
  setProps?: (props: Record<string, unknown>) => void;
};

type CompiledLibraryConstructor = new (...args: any[]) => CompiledLibraryElement;

// 17 of 18 library card parts run directly on compiled native Web Components.
// Only `liquid-glass-surface` remains on AdaptToWebComponent even after #3062:
// #3062 unlocked bare-slot `hostRoot` rendering, but liquid-glass surface/root.proto.ts
// pairs `def.view.material` with `renderer.slot()`, and target capability validation
// (`validation/capabilities.ts`) still rejects presentation capabilities on
// `body.view.kind === 'slot'` (`ir-shape`: "Presentation capability requires element root.").
const compiledLibraryCardParts: Readonly<Record<string, CompiledLibraryConstructor>> = {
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
  'liquid-glass-text': LiquidGlassTextRoot,
};

function withLibraryInitialProps<TCtor extends CompiledLibraryConstructor>(Base: TCtor): TCtor {
  const seeded = new WeakSet<HTMLElement>();
  const connect: unknown = Reflect.get(Base.prototype, 'connectedCallback');
  return class extends Base {
    connectedCallback() {
      // Seed serialized SSR props before the compiled WC opens its first view
      // so initial paint matches the server snapshot without default-first flicker.
      if (!seeded.has(this)) {
        seeded.add(this);
        this.setProps?.(JSON.parse(this.dataset.libraryProps ?? '{}'));
      }
      if (typeof connect === 'function') Reflect.apply(connect, this, []);
    }
  };
}

const bound = new WeakSet<HTMLElement>();
const releases = new WeakMap<ParentNode, () => void>();
export function initLibraryCards(scope: ParentNode = document) {
  if (releases.has(scope)) return releases.get(scope)!;
  const cleanup: Array<() => void> = [];
  for (const [part, BaseCtor] of Object.entries(compiledLibraryCardParts)) {
    const tag = `wc-library-${part}`;
    if (!customElements.get(tag))
      withNativeContentLease(document.documentElement, () => {
        customElements.define(tag, withLibraryStyleSeed(withLibraryInitialProps(BaseCtor)));
      });
  }
  const liquidSurfaceTag = 'wc-library-liquid-glass-surface';
  if (!customElements.get(liquidSurfaceTag))
    withNativeContentLease(document.documentElement, () => {
      customElements.define(
        liquidSurfaceTag,
        withLibraryStyleSeed(
          AdaptToWebComponent(LiquidGlassSurface, {
            register: false,
            registerAs: liquidSurfaceTag,
            getProps: (element) => JSON.parse(element.dataset.libraryProps ?? '{}'),
          })
        )
      );
    });
  for (const link of scope.querySelectorAll<HTMLAnchorElement>('a[data-library-action]')) {
    if (bound.has(link)) continue;
    bound.add(link);
    const surface = link.querySelector<CompiledLibraryElement>('[data-library-part]')!;
    const actionProps = JSON.parse(surface.dataset.libraryProps ?? '{}');
    cleanup.push(
      bindNativeLinkFacts(link, (facts) => surface.setProps?.({ ...actionProps, ...facts }))
    );
    cleanup.push(() => bound.delete(link));
  }
  const release = () => {
    cleanup.forEach((fn) => fn());
    releases.delete(scope);
  };
  releases.set(scope, release);
  return release;
}
