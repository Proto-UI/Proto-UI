import { createCanonicalMotionPalette } from './canonical-motion-palette';
import { createPreviewMaterialSink } from './preview-material-provider';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import { getPreviewWcName } from './wc-name';
import { LucideArrowRightIcon } from '../../generated/compiled/wc/lucide-arrow-right-icon';
import { LucideCheckIcon } from '../../generated/compiled/wc/lucide-check-icon';
import { LucideCircleAlertIcon } from '../../generated/compiled/wc/lucide-circle-alert-icon';
import { LucideCopyIcon } from '../../generated/compiled/wc/lucide-copy-icon';
import { LucideListIcon } from '../../generated/compiled/wc/lucide-list-icon';
import { LucideLoaderCircleIcon } from '../../generated/compiled/wc/lucide-loader-circle-icon';
import { LucideSearchIcon } from '../../generated/compiled/wc/lucide-search-icon';
import { LucideXIcon } from '../../generated/compiled/wc/lucide-x-icon';

const LUCIDE_ICON_PROP_KEYS = ['size', 'strokeWidth', 'stroke', 'fill'] as const;

type CompiledWcRegistration = {
  readonly ctor: CustomElementConstructor;
  readonly propKeys: readonly string[];
  readonly defaultBlockDisplay: boolean;
};

/**
 * Compiler-generated native Web Components dogfooded directly in apps/www
 * instead of executing through @proto.ui/adapter-web-component + @proto.ui/runtime.
 */
