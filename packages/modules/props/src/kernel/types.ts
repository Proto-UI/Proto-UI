import { PropsBaseType } from '@proto.ui/types';

export type PropsResolveMeta<P extends PropsBaseType> = {
  /** Declared keys present in raw input (including empty or invalid values). */
  providedKeys: Array<keyof P & string>;

  /** Declared keys provided as null or undefined (distinct from invalid). */
  emptyKeys: Array<keyof P & string>;

  /** Declared keys provided as non-empty values that fail spec validation. */
  invalidKeys: Array<keyof P & string>;

  /** Keys resolved via defaults stack, spec.default, or canonical null fallback. */
  usedFallbackKeys: Array<keyof P & string>;

  /** Keys resolved to canonical null because of empty: "accept". */
  acceptedEmptyKeys: Array<keyof P & string>;
};
