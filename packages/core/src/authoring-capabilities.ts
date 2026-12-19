import {
  createAnatomyFamily as createCoreAnatomyFamily,
  type AnatomyFamilyDecl,
  type AnatomyPartView,
} from './anatomy.ts';
import type { AuthoringPreferenceKey } from './authoring-contract.ts';
import { isCoreHandle } from './handle.ts';
import { equalValues } from './internal/value-equality.ts';
import type {
  AnatomyFamily,
  FocusRequestOptions,
  KeyFacts,
  Option,
  OrderedParts,
  PartRole,
  PartRoles,
  PartScalar,
  PartView,
  PointerFacts,
  PreferenceValues,
  TextEditFacts,
  TextSelectionFacts,
} from './authoring-types.ts';
import type { TextControlEvent } from './text-control.ts';

const PART_SCALARS = new Set<string>(['boolean', 'number', 'string']);
const anatomySpecs = new WeakMap<object, PartRoles>();

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validateRoleSpec(roleName: string, raw: unknown): PartRole {
  if (!isPlainRecord(raw))
    throw new TypeError(`[Authoring] anatomy role ${roleName} must be a plain record`);
  const statesRaw = raw.states;
  let states: Record<string, PartScalar> | undefined;
  if (statesRaw !== undefined) {
    if (!isPlainRecord(statesRaw))
      throw new TypeError(`[Authoring] anatomy role ${roleName}.states must be a plain record`);
    states = Object.create(null) as Record<string, PartScalar>;
    for (const [key, scalar] of Object.entries(statesRaw)) {
      if (typeof scalar !== 'string' || !PART_SCALARS.has(scalar))
        throw new TypeError(
          `[Authoring] anatomy role ${roleName}.states.${key} needs a part scalar`
        );
      states[key] = scalar as PartScalar;
    }
    Object.freeze(states);
  }
  const actionsRaw = raw.actions;
  let actions: Record<string, readonly PartScalar[]> | undefined;
  if (actionsRaw !== undefined) {
    if (!isPlainRecord(actionsRaw))
      throw new TypeError(`[Authoring] anatomy role ${roleName}.actions must be a plain record`);
    actions = Object.create(null) as Record<string, readonly PartScalar[]>;
    for (const [key, params] of Object.entries(actionsRaw)) {
      if (
        !Array.isArray(params) ||
        params.some((p) => typeof p !== 'string' || !PART_SCALARS.has(p))
      )
        throw new TypeError(
          `[Authoring] anatomy role ${roleName}.actions.${key} needs a list of part scalars`
        );
      actions[key] = Object.freeze([...params]) as readonly PartScalar[];
    }
    Object.freeze(actions);
  }
  if (raw.focusSelf !== undefined && raw.focusSelf !== true)
    throw new TypeError(`[Authoring] anatomy role ${roleName}.focusSelf must be true when present`);
  return Object.freeze({
    ...(states ? { states } : {}),
    ...(actions ? { actions } : {}),
    ...(raw.focusSelf === true ? { focusSelf: true as const } : {}),
  });
}

export function createAnatomyFamily<const R extends PartRoles>(
  debugName: string,
  spec: { roles: R }
): AnatomyFamily<R> {
  if (typeof debugName !== 'string' || debugName.length === 0)
    throw new TypeError('[Authoring] anatomy family debugName must be a non-empty string');
  if (!isPlainRecord(spec) || !isPlainRecord(spec.roles))
    throw new TypeError('[Authoring] createAnatomyFamily requires a { roles } specification');
  if (!Object.hasOwn(spec.roles, 'root'))
    throw new TypeError('[Authoring] createAnatomyFamily requires a root role');
  const normalized: Record<string, PartRole> = Object.create(null);
  const coreRoles: AnatomyFamilyDecl['roles'] = {};
  for (const [roleName, roleSpec] of Object.entries(spec.roles)) {
    normalized[roleName] = validateRoleSpec(roleName, roleSpec);
    coreRoles[roleName] = { cardinality: { min: 0, max: '*' } };
  }
  const family = createCoreAnatomyFamily(debugName, { roles: coreRoles }) as AnatomyFamily<R>;
  anatomySpecs.set(family, Object.freeze(normalized) as PartRoles);
  return family;
}

export function getAnatomyRoles(family: unknown): PartRoles | undefined {
  return typeof family === 'object' && family !== null ? anatomySpecs.get(family) : undefined;
}

function isOpaqueIdentity(value: object): boolean {
  if (isCoreHandle(value)) return true;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return true;
  return Object.getOwnPropertySymbols(value).length > 0;
}

function eq(left: unknown, right: unknown): boolean {
  return equalValues(left, right, (a, b) => !isOpaqueIdentity(a) && !isOpaqueIdentity(b));
}

