/** Roles that say that a part has none of its own. */
const PLAIN = new Set(['', 'generic', 'none', 'presentation']);

export const namesRole = (value: string): boolean => !PLAIN.has(value);
