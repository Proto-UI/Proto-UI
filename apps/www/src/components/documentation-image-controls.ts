/** Bounded documentation-media integration boundary. Application glue consumes
 * these facade hosts/public methods, never raw keyboard, focus or overlay logic.
 * Keep this bridge distinct from the independently maintained site chrome.
 */
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import shadcnButton from '@proto.ui/prototypes-shadcn/button';
import * as shadcnDialog from '@proto.ui/prototypes-shadcn/dialog';
import brutalistButton from '@proto.ui/prototypes-brutalist/button';
import * as brutalistDialog from '@proto.ui/prototypes-brutalist/dialog';
import { BRUTALIST_THEME } from '@proto.ui/prototypes-brutalist/theme';
import { dialogContent, dialogMask } from '@proto.ui/prototypes-base/dialog';
import { BaseButton } from '../generated/compiled/wc/base-button';
import { BrutalistLiveRegionRoot } from '../generated/compiled/wc/brutalist-live-region-root';
import { BrutalistSurfaceRoot } from '../generated/compiled/wc/brutalist-surface-root';
import { BrutalistTextRoot } from '../generated/compiled/wc/brutalist-text-root';
import { ShadcnLiveRegionRoot } from '../generated/compiled/wc/shadcn-live-region-root';
import { ShadcnSurfaceRoot } from '../generated/compiled/wc/shadcn-surface-root';
import { ShadcnTextRoot } from '../generated/compiled/wc/shadcn-text-root';
import './documentation-image-zoom.css';
export const IMAGE_ZOOM_DURATION = 420;

export type PreviewFamily = 'shadcn' | 'brutalist';
export type PreviewControl = HTMLElement & {
  setProps?: (props: Record<string, unknown>) => void;
  getExposes?: () => Record<string, any>;
};
const propsByHost = new WeakMap<HTMLElement, Record<string, unknown>>();
const compiledParts: Readonly<
  Record<
    PreviewFamily,
    Partial<
      Record<
        PreviewPart,
        {
          readonly ctor: CustomElementConstructor;
          readonly prototypeName: string;
        }
      >
    >
  >
> = {
  shadcn: {
    imageTrigger: { ctor: BaseButton, prototypeName: 'base-button' },
    liveRegion: { ctor: ShadcnLiveRegionRoot, prototypeName: 'shadcn-live-region-root' },
    surface: { ctor: ShadcnSurfaceRoot, prototypeName: 'shadcn-surface-root' },
    text: { ctor: ShadcnTextRoot, prototypeName: 'shadcn-text-root' },
  },
  brutalist: {
    imageTrigger: { ctor: BaseButton, prototypeName: 'base-button' },
    liveRegion: { ctor: BrutalistLiveRegionRoot, prototypeName: 'brutalist-live-region-root' },
    surface: { ctor: BrutalistSurfaceRoot, prototypeName: 'brutalist-surface-root' },
    text: { ctor: BrutalistTextRoot, prototypeName: 'brutalist-text-root' },
  },
};
// DialogClose and its Button share the adapter's trigger route. Only DialogClose
// carries the original keyboard/pointer reason into the dialog's return focus.
const adapterParts = {
  shadcn: {
    button: shadcnButton,
    ...shadcnDialog,
    dialogContent,
    dialogMask,
  },
  brutalist: {
    button: brutalistButton,
    ...brutalistDialog,
    dialogContent,
    dialogMask,
  },
};
const roles = [
  'button',
  'surface',
  'text',
  'liveRegion',
  'imageTrigger',
  'dialogRoot',
  'dialogMask',
  'dialogContent',
  'dialogTitle',
  'dialogDescription',
  'dialogClose',
] as const;
export type PreviewPart = (typeof roles)[number];

function isCompiledPreviewControl(host: HTMLElement): boolean {
  return (
    host instanceof BaseButton ||
    host instanceof ShadcnLiveRegionRoot ||
    host instanceof BrutalistLiveRegionRoot ||
    host instanceof ShadcnSurfaceRoot ||
    host instanceof BrutalistSurfaceRoot ||
    host instanceof ShadcnTextRoot ||
    host instanceof BrutalistTextRoot
  );
}