export function wrapOrderedParts<R extends PartRole>(
  rawParts: readonly AnatomyPartView[],
  stage: (effect: () => void) => void,
  snapshot: (value: unknown) => unknown
): OrderedParts<R> {
  function wrapView(part: AnatomyPartView): PartView<R> {
    return Object.freeze({
      get(name: string) {
        const exposed = part.getExpose(name);
        if (
          exposed &&
          typeof exposed === 'object' &&
          typeof (exposed as { get?: unknown }).get === 'function'
        )
          return (exposed as { get(): unknown }).get();
        return exposed;
      },
      call(name: string, ...args: unknown[]) {
        const captured = snapshot(args) as unknown[];
        stage(() => {
          const fn = part.getExpose(name);
          if (typeof fn === 'function') (fn as (...a: unknown[]) => unknown)(...captured);
        });
      },
      focusSelf(options?: FocusRequestOptions) {
        const captured =
          options === undefined ? undefined : (snapshot(options) as FocusRequestOptions);
        stage(() => {
          const fn = part.getExpose('focusSelf');
          if (typeof fn === 'function') (fn as (opts?: FocusRequestOptions) => void)(captured);
        });
      },
    }) as PartView<R>;
  }

  function makeList(entries: readonly AnatomyPartView[]): OrderedParts<R> {
    const views = entries.map(wrapView);
    return Object.freeze({
      get length() {
        return views.length;
      },
      at(index: number) {
        if (!Number.isInteger(index) || index < 0 || index >= views.length)
          throw new RangeError(`[Authoring] part index out of bounds: ${index}`);
        return views[index]!;
      },
      where(state: string, value: unknown) {
        return makeList(
          entries.filter((_entry, idx) => eq(views[idx]!.get(state as never), value))
        );
      },
      indexOfState(state: string, value: unknown) {
        return views.findIndex((view) => eq(view.get(state as never), value));
      },
    }) as OrderedParts<R>;
  }

  return makeList(rawParts);
}

const PREFERENCE_ALLOWED: Readonly<Record<AuthoringPreferenceKey, readonly string[]>> = {
  'preference.reducedMotion': ['no-preference', 'reduce', 'unknown'],
  'preference.reducedTransparency': ['no-preference', 'reduce', 'unknown'],
  'preference.contrast': ['no-preference', 'less', 'more', 'custom', 'unknown'],
  'preference.forcedColors': ['none', 'active', 'unknown'],
};

export function normalizePreferenceValue<K extends AuthoringPreferenceKey>(
  key: K,
  raw: unknown
): PreferenceValues[K] {
  if (typeof raw === 'string' && PREFERENCE_ALLOWED[key].includes(raw)) {
    return raw as PreferenceValues[K];
  }
  return 'unknown' as PreferenceValues[K];
}

export function normalizePointerFacts(raw: unknown): PointerFacts {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pt = src.pointerType;
  const pointerType: PointerFacts['pointerType'] =
    pt === 'mouse' || pt === 'touch' || pt === 'pen' ? pt : 'unknown';
  const pb = src.pointerButtons;
  const buttons = src.buttons;
  const pointerButtons: PointerFacts['pointerButtons'] =
    pb === 'none' || pb === 'active'
      ? pb
      : typeof buttons === 'number'
        ? buttons > 0
          ? 'active'
          : 'none'
        : 'unknown';
  return Object.freeze({ pointerType, pointerButtons });
}

export function normalizeKeyFacts(raw: unknown): KeyFacts {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.freeze({
    key: typeof src.key === 'string' ? src.key : '',
    code: typeof src.code === 'string' ? src.code : '',
    repeat: Boolean(src.repeat),
    altKey: Boolean(src.altKey),
    ctrlKey: Boolean(src.ctrlKey),
    metaKey: Boolean(src.metaKey),
    shiftKey: Boolean(src.shiftKey),
  });
}

const TEXT_EDIT_EVENT_MAP: Readonly<Record<TextControlEvent['type'], TextEditFacts['type']>> = {
  input: 'input',
  change: 'change',
  compositionstart: 'compositionStart',
  compositionupdate: 'compositionUpdate',
  compositionend: 'compositionEnd',
  selectionchange: 'selectionChange',
};

function optionOf<T>(value: T | null | undefined): Option<T> {
  return value === null || value === undefined
    ? Object.freeze({ kind: 'none' as const })
    : Object.freeze({ kind: 'some' as const, value: value as never });
}

export function normalizeTextEditFacts(event: TextControlEvent): TextEditFacts {
  const selection: Option<TextSelectionFacts> = event.selection
    ? Object.freeze({
        kind: 'some' as const,
        value: Object.freeze({
          start: event.selection.start,
          end: event.selection.end,
          direction: event.selection.direction,
        }),
      })
    : Object.freeze({ kind: 'none' as const });
  return Object.freeze({
    type: TEXT_EDIT_EVENT_MAP[event.type],
    value: event.value,
    composing: event.composing,
    data: optionOf(event.data),
    inputType: optionOf(event.inputType),
    selection,
  });
}
