import type { DemoBoxAttrs } from './demo-types';
import {
  applyProjectionThemeSurfaceStyle,
  clearProjectionThemeSurfaceStyle,
  type ProjectionThemeSurfaceStyle,
} from './projection-theme';

export const RENDERER_THEME_CLASS = 'pui-projection-renderer-theme';

const OWNER_MARKER_PREFIX = 'pui-projection-owner-';
const GENERATION_MARKER_PREFIX = 'pui-projection-generation-';

type MarkerObserverRegistration = Readonly<{
  key: string;
  stamp(): void;
}>;

type MarkerObserverState = {
  observer: MutationObserver;
  registrations: Set<MarkerObserverRegistration>;
};

const markerObserverStates = new WeakMap<Document, MarkerObserverState>();

export function mergeClassName(existing: string | undefined, ...markers: string[]): string {
  return [existing, ...markers].filter(Boolean).join(' ');
}

export function markerClass(
  kind: 'owner' | 'family' | 'runtime' | 'generation' | 'prototype',
  value: string
): string {
  const encoded = Array.from(value)
    .map((character) => character.codePointAt(0)!.toString(16))
    .join('_');
  return `pui-projection-${kind}-${encoded}`;
}

export function coordinateMarkerClasses(coordinateAttrs: DemoBoxAttrs): string[] {
  return [
    markerClass('owner', coordinateAttrs['data-projection-owner']!),
    markerClass('family', coordinateAttrs['data-projection-family']!),
    markerClass('runtime', coordinateAttrs['data-projection-runtime']!),
    markerClass('generation', coordinateAttrs['data-projection-generation']!),
  ];
}

function markerCoordinateKey(ownerMarker: string, generationMarker: string): string {
  return `${ownerMarker}\u0000${generationMarker}`;
}

function addMarkerCoordinates(classNames: Iterable<string>, coordinates: Set<string>): void {
  const ownerMarkers: string[] = [];
  const generationMarkers: string[] = [];
  for (const className of classNames) {
    if (className.startsWith(OWNER_MARKER_PREFIX)) ownerMarkers.push(className);
    else if (className.startsWith(GENERATION_MARKER_PREFIX)) generationMarkers.push(className);
  }
  for (const ownerMarker of ownerMarkers) {
    for (const generationMarker of generationMarkers) {
      coordinates.add(markerCoordinateKey(ownerMarker, generationMarker));
    }
  }
}

function collectMarkerCoordinates(
  node: Node,
  view: Window & typeof globalThis,
  coordinates: Set<string>
): void {
  if (!(node instanceof view.Element)) return;
  addMarkerCoordinates(node.classList, coordinates);
  for (const element of node.querySelectorAll(
    `[class*="${OWNER_MARKER_PREFIX}"][class*="${GENERATION_MARKER_PREFIX}"]`
  )) {
    addMarkerCoordinates(element.classList, coordinates);
  }
}

export function observeProjectionSurfaceMarkers(
  document: Document,
  ownerMarker: string,
  generationMarker: string,
  stamp: () => void
): () => void {
  const view = document.defaultView;
  if (!view) return () => {};

  let state = markerObserverStates.get(document);
  if (!state) {
    const registrations = new Set<MarkerObserverRegistration>();
    const observer = new view.MutationObserver((records) => {
      const affectedCoordinates = new Set<string>();
      for (const record of records) {
        if (record.type === 'attributes' && record.target instanceof view.Element) {
          addMarkerCoordinates(record.target.classList, affectedCoordinates);
          if (record.oldValue) {
            addMarkerCoordinates(record.oldValue.split(/\s+/), affectedCoordinates);
          }
          continue;
        }
        for (const node of record.addedNodes) {
          collectMarkerCoordinates(node, view, affectedCoordinates);
        }
        for (const node of record.removedNodes) {
          collectMarkerCoordinates(node, view, affectedCoordinates);
        }
      }

      for (const registration of registrations) {
        if (!affectedCoordinates.has(registration.key)) continue;
        try {
          registration.stamp();
        } catch (error) {
          console.error('[PrototypePreviewer] Failed to stamp projection surfaces.', error);
        }
      }
    });
    state = { observer, registrations };
    markerObserverStates.set(document, state);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['class'],
    });
  }

  const registration: MarkerObserverRegistration = {
    key: markerCoordinateKey(ownerMarker, generationMarker),
    stamp,
  };
  state.registrations.add(registration);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const current = markerObserverStates.get(document);
    if (!current) return;
    current.registrations.delete(registration);
    if (current.registrations.size === 0) {
      current.observer.disconnect();
      markerObserverStates.delete(document);
    }
  };
}

