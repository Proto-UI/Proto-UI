import { targetIds, type ProtoTarget } from './target-ids.ts';

export type { ProtoTarget } from './target-ids.ts';
export const PROTO_TARGETS = /* @__PURE__ */ Object.freeze(targetIds);

// Target cohorts for capability and test selection, never a second target roster.
const isNativeTarget = (target: ProtoTarget): target is 'flutter' | 'gpui' =>
  target === 'flutter' || target === 'gpui';
export const NATIVE_TARGETS = /* @__PURE__ */ Object.freeze(PROTO_TARGETS.filter(isNativeTarget));
export const WEB_TARGETS = /* @__PURE__ */ Object.freeze(
  PROTO_TARGETS.filter((target) => !isNativeTarget(target))
);
