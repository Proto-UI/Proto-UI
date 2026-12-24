import { PREFERRED_ADAPTER_KEY } from './adapter-preference-key';
import { createCanonicalMotionPalette } from './PrototypePreviewer/canonical-motion-palette';
import { createPreviewMaterialSink } from './PrototypePreviewer/preview-material-provider';
import { headerButtonProps, headerIconButtonLayout } from './site-header-control-recipes';
import { bindSiteSelectDismissal } from './site-select-dismissal';
import {
  siteButtonTag,
  siteControlTags,
  type PreviewControlFamily,
  type SiteLibraryFamily,
} from './site-library-family';
import { mapSiteButtonProps } from './site-button-props';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { BrutalistButton } from '../generated/compiled/wc/brutalist-button';
import { DuostrapButton } from '../generated/compiled/wc/duostrap-button';
import { LiquidGlassButton } from '../generated/compiled/wc/liquid-glass-button';
import {
  selectContent as bootstrapSelectContent,
  selectGroup as bootstrapSelectGroup,
  selectSurface as bootstrapSelectSurface,
  selectViewport as bootstrapSelectViewport,
  selectItemText as bootstrapSelectItemText,
  selectItem as bootstrapSelectItem,
  selectRoot as bootstrapSelectRoot,
  selectTrigger as bootstrapSelectTrigger,
  selectValue as bootstrapSelectValue,
} from '@proto.ui/prototypes-duostrap/select';
import {
  selectContent as brutalistSelectContent,
  selectItem as brutalistSelectItem,
  selectRoot as brutalistSelectRoot,
  selectTrigger as brutalistSelectTrigger,
  selectValue as brutalistSelectValue,
} from '@proto.ui/prototypes-brutalist/select';
import {
  selectContent as shadcnSelectContent,
  selectGroup as shadcnSelectGroup,
  selectSurface as shadcnSelectSurface,
  selectViewport as shadcnSelectViewport,
  selectItemText as shadcnSelectItemText,
  selectItem as shadcnSelectItem,
  selectRoot as shadcnSelectRoot,
  selectTrigger as shadcnSelectTrigger,
  selectValue as shadcnSelectValue,
} from '@proto.ui/prototypes-shadcn/select';

/**
 * Site chrome is part of the Proto UI dogfood surface. Keep registration in a
 * single place so every page uses the matching library projections and never
 * accidentally defines a second constructor for a preview element.
 */
const siteProjections = [
  ['wc-duostrap-select-root', bootstrapSelectRoot],
  ['wc-duostrap-select-trigger', bootstrapSelectTrigger],
  ['wc-duostrap-select-value', bootstrapSelectValue],
  ['wc-duostrap-select-content', bootstrapSelectContent],
  ['wc-duostrap-select-item', bootstrapSelectItem],
  ['wc-duostrap-select-surface', bootstrapSelectSurface],
  ['wc-duostrap-select-viewport', bootstrapSelectViewport],
  ['wc-duostrap-select-group', bootstrapSelectGroup],
  ['wc-duostrap-select-item-text', bootstrapSelectItemText],
  ['wc-brutalist-select-root', brutalistSelectRoot],
  ['wc-brutalist-select-trigger', brutalistSelectTrigger],
  ['wc-brutalist-select-value', brutalistSelectValue],
  ['wc-brutalist-select-content', brutalistSelectContent],
  ['wc-brutalist-select-item', brutalistSelectItem],
  ['wc-shadcn-select-root', shadcnSelectRoot],
  ['wc-shadcn-select-trigger', shadcnSelectTrigger],
  ['wc-shadcn-select-value', shadcnSelectValue],
  ['wc-shadcn-select-content', shadcnSelectContent],
  ['wc-shadcn-select-item', shadcnSelectItem],
  ['wc-shadcn-select-surface', shadcnSelectSurface],
  ['wc-shadcn-select-viewport', shadcnSelectViewport],
  ['wc-shadcn-select-group', shadcnSelectGroup],
  ['wc-shadcn-select-item-text', shadcnSelectItemText],
] as const;