export function registerPreviewControls(): void {
  for (const family of ['shadcn', 'brutalist'] as const)
    for (const part of roles) {
      const tag = previewTag(family, part);
      if (customElements.get(tag)) continue;
      const compiled = compiledParts[family][part];
      if (compiled) {
        const BaseCtor = compiled.ctor;
        // Subclass each compiled WC constructor so docs-preview-* tags never
        // collide with PrototypePreviewer or site-native-controls tags.
        customElements.define(tag, class extends BaseCtor {});
      } else {
        const prototype = adapterParts[family][part as keyof (typeof adapterParts)[PreviewFamily]];
        customElements.define(
          tag,
          AdaptToWebComponent(prototype as any, {
            register: false,
            registerAs: tag,
          })
        );
      }
    }
}
export function previewTag(family: PreviewFamily, part: PreviewPart): string {
  return `docs-preview-${family}-${part.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}
export function previewFamily(doc: Document): PreviewFamily {
  return doc.documentElement.dataset.siteLibraryFamily === 'brutalist' ||
    (!doc.documentElement.dataset.siteLibraryFamily &&
      /\/ui-libraries\/brutalist(?:\/|$)/.test(doc.location.pathname))
    ? 'brutalist'
    : 'shadcn';
}
export function setPreviewProps(host: PreviewControl, props: Record<string, unknown>): void {
  const merged = { ...propsByHost.get(host), ...props };
  propsByHost.set(host, merged);
  if (isCompiledPreviewControl(host)) {
    // Compiled WCs accept setProps synchronously before connect (seeding #in_*
    // fields for first paint) and coalesce post-connect invalidations.
    host.setProps?.(merged);
    if (typeof host.setProps === 'function') return;
  } else {
    setElementProps(host, merged);
  }
  queueMicrotask(() => {
    if (host.isConnected) host.setProps?.(propsByHost.get(host)!);
  });
}
export function makePreviewControl(
  family: PreviewFamily,
  part: PreviewPart,
  props: Record<string, unknown> = {}
): PreviewControl {
  const host = document.createElement(previewTag(family, part)) as PreviewControl;
  host.dataset.docsPreviewFamily = family;
  host.dataset.docsPreviewPrototype =
    compiledParts[family][part]?.prototypeName ??
    adapterParts[family][part as keyof (typeof adapterParts)[PreviewFamily]].name;
  setPreviewProps(host, props);
  return host;
}
export function themePreviewControl(host: HTMLElement, family: PreviewFamily, dark: boolean): void {
  if (family !== 'brutalist') return;
  const theme = BRUTALIST_THEME[dark ? 'dark' : 'light'];
  for (const [key, value] of Object.entries(theme)) {
    host.style.setProperty(`--pui-${key}`, String(value));
    host.style.setProperty(`--color-${key}`, String(value));
  }
}

/** Bind passive facts from the existing semantic owner. This adds no event
 * detector, Transition clock or native interaction truth. */
export function bindPreviewSurface(
  owner: PreviewControl,
  surface: PreviewControl,
  key: 'focusVisible' | 'transitionState',
  signal: AbortSignal
): void {
  if (owner instanceof BaseButton && key === 'focusVisible') {
    // The compiled Button publishes a render projection, not adapter State handles.
    // Project its focus fact onto the same family Surface that paints the thumbnail.
    let previous: boolean | undefined;
    owner.styleProjection = ({ focusVisible }) => {
      if (
        !signal.aborted &&
        owner.isConnected &&
        surface.isConnected &&
        previous !== focusVisible
      ) {
        previous = focusVisible;
        setPreviewProps(surface, { focusVisible });
      }
      return { cursor: 'zoom-in' };
    };
    signal.addEventListener('abort', () => (owner.styleProjection = undefined), { once: true });
    return;
  }
  const bind = () => {
    if (signal.aborted || !owner.isConnected || !surface.isConnected) return;
    const fact = owner.getExposes?.()[key];
    if (!fact?.get || !fact?.subscribe) throw new Error(`Missing public ${key} expose`);
    const sync = (value: unknown) => {
      if (!signal.aborted && owner.isConnected && surface.isConnected)
        setPreviewProps(surface, { [key]: value });
    };
    const off = fact.subscribe((event: { type: string; next?: unknown }) => {
      if (event.type === 'next') sync(event.next);
    });
    signal.addEventListener('abort', off, { once: true });
    sync(fact.get());
  };
  // Caller builds disconnected composition first; WC exposes exist after append.
  queueMicrotask(bind);
}
/** Web Surface duration input mirrors its sole Transition owner's validated
 * millisecond value. It never schedules work or accepts arbitrary CSS. */
export function setPreviewSurfaceDuration(surface: HTMLElement, duration: number): void {
  if (!Number.isFinite(duration) || duration < 0) throw new Error('Invalid Surface duration');
  surface.style.setProperty('--pui-surface-transition-duration', `${duration}ms`);
}
