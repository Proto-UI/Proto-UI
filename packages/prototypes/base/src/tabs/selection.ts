export function matchesTab(ownValue: string, selectedValue: string): boolean {
  return ownValue !== '' && ownValue === selectedValue;
}

// An enabled pending target wins on first arrival. An unavailable controlled
// value can move the roving entry point but only the owner can replace it.
export function resolveTabSelection(
  value: string,
  controlled: boolean,
  valueEnabled: boolean,
  firstEnabled: string,
  enabledPending: string
): { value: string; preferredActive: string } {
  const fallback = valueEnabled || firstEnabled === '' ? value : firstEnabled;
  const preferredActive = enabledPending === '' ? fallback : enabledPending;
  return { value: controlled ? value : preferredActive, preferredActive };
}
