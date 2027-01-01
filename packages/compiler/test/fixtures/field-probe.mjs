/** A Field of the 0.4 API in place of the official root: it lends a policy and logs what it hears. */
export const FIELD_PROBE = 'packages/prototypes/base/src/field/probe.proto.ts';
export const fieldProbe = `
import { definePrototype } from '@proto.ui/core/authoring';
import { FIELD_CONTEXT, FIELD_FAMILY } from './authoring';
export default definePrototype({
  name: 'field-probe',
  setup(def) {
    const props = def.props.define({
      locked: { type: 'boolean', default: false },
      off: { type: 'boolean', default: false },
      longest: { type: 'number', default: -1 },
    });
    const log = def.state.define<string>('log', { initialize: () => '' });
    def.anatomy.claim(FIELD_FAMILY, { role: 'root' });
    def.context.provide(FIELD_CONTEXT, (read) => ({
      status: 'idle', invalid: true, pending: false, dirty: false, touched: false, filled: false,
      focused: false, flags: [], errors: [], errorMessage: '', disabled: read.get(props.off),
      readOnly: read.get(props.locked), required: true, minLength: -1,
      maxLength: read.get(props.longest), submits: false,
    }));
    def.expose.action('__fieldNotify', def.action<[string], void>('notify', (run, reason) => {
      if (reason !== 'sync') run.set(log, run.get(log) + reason + ' ');
    }));
    return (r) => r.el('div', {}, [r.el('span', {}, [r.get(log)]), r.slot()]);
  },
});
`;

export const OTP_PROBE = 'packages/prototypes/base/src/input-otp/probe.proto.ts';

/** A slot that shows its character, and a star while the caret or the selection stands in it. */
export const otpProbe = `
import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpSlot } from './slot.proto';
export default definePrototype({
  name: 'otp-probe',
  setup(def) {
    const slot = asInputOtpSlot();
    const drawn = def.derive<string>('drawn', (read) =>
      (read.get(slot.filled) ? read.get(slot.character) : '_') + (read.get(slot.active) ? '*' : '')
    );
    return (r) => r.el('span', {}, [r.get(drawn)]);
  },
});
`;
