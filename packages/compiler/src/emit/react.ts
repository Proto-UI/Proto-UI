import type { ReactExternBindings } from '../targets/extern-bindings.ts';

export interface ReactEmitOptions {
  readonly bindings?: ReactExternBindings;
  readonly trustedHostTypes?: boolean;
  readonly componentName?: string;
  readonly minimumReact?: string;
}

/** Return true when the target React floor still needs React 18.3-19.1 lifecycle shims. */
export function supportsEarlierReact(minimum?: string): boolean {
  if (minimum === undefined) return true;
  const m = /^(\d+)\.(\d+)$/.exec(minimum);
  if (!m)
    throw new TypeError(
      `minimumReact must be a major.minor release such as "19.2", not ${JSON.stringify(minimum)}.`
    );
  const maj = Number(m[1]),
    min = Number(m[2]);
  if (maj < 18 || (maj === 18 && min < 3))
    throw new RangeError(
      `minimumReact ${minimum} is before React 18.3, the earliest supported release.`
    );
  return maj < 19 || (maj === 19 && min < 2);
}
