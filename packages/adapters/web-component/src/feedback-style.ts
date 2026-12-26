import { mergeTwTokensV0 } from '@proto.ui/core';

const KEY = '__proto_ui_applied_style_tokens_v0__';
export const PUI_STYLE_ATTR = 'data-pui-style';
const SETUP_STYLE_SOURCE = Symbol('proto-ui.setup-style');
type HostTokenOwnership = {
  owners: Map<unknown, Set<string>>;
  external: Set<string>;
};
const ownedTokensByHost = new WeakMap<HTMLElement, HostTokenOwnership>();

/**
 * v0 compatibility helper: map style tokens onto the Proto UI style attribute.
 */
export function applyStyleTokensToHost(el: HTMLElement, tokens: string[]) {
  const merged = mergeTwTokensV0(tokens).tokens;
  (el as any)[KEY] = merged;
  applyOwnedStyleTokens(el, SETUP_STYLE_SOURCE, merged);
}

export function applyFeedbackStyleTokensToHost(el: HTMLElement, tokens: string[]): () => void {
  const source = Symbol('proto-ui.feedback-style');
  applyOwnedStyleTokens(el, source, tokens);

  return () => {
    clearOwnedStyleTokens(el, source);
  };
}

export type OwnedTokenApplier = {
  /**
   * Replace adapter-owned tokens on host element.
   * - does not touch non-owned classes
   * - stable, idempotent
   */
  apply(nextTokens: string[]): void;

  /** Remove all owned tokens from host */
  clear(): void;

  /** For tests / debugging */
  getOwned(): ReadonlySet<string>;
};

/**
 * Create an applier that manages adapter-owned Proto UI style tokens on host element.
 *
 * Contract:
 * - Only operates on owned tokens it previously applied
 * - Never removes user classes
 * - `apply([])` removes all previously owned tokens
 */
export function createOwnedTwTokenApplier(
  host: HTMLElement,
  hooks: { onChange?: () => void } = {}
): OwnedTokenApplier {
  const source = Symbol('proto-ui.owned-style');
  let owned = new Set<string>();

  const apply = (nextTokens: string[]) => {
    const next = applyOwnedStyleTokens(host, source, nextTokens);
    owned = new Set(next);
    hooks.onChange?.();
  };

  const clear = () => {
    clearOwnedStyleTokens(host, source);
    owned = new Set<string>();
    hooks.onChange?.();
  };

  const getOwned = () => owned;

  return { apply, clear, getOwned };
}

function normalizeTokens(tokens: readonly string[]) {
  const out = new Set<string>();
  for (const token of tokens) {
    const normalized = (token ?? '').trim();
    if (normalized) out.add(normalized);
  }
  return out;
}

function setStyleAttribute(el: HTMLElement, tokens: readonly string[]) {
  const next = tokens.length > 0 ? tokens.join(' ') : null;
  // Ownership and hooks still reconcile on every apply. Avoid only an equal
  // live DOM write, which would otherwise invalidate style and notify observers.
  if (el.getAttribute(PUI_STYLE_ATTR) === next) return;
  if (next === null) el.removeAttribute(PUI_STYLE_ATTR);
  else el.setAttribute(PUI_STYLE_ATTR, next);
}

function applyOwnedStyleTokens(el: HTMLElement, source: unknown, tokens: readonly string[]) {
  const ownership = ownedTokensByHost.get(el) ?? {
    owners: new Map<unknown, Set<string>>(),
    external: new Set<string>(),
  };
  const { owners } = ownership;
  const normalized = normalizeTokens(tokens);
  const current = normalizeTokens((el.getAttribute(PUI_STYLE_ATTR) ?? '').split(/\s+/));
  // 重读 DOM 中仍然存在的外部 token。与组件重叠的外部贡献仍归调用方所有。
  for (const previous of owners.values()) {
    for (const token of previous) {
      if (!ownership.external.has(token)) current.delete(token);
    }
  }
  ownership.external = new Set(current);
  if (normalized.size) owners.set(source, normalized);
  else owners.delete(source);
  ownedTokensByHost.set(el, ownership);
  for (const contribution of owners.values()) {
    for (const token of contribution) current.add(token);
  }
  setStyleAttribute(el, [...current]);
  if (!owners.size) ownedTokensByHost.delete(el);
  return normalized;
}

function clearOwnedStyleTokens(el: HTMLElement, source: unknown) {
  if (ownedTokensByHost.has(el)) applyOwnedStyleTokens(el, source, []);
}
