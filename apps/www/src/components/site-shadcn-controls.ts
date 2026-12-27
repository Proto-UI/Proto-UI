import { PREFERRED_ADAPTER_KEY } from './adapter-preference-key';
import { deferUntilFirstPreviewPaint } from './docs-preview-startup';
import { headerButtonProps, headerIconButtonLayout } from './site-header-control-recipes';
import { bindSiteSelectDismissal } from './site-select-dismissal';
import {
  siteButtonTag,
  siteControlTags,
  type PreviewControlFamily,
  type SiteLibraryFamily,
} from './site-library-family';
import { mapSiteButtonProps } from './site-button-props';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { BrutalistButton } from '../generated/compiled/wc/brutalist-button';
import { DuostrapButton } from '../generated/compiled/wc/duostrap-button';
import { LiquidGlassButton } from '../generated/compiled/wc/liquid-glass-button';

type AdapterModule = typeof import('@proto.ui/adapter-web-component');
type SelectPrototype = Parameters<AdapterModule['AdaptToWebComponent']>[0];

type SiteSelectBridge = {
  AdaptToWebComponent: AdapterModule['AdaptToWebComponent'];
  projections: ReadonlyArray<readonly [string, SelectPrototype]>;
};

let selectBridgePromise: Promise<SiteSelectBridge> | undefined;

// Select's structural parts share cross-portal Base_selectDomain, which compiled
// Select hosts do not yet supply. Load the Adapter Select bridge on demand only;
// never statically import it into site or Previewer default closures.
function loadSiteSelectBridge(): Promise<SiteSelectBridge> {
  if (selectBridgePromise) return selectBridgePromise;
  selectBridgePromise = Promise.all([
    import('@proto.ui/adapter-web-component'),
    import('@proto.ui/prototypes-duostrap/select'),
    import('@proto.ui/prototypes-brutalist/select'),
    import('@proto.ui/prototypes-shadcn/select'),
  ])
    .then(([adapter, bootstrap, brutalist, shadcn]) => ({
      AdaptToWebComponent: adapter.AdaptToWebComponent,
      projections: [
        ['wc-duostrap-select-root', bootstrap.selectRoot],
        ['wc-duostrap-select-trigger', bootstrap.selectTrigger],
        ['wc-duostrap-select-value', bootstrap.selectValue],
        ['wc-duostrap-select-content', bootstrap.selectContent],
        ['wc-duostrap-select-item', bootstrap.selectItem],
        ['wc-duostrap-select-surface', bootstrap.selectSurface],
        ['wc-duostrap-select-viewport', bootstrap.selectViewport],
        ['wc-duostrap-select-group', bootstrap.selectGroup],
        ['wc-duostrap-select-item-text', bootstrap.selectItemText],
        ['wc-brutalist-select-root', brutalist.selectRoot],
        ['wc-brutalist-select-trigger', brutalist.selectTrigger],
        ['wc-brutalist-select-value', brutalist.selectValue],
        ['wc-brutalist-select-content', brutalist.selectContent],
        ['wc-brutalist-select-item', brutalist.selectItem],
        ['wc-shadcn-select-root', shadcn.selectRoot],
        ['wc-shadcn-select-trigger', shadcn.selectTrigger],
        ['wc-shadcn-select-value', shadcn.selectValue],
        ['wc-shadcn-select-content', shadcn.selectContent],
        ['wc-shadcn-select-item', shadcn.selectItem],
        ['wc-shadcn-select-surface', shadcn.selectSurface],
        ['wc-shadcn-select-viewport', shadcn.selectViewport],
        ['wc-shadcn-select-group', shadcn.selectGroup],
        ['wc-shadcn-select-item-text', shadcn.selectItemText],
      ] as ReadonlyArray<readonly [string, SelectPrototype]>,
    }))
    .catch((error) => {
      selectBridgePromise = undefined;
      throw error;
    });
  return selectBridgePromise;
}

function setHostProps(element: HTMLElement, props: Record<string, unknown>): void {
  (element as SiteSelectRoot).setProps?.(props);
}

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
  setProps(props: Record<string, unknown>): void;
  connectedCallback(): void;
};

const siteButtonSelector = '[data-site-button], [data-site-shadcn-button]';
const initializedButtons = new WeakSet<HTMLElement>();

