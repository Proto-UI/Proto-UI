import { expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { fieldRoot, fieldSwitch } from '../src/field';
const events: string[] = [];
for (const p of [fieldRoot, fieldSwitch]) AdaptToWebComponent(p as any);
it('asks for no validation after a synchronous checkedChange listener retires the control', async () => {
  const field = document.createElement(fieldRoot.name),
    root = document.createElement(fieldSwitch.name);
  setElementProps(field, { validationMode: 'onChange', externalValidation: true });
  field.append(root);
  document.body.append(field);
  await new Promise((r) => setTimeout(r, 0));
  events.length = 0;
  root.addEventListener('checkedChange', () => {
    events.push('outward');
    root.remove();
  });
  field.addEventListener('validationRequest', () => events.push('validation-event'));
  root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 0));
  expect(events).toContain('outward');
  expect(events).not.toContain('validation-event');
  field.remove();
});