export function createProjectionSurfaceStamper(params: {
  document: Document;
  view: Window & typeof globalThis;
  ownerId: string;
  generation: number;
  ownerMarker: string;
  generationMarker: string;
  coordinateAttrs: DemoBoxAttrs;
  prototypeMarkers: ReadonlyMap<string, string>;
  getThemeSurfaceStyle: () => ProjectionThemeSurfaceStyle | undefined;
}): { stamp: () => void; clearPreservedThemes: () => void } {
  const {
    document,
    view,
    ownerId,
    generation,
    ownerMarker,
    generationMarker,
    coordinateAttrs,
    prototypeMarkers,
    getThemeSurfaceStyle,
  } = params;
  const preservedThemeSurfaces = new Set<HTMLElement | SVGElement>();

  const clearPreservedThemes = () => {
    for (const element of preservedThemeSurfaces) clearProjectionThemeSurfaceStyle(element);
    preservedThemeSurfaces.clear();
  };

  const themeParent = (node: Element): Element | null => {
    if (node.parentElement) return node.parentElement;
    if (node.assignedSlot) return node.assignedSlot;
    const root = node.getRootNode();
    return root instanceof view.ShadowRoot ? root.host : null;
  };

  const inheritsProjectionTheme = (node: Element): boolean => {
    let parent = themeParent(node);
    while (parent) {
      if (parent.classList.contains(ownerMarker) && parent.classList.contains(generationMarker))
        return true;
      parent = themeParent(parent);
    }
    return false;
  };

  const stamp = () => {
    for (const element of preservedThemeSurfaces) {
      if (
        !element.isConnected ||
        element.ownerDocument !== document ||
        !element.classList.contains(ownerMarker) ||
        !element.classList.contains(generationMarker)
      ) {
        clearProjectionThemeSurfaceStyle(element);
        preservedThemeSurfaces.delete(element);
      }
    }
    for (const element of Array.from(document.getElementsByClassName(ownerMarker))) {
      if (
        (!(element instanceof view.HTMLElement) && !(element instanceof view.SVGElement)) ||
        !element.classList.contains(generationMarker)
      ) {
        continue;
      }
      for (const [name, value] of Object.entries(coordinateAttrs)) {
        if (element.getAttribute(name) !== value) element.setAttribute(name, value);
      }
      const themeSurfaceStyle = getThemeSurfaceStyle();
      if (themeSurfaceStyle) {
        if (element.classList.contains(RENDERER_THEME_CLASS)) {
          applyProjectionThemeSurfaceStyle(element, themeSurfaceStyle);
          preservedThemeSurfaces.delete(element);
        } else if (inheritsProjectionTheme(element)) {
          clearProjectionThemeSurfaceStyle(element);
          preservedThemeSurfaces.delete(element);
        } else {
          applyProjectionThemeSurfaceStyle(element, themeSurfaceStyle, 'preserve-inline');
          preservedThemeSurfaces.add(element);
        }
      }
      for (const [prototypeMarker, prototypeId] of prototypeMarkers) {
        if (!element.classList.contains(prototypeMarker)) continue;
        if (element.getAttribute('data-projection-prototype') !== prototypeId)
          element.setAttribute('data-projection-prototype', prototypeId);
        // Normalized surface classes can live on a native editor inside
        // its logical WC boundary. Identity remains on that Proto root;
        // never copy visual classes/styles to the infrastructure wrapper.
        let boundary: Element | null = element;
        while (
          boundary &&
          !boundary.hasAttribute('data-pui-root') &&
          !boundary.tagName.startsWith('WC-')
        ) {
          boundary =
            boundary.assignedSlot ??
            boundary.parentElement ??
            (boundary.getRootNode() instanceof view.ShadowRoot
              ? (boundary.getRootNode() as ShadowRoot).host
              : null);
        }
        if (boundary && boundary !== element) {
          const owner = boundary.getAttribute('data-projection-owner');
          const boundaryGeneration = boundary.getAttribute('data-projection-generation');
          if (
            (owner === null || owner === ownerId) &&
            (boundaryGeneration === null || boundaryGeneration === String(generation))
          ) {
            for (const [name, value] of Object.entries(coordinateAttrs))
              if (boundary.getAttribute(name) !== value) boundary.setAttribute(name, value);
            if (boundary.getAttribute('data-projection-prototype') !== prototypeId)
              boundary.setAttribute('data-projection-prototype', prototypeId);
          }
        }
        break;
      }
    }
  };

  return { stamp, clearPreservedThemes };
}
