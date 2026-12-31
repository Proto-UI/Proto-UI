/** Label shapes that no native host can present, decided once for every native target. */
import type { ComponentBody } from '../ir.ts';
import type { ControlLabelFact } from '../middle.ts';
import { reject } from './validate.ts';

/**
 * A native label hands its text to the target, so all of that text has to be its own. It also has
 * to be the only recipient of a press on itself. `host` states what the host does about both.
 */
export function admitNativeControlLabel(
  target: string,
  body: ComponentBody,
  fact: ControlLabelFact | undefined,
  host: {
    /** Whether a press inside a nested control reaches that control alone: any control, or only
     * one of another component. */
    nestedPresses: 'all' | 'foreign';
    readsSlotText?: boolean;
    pairsParts?: boolean;
  }
): void {
  if (fact?.pair && !host.pairsParts)
    reject('host-lowering', fact.source, `${target} does not implement anatomy label pairs.`, [
      body.id,
    ]);
  if (!fact || fact.role !== 'label') return;
  if (fact.naming && fact.opaqueText && !(host.readsSlotText && fact.opaqueText.kind === 'slot'))
    reject(
      'host-lowering',
      fact.opaqueText.source,
      `${target}: a naming control label must render all of its own text; this ${fact.opaqueText.kind} supplies text that the target's name cannot read.`,
      [body.id]
    );
  const press = fact.ownPress ?? (host.nestedPresses === 'all' ? undefined : fact.nestedPress);
  if (fact.activation && press)
    reject(
      'host-lowering',
      press,
      `${target}: an activating control label cannot also contain press input, because one press would reach both.`,
      [body.id]
    );
}
