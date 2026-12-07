// Adapter-owned native candidate policy. This reads only current DOM facts;
// it neither samples style nor invokes a supplied callback. Its exact identity
// bounds the optional descendant-existence preflight in focus-scope-targets.
export { isWebNativelyFocusable as isWebComponentNativeFocusCandidate } from '@proto.ui/adapter-base';