export type SiteSelectExposes = {
  [key: string]: unknown;
  open?: { get?: () => unknown };
  value?: { get?: () => unknown };
};

export type SiteSelectRoot = HTMLElement & {
  getExposes?: () => SiteSelectExposes;
  setProps?: (props: Record<string, unknown>) => void;
};

const siteSelectProps = new WeakMap<SiteSelectRoot, Record<string, unknown>>();
const pendingSelectReplays = new WeakSet<SiteSelectRoot>();

const siteButtonProjections = [
  [siteButtonTag('shadcn'), ShadcnButton],
  [siteButtonTag('brutalist'), BrutalistButton],
  [siteButtonTag('duostrap'), DuostrapButton],
  [siteButtonTag('liquid-glass'), LiquidGlassButton],
] as const;

type CompiledSiteButton = HTMLElement & {
  setProps?: (props: Record<string, unknown>) => void;
};

const siteButtonSeeds = new WeakMap<HTMLElement, Record<string, unknown>>();
const siteButtonStyleWrites = new WeakMap<HTMLElement, Map<string, string>>();

function isSiteButtonTag(localName: string): boolean {
  return siteButtonProjections.some(([tag]) => tag === localName);
}

function toCssPropertyName(key: string): string {
  return key.startsWith('--') ? key : key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

function applyCompiledButtonSurfaceStyle(
  target: HTMLElement,
  surfaceStyle: Record<string, unknown> | undefined
): void {
  const previous = siteButtonStyleWrites.get(target) ?? new Map<string, string>();
  const next = new Map<string, string>();
  if (surfaceStyle) {
    for (const [rawKey, rawValue] of Object.entries(surfaceStyle)) {
      if (rawValue === undefined || rawValue === null) continue;
      const cssName = toCssPropertyName(rawKey);
      const cssValue = String(rawValue);
      next.set(cssName, cssValue);
      if (previous.get(cssName) !== cssValue) target.style.setProperty(cssName, cssValue, '');
    }
  }
  for (const cssName of previous.keys()) {
    if (!next.has(cssName)) target.style.removeProperty(cssName);
  }
  siteButtonStyleWrites.set(target, next);
}

function applyButtonProps(button: HTMLElement, props: Record<string, unknown>): void {
  if (!isSiteButtonTag(button.localName)) {
    applyProps(button, props);
    return;
  }
  const { surfaceStyle, ...elementProps } = props;
  // Seed the complete bag so a later customElements.define upgrade renders the
  // site recipe on its first synchronous frame rather than Button defaults.
  siteButtonSeeds.set(button, elementProps);
  applyCompiledButtonSurfaceStyle(
    button,
    surfaceStyle && typeof surfaceStyle === 'object'
      ? (surfaceStyle as Record<string, unknown>)
      : undefined
  );
  const compiled = button as CompiledSiteButton;
  if (typeof compiled.setProps === 'function') compiled.setProps(elementProps);
}

function withCompiledButtonSeed<TBase extends new (...args: any[]) => CompiledSiteButton>(
  Base: TBase
): TBase {
  const connect: unknown = Reflect.get(Base.prototype, 'connectedCallback');
  return class extends Base {
    connectedCallback() {
      const seed = siteButtonSeeds.get(this);
      if (seed) this.setProps?.(seed);
      if (typeof connect === 'function') Reflect.apply(connect, this, []);
    }
  } as unknown as TBase;
}

function buttonControlFamily(element: HTMLElement): PreviewControlFamily {
  const tag = element.localName.replace(/^wc-site-/, 'wc-');
  if (tag.startsWith('wc-liquid-glass-')) return 'liquid-glass';
  if (tag.startsWith('wc-duostrap-')) return 'duostrap';
  return tag.startsWith('wc-brutalist-') ? 'brutalist' : 'shadcn';
}

function siteControlFamily(element: HTMLElement): SiteLibraryFamily {
  if (element.localName.startsWith('wc-duostrap-')) return 'duostrap';
  return element.localName.startsWith('wc-brutalist-') ? 'brutalist' : 'shadcn';
}

function resolveSelectContent(
  root: SiteSelectRoot,
  family: SiteLibraryFamily = siteControlFamily(root)
): HTMLElement | null {
  const { SelectTrigger, SelectContent } = siteControlTags(family);
  const direct = [...root.querySelectorAll<HTMLElement>(SelectContent)].find(
    (content) => content.closest('[data-site-select-root]') === root
  );
  if (direct) return direct;
  const trigger = root.querySelector<HTMLElement>(SelectTrigger);
  const contentId = trigger?.getAttribute('aria-controls');
  if (!contentId) return null;
  const linkedContent = root.ownerDocument.getElementById(contentId);
  if (!linkedContent?.matches(SelectContent)) return null;
  const ownerRoot = linkedContent.closest('[data-site-select-root]');
  return ownerRoot === null || ownerRoot === root ? linkedContent : null;
}

export function supportsSiteSelectValue(root: SiteSelectRoot, value: string): boolean {
  const family = siteControlFamily(root);
  const { SelectItem } = siteControlTags(family);
  const content = resolveSelectContent(root, family);
  const scope = content ?? root;
  return [...scope.querySelectorAll<HTMLElement>(SelectItem)].some((item) => {
    if (item.dataset.value !== value) return false;
    const ownerRoot = item.closest('[data-site-select-root]');
    return content ? ownerRoot === null || ownerRoot === root : ownerRoot === root;
  });
}

export { isSiteButtonActivation } from './site-button-activation';

type SelectValueChangeDetail = {
  reason?: unknown;
};

type SelectCloseExposes = {
  open?: { get?: () => unknown };
  requestOpen?: (request: {
    open: false;
    reason: string;
    focusReason: 'programmatic' | 'keyboard' | 'pointer';
  }) => unknown;
};

function closeSelectAfterValueChange(root: SiteSelectRoot): void {
  if (root.dataset.siteShadcnCloseOnSelectInitialized === '1') return;
  root.dataset.siteShadcnCloseOnSelectInitialized = '1';

  root.addEventListener('valueChange', (event: Event) => {
    const detail = (event as CustomEvent<SelectValueChangeDetail>).detail;
    const focusReason =
      detail?.reason === 'keyboard' || detail?.reason === 'pointer'
        ? detail.reason
        : 'programmatic';

    // Select content is portaled out of the root. The item can therefore
    // commit a value before the root's anatomy lookup sees the close request.
    // Submit the public request synchronously while the root is still enabled:
    // site-owned valueChange listeners may disable the Select before a queued
    // close could be accepted.
    if (!root.isConnected) return;
    const exposes = root.getExposes?.() as SelectCloseExposes | undefined;
    if (exposes?.open?.get?.() !== true) return;
    exposes.requestOpen?.({ open: false, reason: 'item.select', focusReason });
  });
}

export function registerSiteControls(): void {
  // Seed Button bags before define upgrades any connected host, so the first
  // compiled render already carries the site recipe rather than defaults.
  document
    .querySelectorAll<HTMLElement>('[data-site-button], [data-site-shadcn-button]')
    .forEach(initializeButton);
  for (const [tagName, Base] of siteButtonProjections) {
    if (!customElements.get(tagName)) {
      customElements.define(tagName, withCompiledButtonSeed(Base));
    }
  }
  for (const [tagName, prototype] of siteProjections) {
    if (customElements.get(tagName)) continue;
    const constructor = AdaptToWebComponent(prototype, {
      register: false,
      registerAs: tagName,
      ...(tagName.startsWith('wc-liquid-glass-')
        ? {
            createVisualSink: createPreviewMaterialSink,
            residentMotion: { palette: createCanonicalMotionPalette },
          }
        : {}),
    });
    customElements.define(tagName, constructor);
  }
}

export function selectValue(root: SiteSelectRoot): string {
  const state = root.getExposes?.().value as { get?: () => unknown } | undefined;
  const value = state?.get?.();
  return typeof value === 'string' ? value : '';
}

function updateSelectProps(root: SiteSelectRoot, props: Record<string, unknown>): void {
  const nextProps = { ...siteSelectProps.get(root), ...props };
  siteSelectProps.set(root, nextProps);
  setElementProps(root, nextProps);
  if (pendingSelectReplays.has(root)) return;
  pendingSelectReplays.add(root);
  // Resolve the latest merged bag when the replay runs. Value and disabled
  // are commonly updated in the same turn while a preview remount locks the
  // control, and the adapter's setProps replaces rather than merges raw props.
  queueMicrotask(() => {
    pendingSelectReplays.delete(root);
    const currentProps = siteSelectProps.get(root);
    if (currentProps) root.setProps?.(currentProps);
  });
}

export function setSelectValue(root: SiteSelectRoot, value: string): void {
  updateSelectProps(root, { value });
}

export function setSiteSelectDisabled(root: SiteSelectRoot, disabled: boolean): void {
  updateSelectProps(root, { disabled });
}

function applyProps(element: HTMLElement, props: Record<string, unknown>): void {
  setElementProps(element, props);
  // Astro can execute a page script in the same turn as custom-element
  // upgrade. Replay through the live controller once connected so style and
  // state props are never lost during that upgrade boundary.
  queueMicrotask(() => (element as SiteSelectRoot).setProps?.(props));
}

/** Header sizing is a consumer override through inline custom-property and
 * layout inputs on compiled hosts (surfaceStyle on adapter hosts). */
function headerSurfaceStyle(element: HTMLElement, kind: 'button' | 'root' | 'trigger' | 'value') {
  if (!element.closest('[data-site-header]')) return undefined;
  if (kind === 'root') return { width: '100%', minWidth: '0', maxWidth: '100%' };
  const docsRuntime = !!element.closest('[data-docs-site-header] [data-adapter-select]');
  if (kind === 'value')
    return {
      display: 'block',
      minWidth: '0',
      flex: '1 1 auto',
      overflow: docsRuntime ? 'visible' : 'hidden',
      textOverflow: docsRuntime ? 'clip' : 'ellipsis',
      whiteSpace: docsRuntime ? 'normal' : 'nowrap',
      ...(docsRuntime ? { overflowWrap: 'anywhere' } : {}),
    };
  if (kind === 'trigger')
    return {
      width: '100%',
      minWidth: '0',
      maxWidth: '100%',
      minHeight: 'var(--site-control-height, 2.75rem)',
      paddingBlock: '0.25rem',
      ...(docsRuntime ? { height: 'auto' } : {}),
      fontFamily: 'inherit',
      fontSize: '0.875rem',
    };
  return headerIconButtonLayout();
}

function initializeButton(button: HTMLElement): void {
  const family = buttonControlFamily(button);
  button.dataset.siteControlFamily = family;
  if (button.dataset.siteShadcnInitialized === '1') return;
  const props: Record<string, unknown> = mapSiteButtonProps(
    family,
    button.dataset.variant,
    button.dataset.size
  );
  if (button.closest('[data-site-header]') && family !== 'liquid-glass')
    // Preserve the authored command purpose separately from the public family
    // size. Bootstrap maps the icon command to size=default, so feeding that
    // normalized output back into the recipe would lose its navbar context.
    Object.assign(
      props,
      headerButtonProps(family, button.dataset.headerButtonSize ?? button.dataset.size ?? 'icon')
    );
  if (family === 'shadcn' && button.dataset.styleProfile && props.styleProfile === undefined)
    props.styleProfile = button.dataset.styleProfile;
  if (button.dataset.disabled === 'true') props.disabled = true;
  const surfaceStyle = headerSurfaceStyle(button, 'button');
  if (surfaceStyle) props.surfaceStyle = surfaceStyle;
  applyButtonProps(button, props);
  button.dataset.siteShadcnInitialized = '1';
}

/** Local demo runtime fields can be narrower than their value at enlarged
 * text sizes. Bound only this existing consumer, through its public surface. */
function selectSurfaceStyle(element: HTMLElement, kind: 'root' | 'trigger' | 'value') {
  const header = headerSurfaceStyle(element, kind);
  if (header) return header;
  if (!element.closest('[data-adapter-select]')) return undefined;
  if (kind === 'value')
    return {
      display: 'block',
      minWidth: '0',
      flex: '1 1 auto',
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
      overflow: 'visible',
    };
  return {
    width: '100%',
    minWidth: '0',
    maxWidth: '100%',
    ...(kind === 'trigger' ? { height: 'auto' } : {}),
  };
}

const nativeFallbackFocusLeases = new WeakMap<HTMLElement, () => void>();

/** Finish a reader's already-focused native navigation before changing its
 * activation semantics to a Select. The prepared Select stays out of layout
 * and the accessibility tree until that native interaction actually ends. */
function retainFocusedNativeSelectFallback(root: SiteSelectRoot): void {
  const fallback = root.nextElementSibling;
  const document = root.ownerDocument;
  if (
    !fallback?.matches('[data-site-select-fallback]') ||
    !fallback.contains(document.activeElement)
  ) {
    nativeFallbackFocusLeases.get(root)?.();
    return;
  }
  if (nativeFallbackFocusLeases.has(root)) return;
  root.dataset.siteSelectFallbackRetained = 'true';
  const release = () => {
    fallback.removeEventListener('focusout', onFocusOut);
    delete root.dataset.siteSelectFallbackRetained;
    nativeFallbackFocusLeases.delete(root);
  };
  const onFocusOut = (event: Event) => {
    const next = (event as FocusEvent).relatedTarget;
    if (next instanceof Node && fallback.contains(next)) return;
    // A Surface publication synchronously moves and restores the same native
    // node. Observe the completed focus transaction, never guess with a timer.
    queueMicrotask(() => {
      if (!fallback.isConnected || !fallback.contains(document.activeElement)) release();
    });
  };
  fallback.addEventListener('focusout', onFocusOut);
  nativeFallbackFocusLeases.set(root, release);
}

function initializeSelect(root: SiteSelectRoot): void {
  if (!customElements.get(root.localName)) return;
  retainFocusedNativeSelectFallback(root);
  const family = siteControlFamily(root);
  const { SelectTrigger, SelectValue, SelectItem, SelectItemText } = siteControlTags(family);
  root.dataset.siteControlFamily = family;
  const initialized = root.dataset.siteShadcnInitialized === '1';
  // The documentation Runtime selector owns enlarged-text reflow for its
  // Trigger, its Value, its popup rows and the popup's own height.
  const docsRuntime = !!root.closest('[data-docs-site-header] [data-adapter-select]');
  bindSiteSelectDismissal(root, (reason) => {
    const exposes = root.getExposes?.() as SelectCloseExposes | undefined;
    if (exposes?.open?.get?.() === true)
      exposes.requestOpen?.({ open: false, reason, focusReason: 'programmatic' });
  });
  if (!initialized) {
    // `data-value` is owned by the adapter's exposed-state projection, so it
    // is intentionally not used as an authoring input. Keep the SSR seed in a
    // separate data attribute that the runtime will not overwrite.
    let value = root.dataset.siteInitialValue ?? '';
    if (root.hasAttribute('data-adapter-select-root')) {
      try {
        const saved = root.ownerDocument.defaultView?.localStorage.getItem(PREFERRED_ADAPTER_KEY);
        if (saved && supportsSiteSelectValue(root, saved)) value = saved;
      } catch {
        /* A blocked preference store retains the declared default. */
      }
    }
    updateSelectProps(root, {
      value,
      disabled: root.dataset.disabled === 'true',
      closeOnSelect: true,
      ...(family === 'shadcn' && root.closest('[data-site-header]')
        ? { styleProfile: 'luma' }
        : {}),
      ...(selectSurfaceStyle(root, 'root')
        ? { surfaceStyle: selectSurfaceStyle(root, 'root') }
        : {}),
    });
  }

  const trigger = root.querySelector<HTMLElement>(SelectTrigger);
  if (trigger) {
    applyProps(trigger, {
      size: trigger.dataset.size ?? 'default',
      ...(root.closest('[data-site-header]')
        ? {
            appearance: family === 'brutalist' ? (trigger.dataset.appearance ?? 'flat') : 'default',
            ...(family === 'shadcn' ? { styleProfile: 'luma' } : {}),
          }
        : {}),
      ...(family === 'brutalist' &&
      !root.closest('[data-site-header]') &&
      trigger.dataset.appearance
        ? { appearance: trigger.dataset.appearance }
        : {}),
      disabled: trigger.dataset.disabled === 'true',
      ...(selectSurfaceStyle(trigger, 'trigger')
        ? { surfaceStyle: selectSurfaceStyle(trigger, 'trigger') }
        : {}),
    });
  }

  const valuePart = root.querySelector<HTMLElement>(SelectValue);
  if (valuePart) {
    applyProps(valuePart, {
      placeholder: valuePart.dataset.placeholder ?? '',
      ...(selectSurfaceStyle(valuePart, 'value')
        ? { surfaceStyle: selectSurfaceStyle(valuePart, 'value') }
        : {}),
    });
  }

  // A breakpoint can change while this same Content is portalled. Follow the
  // site's existing IDREF so the placement input follows its live owner too.
  const content = resolveSelectContent(root, family);
  if (content) {
    // Portaled content needs its own family theme rather than root inheritance.
    content.dataset.siteControlFamily = family;
    applyProps(content, {
      // The compact Docs field permits multi-line values. Its longest option
      // can be taller than the selected Trigger, so use existing intrinsic
      // popper rows there. Wide chrome retains the family's item alignment.
      ...(docsRuntime && family === 'shadcn'
        ? {
            position:
              content.dataset.position ??
              (root.ownerDocument.defaultView?.matchMedia('(max-width: 47.999rem)').matches
                ? 'popper'
                : undefined),
          }
        : content.dataset.position
          ? { position: content.dataset.position }
          : {}),
      ...(content.dataset.align ? { align: content.dataset.align } : {}),
      // This consumer's popup owns a fixed, short option list. The family's
      // own height clamp would crop the rows that do not fit the current side
      // and, because the clamp is also what the placement reads as the
      // popup's height, it hides from the collision placement that the popup
      // no longer fits there. The popup is therefore measured at its natural
      // height, so the placement can move it to the side that has room and
      // every option stays reachable.
      ...(docsRuntime ? { surfaceStyle: { maxHeight: 'none' } } : {}),
    });
  }

  const itemScope = content ?? root;
  itemScope.querySelectorAll<HTMLElement>(SelectItem).forEach((item) => {
    applyProps(item, {
      value: item.dataset.value ?? '',
      textValue: item.dataset.textValue ?? item.textContent?.trim() ?? '',
      disabled: item.dataset.disabled === 'true',
    });
  });

  if (docsRuntime) {
    // Compact popper rows can grow with enlarged Trigger/Value text. In wide
    // item alignment these labels must still fit the shared row box.
    itemScope.querySelectorAll<HTMLElement>(SelectItemText).forEach((text) => {
      applyProps(text, {
        surfaceStyle: {
          minWidth: '0',
          flex: '1 1 auto',
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
        },
      });
    });
  }

  closeSelectAfterValueChange(root);
  root.dataset.siteShadcnInitialized = '1';
}

/** Initialize only site-owned, actual family projections in a document. */
export function initSiteControls(root: ParentNode = document): void {
  registerSiteControls();

  if (
    root instanceof HTMLElement &&
    root.matches('[data-site-button], [data-site-shadcn-button]')
  ) {
    initializeButton(root);
  }
  root
    .querySelectorAll<HTMLElement>('[data-site-button], [data-site-shadcn-button]')
    .forEach(initializeButton);

  const selectRoots: SiteSelectRoot[] = [];
  if (root instanceof HTMLElement && root.matches('[data-site-select-root]')) {
    selectRoots.push(root as SiteSelectRoot);
  }
  root
    .querySelectorAll<SiteSelectRoot>('[data-site-select-root]')
    .forEach((select) => selectRoots.push(select));
  selectRoots.forEach(initializeSelect);
}

// Compatibility names for existing website consumers.
export const registerSiteShadcnControls = registerSiteControls;
export const initSiteShadcnControls = initSiteControls;
