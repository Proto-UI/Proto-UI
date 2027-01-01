import { createAnatomyFamily, type AnatomyFamily } from '@proto.ui/core/authoring';

export const INPUT_OTP_FAMILY = createAnatomyFamily('base-input-otp', {
  roles: {
    root: {
      actions: {
        requestValue: ['string'],
        resetValue: [],
        __focus: ['boolean'],
        __selection: ['boolean', 'number', 'number', 'string', 'string'],
      },
    },
    input: { focusSelf: true },
    slot: {},
    separator: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    input: { min: 1, max: 1 },
    slot: { min: 0, max: '*' },
    separator: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'input' },
    { kind: 'contains', parent: 'root', child: 'slot' },
    { kind: 'contains', parent: 'root', child: 'separator' },
  ],
});

export type InputOtpFamily = typeof INPUT_OTP_FAMILY extends AnatomyFamily<infer R> ? R : never;
