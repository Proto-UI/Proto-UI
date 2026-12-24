import type { PreviewControlFamily } from './site-library-family';

/** Shared site Button recipe mapping for compiled Button hosts and fallback tabs.
 * Kept free of runtime prototype/adapter imports so leaf clients can reuse it. */
export function mapSiteButtonProps(
  family: PreviewControlFamily,
  rawVariant?: string,
  rawSize?: string
): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  if (family === 'brutalist') {
    if (rawVariant) {
      props.variant = ['ghost', 'outline', 'secondary'].includes(rawVariant)
        ? 'surface'
        : rawVariant;
    }
    if (rawSize) props.size = rawSize;
    return props;
  }
  if (family === 'duostrap') {
    if (rawVariant) {
      props.variant = ['ghost', 'outline', 'secondary'].includes(rawVariant)
        ? 'default'
        : rawVariant;
    }
    if (rawSize) {
      props.size =
        rawSize === 'sm' || rawSize === 'icon'
          ? 'small'
          : rawSize === 'lg'
            ? 'large'
            : rawSize === 'xs'
              ? 'mini'
              : rawSize;
    }
    return props;
  }
  if (family === 'liquid-glass') {
    if (rawVariant) {
      props.variant = ['ghost', 'outline', 'secondary', 'default'].includes(rawVariant)
        ? 'regular'
        : rawVariant;
    }
    if (rawSize) props.size = rawSize === 'xs' ? 'sm' : rawSize;
    props.material = 'opaque';
    return props;
  }
  if (rawVariant) props.variant = rawVariant;
  if (rawSize) props.size = rawSize;
  return props;
}
