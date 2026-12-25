import { describe, expect, it } from 'vitest';
import type { ActionHandle, EventDefinition } from '../src/authoring';

// Type-only function: invalid expressions are compiled, never executed.
function authorHostEvents(
  events: EventDefinition,
  noop: ActionHandle<[], void>,
  withPayload: ActionHandle<[string], void>,
  withResult: ActionHandle<[], string>
) {
  events.on('host:dblclick', noop);
  // @ts-expect-error Host events never carry authored payload facts.
  events.on('host:dblclick', withPayload);
  // @ts-expect-error Host events never expose an authored response.
  events.on('host:dblclick', withResult);
  // @ts-expect-error Host events are not local input events.
  events.on('host:dblclick', noop, { preventDefault: () => true });
  // @ts-expect-error Host events are not global input events.
  events.onGlobal('host:dblclick', noop);
}
void authorHostEvents;
describe('host event authoring types', () => {
  it('admits only payload-free response-free actions', () => {
    expect(true).toBe(true);
  });
});
