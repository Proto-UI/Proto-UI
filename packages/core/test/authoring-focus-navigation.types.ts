import type { Focusable, ReadHandle } from '../src/authoring';
declare const focus: Focusable;
declare const participation: ReadHandle<'auto' | 'none'>;
focus.configure({ navParticipation: 'none' });
focus.configure({ disabled: false, navParticipation: participation });
// @ts-expect-error Navigation policy is bounded; it is not an arbitrary CSS tabindex.
focus.configure({ navParticipation: 'disabled' });
// @ts-expect-error Numeric tabindex is not a portable focus policy.
focus.configure({ navParticipation: -1 });
