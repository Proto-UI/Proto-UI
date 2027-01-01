import { expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { selectRoot } from '../src/select';
import { fieldRoot, fieldSelectTrigger } from '../src/field';
const events: string[] = [];
for (const p of [fieldRoot, selectRoot, fieldSelectTrigger]) AdaptToWebComponent(p as any);
it('an owner that removes the Select at its event ends the validation of that choice', async () => {
  const field = document.createElement(fieldRoot.name),
    root = document.createElement(selectRoot.name) as any,
    trigger = document.createElement(fieldSelectTrigger.name);
  root.append(trigger);
  field.append(root);
  setElementProps(field, { validationMode: 'onChange', externalValidation: true });
  document.body.append(field);
  await new Promise((r) => setTimeout(r, 0));
  events.length = 0;
  root.addEventListener('valueChange', () => {
    events.push('outward');
    root.remove();
  });
  field.addEventListener('validationRequest', () => events.push('validation-event'));
  root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
  await new Promise((r) => setTimeout(r, 0));
  expect(events).toContain('outward');
  expect(events).not.toContain('validation-event');
  field.remove();
});
