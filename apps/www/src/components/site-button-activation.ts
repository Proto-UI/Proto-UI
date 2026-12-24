/**
 * Projected Button hosts receive the browser's native `MouseEvent` and then
 * the Button protocol's outward `CustomEvent("click")`. Site consumers own
 * the outward signal, while native buttons retain their ordinary click path.
 */
export function isSiteButtonActivation(event: Event): boolean {
  const currentTarget = event.currentTarget;
  return (
    !(
      currentTarget instanceof HTMLElement &&
      currentTarget.matches(
        'wc-site-shadcn-button, wc-site-brutalist-button, wc-site-duostrap-button, wc-site-liquid-glass-button, wc-shadcn-button, wc-brutalist-button, wc-duostrap-button, wc-liquid-glass-button'
      )
    ) || event instanceof CustomEvent
  );
}