const COMPILED_PREVIEW_WC: Readonly<Record<string, CompiledWcRegistration>> = {
  'lucide-search-icon': {
    ctor: LucideSearchIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
  'lucide-x-icon': {
    ctor: LucideXIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
  'lucide-arrow-right-icon': {
    ctor: LucideArrowRightIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
  'lucide-copy-icon': {
    ctor: LucideCopyIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
  'lucide-loader-circle-icon': {
    ctor: LucideLoaderCircleIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
  'lucide-check-icon': {
    ctor: LucideCheckIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
  'lucide-circle-alert-icon': {
    ctor: LucideCircleAlertIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
  'lucide-list-icon': {
    ctor: LucideListIcon,
    propKeys: LUCIDE_ICON_PROP_KEYS,
    defaultBlockDisplay: true,
  },
};

const DISPLAY_CLASS_RE =
  /^(?:block|inline-block|inline|flex|inline-flex|grid|inline-grid|contents|hidden|table|inline-table|flow-root)$/;

const registeredPreviewWc = new Map<string, string>();
const appliedSurfaceClasses = new WeakMap<HTMLElement, string[]>();
const appliedSurfaceStyleKeys = new WeakMap<HTMLElement, string[]>();

export function isCompiledPreviewWc(prototypeId: string): boolean {
  return Object.hasOwn(COMPILED_PREVIEW_WC, prototypeId);
}

export function getCompiledPreviewWcCtor(
  prototypeId: string
): CustomElementConstructor | undefined {
  return COMPILED_PREVIEW_WC[prototypeId]?.ctor;
}

export function ensurePreviewWcRegistered(
  prototypeId: string,
  proto?: Prototype<any, any>
): string {
  const cached = registeredPreviewWc.get(prototypeId);
  if (cached) return cached;

  const wcName = getPreviewWcName(prototypeId);
  if (!customElements.get(wcName)) {
    const compiled = COMPILED_PREVIEW_WC[prototypeId];
    if (compiled) {
      customElements.define(wcName, compiled.ctor);
    } else {
      if (!proto) {
        throw new Error(`[PrototypePreviewer] missing prototype definition for ${prototypeId}`);
      }
      const Ctor = AdaptToWebComponent(proto, {
        register: false,
        createVisualSink: createPreviewMaterialSink,
        residentMotion: { palette: createCanonicalMotionPalette },
        registerAs: wcName,
      });
      customElements.define(wcName, Ctor);
    }
  }

  registeredPreviewWc.set(prototypeId, wcName);
  return wcName;
}

function setHostStyleProperty(element: HTMLElement, key: string, value: string): void {
  if (key.startsWith('--') || key.includes('-')) {
    element.style.setProperty(key, value);
  } else {
    (element.style as unknown as Record<string, string>)[key] = value;
  }
}

function clearHostStyleProperty(element: HTMLElement, key: string): void {
  if (key.startsWith('--') || key.includes('-')) {
    element.style.removeProperty(key);
  } else {
    (element.style as unknown as Record<string, string>)[key] = '';
  }
}

/**
 * Apply native JS properties and host surfaceClassName/surfaceStyle to a
 * compiler-generated Web Component instance.
 */
export function applyCompiledPreviewWcProps(
  element: HTMLElement,
  prototypeId: string,
  rawProps: Record<string, unknown>,
  surfaceProps: {
    surfaceClassName?: unknown;
    surfaceStyle?: unknown;
  }
): void {
  const entry = COMPILED_PREVIEW_WC[prototypeId];
  if (!entry) return;

  const target = element as unknown as Record<string, unknown>;
  for (const key of entry.propKeys) {
    target[key] = Object.hasOwn(rawProps, key) ? rawProps[key] : undefined;
  }

  const prevClasses = appliedSurfaceClasses.get(element) ?? [];
  const nextClasses = (
    typeof surfaceProps.surfaceClassName === 'string' ? surfaceProps.surfaceClassName : ''
  )
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
  for (const token of prevClasses) {
    if (!nextClasses.includes(token)) element.classList.remove(token);
  }
  for (const token of nextClasses) {
    element.classList.add(token);
  }
  appliedSurfaceClasses.set(element, nextClasses);

  const hasExplicitDisplayClass = nextClasses.some((token) => {
    const base = token.includes(':') ? token.slice(token.lastIndexOf(':') + 1) : token;
    return DISPLAY_CLASS_RE.test(base);
  });

  const nextStyleEntries: Record<string, string> = {};
  if (typeof surfaceProps.surfaceStyle === 'string') {
    for (const declaration of surfaceProps.surfaceStyle.split(';')) {
      const colon = declaration.indexOf(':');
      if (colon === -1) continue;
      const key = declaration.slice(0, colon).trim();
      const value = declaration.slice(colon + 1).trim();
      if (key && value) nextStyleEntries[key] = value;
    }
  } else if (surfaceProps.surfaceStyle && typeof surfaceProps.surfaceStyle === 'object') {
    for (const [key, value] of Object.entries(
      surfaceProps.surfaceStyle as Record<string, unknown>
    )) {
      if (value !== undefined && value !== null) {
        nextStyleEntries[key] = String(value);
      }
    }
  }
  if (
    entry.defaultBlockDisplay &&
    !hasExplicitDisplayClass &&
    !Object.hasOwn(nextStyleEntries, 'display')
  ) {
    nextStyleEntries.display = 'block';
  }

  const prevStyleKeys = appliedSurfaceStyleKeys.get(element) ?? [];
  for (const key of prevStyleKeys) {
    if (!Object.hasOwn(nextStyleEntries, key)) {
      clearHostStyleProperty(element, key);
    }
  }
  for (const [key, value] of Object.entries(nextStyleEntries)) {
    setHostStyleProperty(element, key, value);
  }
  appliedSurfaceStyleKeys.set(element, Object.keys(nextStyleEntries));
}

export function clearCompiledPreviewWcSurface(element: HTMLElement): void {
  appliedSurfaceClasses.delete(element);
  appliedSurfaceStyleKeys.delete(element);
}

/** Seed properties before this or another caller connects a projected host. */
export function seedPreviewWcProps(element: HTMLElement, props: Record<string, unknown>): void {
  setElementProps(element, props);
}
