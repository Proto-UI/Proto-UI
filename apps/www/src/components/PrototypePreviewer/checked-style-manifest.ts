import type { MultiPartInput } from '@proto.ui/compiler/browser';
import type { CheckedStyleField } from './checked-style-editor';

type SerializedPart = {
  readonly component: MultiPartInput['component'];
  readonly declarations: readonly (readonly [string, { name: string; fileName: string }])[];
};

/** Generated from the exact same reviewed input batch that emits the single preview host. */
export interface CheckedStyleSlotManifest {
  readonly digest: string;
  readonly payload: {
    readonly target: 'web-components';
    readonly prototypeId: string;
    readonly field: CheckedStyleField;
    readonly inputs: readonly SerializedPart[];
  };
}

export interface CheckedStyleSlotRegistration {
  readonly digest: string;
  readonly original: string;
  readonly choices: readonly string[];
  readonly load: () => Promise<CheckedStyleSlotManifest>;
}

// This module has no runtime or generated constructor import. The real WC
// renderer binds an element only after verifying its registered compiled host.
const checkedWcSlots = new WeakMap<
  HTMLElement,
  {
    prototypeId: string;
    registration: CheckedStyleSlotRegistration;
  }
>();

export function bindCheckedStyleSlotElement(
  element: HTMLElement,
  prototypeId: string,
  registration?: CheckedStyleSlotRegistration
): void {
  if (registration) {
    const current = checkedWcSlots.get(element);
    if (current?.prototypeId !== prototypeId || current.registration !== registration)
      checkedWcSlots.set(element, { prototypeId, registration });
  } else checkedWcSlots.delete(element);
}

export function clearCheckedStyleSlotElement(element: HTMLElement): void {
  checkedWcSlots.delete(element);
}

export function getCompiledPreviewWcStyleSlot(prototypeId: string, element: HTMLElement) {
  const slot = checkedWcSlots.get(element);
  return slot?.prototypeId === prototypeId ? slot.registration : undefined;
}

/** A visitor may choose a value, not substitute a manifest or edit IR paths. */
export async function admitCheckedStyleManifest(
  prototypeId: string,
  registration: CheckedStyleSlotRegistration,
  manifest: CheckedStyleSlotManifest
) {
  const payload = manifest?.payload;
  const field = payload?.field;
  if (
    payload?.target !== 'web-components' ||
    payload.prototypeId !== prototypeId ||
    !field ||
    !Array.isArray(payload.inputs) ||
    field.original !== registration.original ||
    JSON.stringify(field.choices) !== JSON.stringify(registration.choices) ||
    manifest.digest !== registration.digest ||
    !/^[a-f\d]{64}$/.test(registration.digest)
  )
    throw new Error('The checked style manifest does not match the mounted host.');
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  if (digest !== registration.digest)
    throw new Error('The checked style manifest payload is not the registered source batch.');
  return {
    field,
    inputs: payload.inputs.map(
      ({ component, declarations }: SerializedPart): MultiPartInput => ({
        component,
        declarations: new Map(declarations),
      })
    ),
  };
}
