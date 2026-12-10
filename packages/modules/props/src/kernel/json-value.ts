import { inspectJsonValue } from '@proto.ui/module-base';

export function isJsonPropsValue(value: unknown, seen = new Set<object>()): boolean {
  return inspectJsonValue(value, true, seen) === null;
}