function siteButtonElement(Base: new () => CompiledSiteButton) {
  // Site and preview tags cannot register the same constructor. Read the
  // authored recipe before the first compiled render, both on SSR upgrade and
  // for markup inserted after registration. Reconnects retain live inputs.
  return class extends Base {
    connectedCallback() {
      if (!this.isConnected) return;
      if (this.matches(siteButtonSelector)) initializeButton(this);
      super.connectedCallback();
      if (this.hasAttribute('data-theme-toggle')) this.removeAttribute('data-pui-style');
    }
  };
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

async function registerSiteSelects(family?: SiteLibraryFamily): Promise<void> {
  const bridge = await loadSiteSelectBridge();
  for (const [tagName, prototype] of bridge.projections) {
    if (family && !tagName.startsWith(`wc-${family}-`)) continue;
    if (customElements.get(tagName)) continue;
    // Staged Group, ItemText, Viewport and Duostrap Surface request the compiled
    // Base_selectDomain. Adapter Root/Content/Item cannot supply it across a portal.
    const constructor = bridge.AdaptToWebComponent(prototype, {
      register: false,
      registerAs: tagName,
    });
    customElements.define(tagName, constructor);
  }
}

function registerSiteButtons(): void {
  for (const [tagName, Base] of siteButtonProjections) {
    if (!customElements.get(tagName)) customElements.define(tagName, siteButtonElement(Base));
  }
}

/** Explicit pre-registration for consumers that construct their own trees. */
export function registerSiteControls(): Promise<void> {
  registerSiteButtons();
  return registerSiteSelects();
}

export function selectValue(root: SiteSelectRoot): string {
  const state = root.getExposes?.().value as { get?: () => unknown } | undefined;
  const value = state?.get?.();
  return typeof value === 'string' ? value : '';
}

function updateSelectProps(root: SiteSelectRoot, props: Record<string, unknown>): void {
  const nextProps = { ...siteSelectProps.get(root), ...props };
  siteSelectProps.set(root, nextProps);
  setHostProps(root, nextProps);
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
  setHostProps(element, props);
  // Astro can execute a page script in the same turn as custom-element
  // upgrade. Replay through the live controller once connected so style and
  // state props are never lost during that upgrade boundary.
  queueMicrotask(() => (element as SiteSelectRoot).setProps?.(props));
}

/** Header Select sizing is a consumer override through public surfaceStyle. */
function headerSurfaceStyle(element: HTMLElement, kind: 'root' | 'trigger' | 'value') {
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
}

function initializeButton(button: CompiledSiteButton): void {
  if (initializedButtons.has(button)) return;
  const family = buttonControlFamily(button);
  button.dataset.siteControlFamily = family;
  const props: Record<string, unknown> = mapSiteButtonProps(
    family,
    button.dataset.variant,
    button.dataset.size
  );
  if (family === 'liquid-glass' && button.hasAttribute('data-site-glass')) {
    // Translucent glass pills (e.g. the code disclosure pill) keep the real optical
    // material instead of the opaque chrome fill used by site chrome buttons.
    props.material = 'auto';
  }
  const header = button.closest('[data-site-header]');
  if (header && family !== 'liquid-glass')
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
  if (header) {
    for (const [key, value] of Object.entries(headerIconButtonLayout())) {
      const property = key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
      button.style.setProperty(property, value, '');
    }
  }
  button.setProps(props);
  initializedButtons.add(button);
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
export function initSiteControls(root: ParentNode = document): Promise<void> {
  registerSiteButtons();
  // Also cover detached controls and markers applied after connection.
  const seed = (button: HTMLElement) => {
    if (initializedButtons.has(button)) return;
    for (const [tag, Base] of siteButtonProjections) {
      if (button.localName === tag && button instanceof Base) initializeButton(button);
    }
  };
  if (root instanceof HTMLElement && root.matches(siteButtonSelector)) seed(root);
  root.querySelectorAll<HTMLElement>(siteButtonSelector).forEach(seed);

  // 页头的多个入口共享一次整族升级。预览器自己创建的局部 Select 仍按需升级。
  if (root instanceof Document && deferUntilFirstPreviewPaint(root, () => void initSiteSelects(root))) {
    return Promise.resolve();
  }
  if (
    root instanceof HTMLElement &&
    root.isConnected &&
    root.matches('[data-docs-site-header]') &&
    deferUntilFirstPreviewPaint(root.ownerDocument, () => void initSiteSelects(root))
  )
    return Promise.resolve();
  return initSiteSelects(root);
}

async function initSiteSelects(root: ParentNode): Promise<void> {
  const pending: Promise<void>[] = [];
  for (const family of ['shadcn', 'brutalist', 'duostrap'] as const) {
    const selector = `wc-${family}-select-root[data-site-select-root]`;
    const self = root instanceof HTMLElement && root.matches(selector);
    if (!self && !root.querySelector(selector)) continue;
    pending.push(
      registerSiteSelects(family)
        .then(() => {
          if (self) initializeSelect(root);
          root.querySelectorAll<SiteSelectRoot>(selector).forEach(initializeSelect);
        })
        .catch(() => {
          // Native selects stay usable when the lazy bridge cannot be loaded.
        })
    );
  }
  await Promise.all(pending);
}

// Compatibility names for existing website consumers.
export const registerSiteShadcnControls = registerSiteControls;
export const initSiteShadcnControls = initSiteControls;
