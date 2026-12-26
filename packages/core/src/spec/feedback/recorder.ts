import type { StyleHandle } from './style';
import { getSemanticGroupKeyV0 } from './semantic-merge';
import { assertTwTokenV0 } from './tokens';
import {
  createRootStyleEffect,
  mergeRootStyleEntries,
  readRootStyleEntries,
  resolveRootStyleEntry,
  type RootStyleEffect,
  type RootStyleEntry,
  type RootStyleOrigin,
} from './root-effect';

export type UnUse = () => void;

type PatchEntry =
  | {
      kind: 'patch';
      entry: RootStyleEntry;
    }
  | {
      kind: 'suppress';
    };

// 只复用通过作者校验的不可变 Rule 条目。每次注册仍有独立的 chunk 和撤销句柄。
const ruleEntries = new Map<string, RootStyleEntry>();

function authorEntry(token: string, origin: RootStyleOrigin): RootStyleEntry {
  if (origin === 'rule') {
    const cached = ruleEntries.get(token);
    if (cached) return cached;
  }
  assertTwTokenV0(token, 'feedback.style.use');
  const entry = resolveRootStyleEntry(token, origin);
  if (origin === 'rule' && token.length <= 128) {
    if (ruleEntries.size >= 1024) ruleEntries.clear();
    ruleEntries.set(token, entry);
  }
  return entry;
}

export class FeedbackStyleRecorder {
  private chunks = new Set<readonly RootStyleEntry[]>();
  private runtimePatch = new Map<string, PatchEntry>();

  /**
   * setup-only: record style intent tokens (tw handles only)
   */
  use(...handles: StyleHandle[]): UnUse {
    return this.recordAuthorHandles(handles, 'setup');
  }

  /** Internal Rule contribution; replay keeps this origin rather than reclassifying. */
  useRuntime(...handles: StyleHandle[]): UnUse {
    return this.recordAuthorHandles(handles, 'rule');
  }

  private recordAuthorHandles(handles: StyleHandle[], origin: RootStyleOrigin): UnUse {
    const entries: RootStyleEntry[] = [];
    for (const h of handles) {
      if (!h || h.kind !== 'tw' || !Array.isArray(h.tokens)) {
        throw new Error(`[feedback] unsupported style handle in v0`);
      }
      for (const t of h.tokens) entries.push(authorEntry(t, origin));
    }
    this.chunks.add(entries);
    return () => {
      this.chunks.delete(entries);
    };
  }

  /**
   * internal: record style tokens without v0 tw validation.
   * Used by rule extensions that generate selector-based tokens.
   */
  useUnsafe(...handles: StyleHandle[]): UnUse {
    const flattened: RootStyleEntry[] = [];
    for (const h of handles) {
      if (!h || h.kind !== 'tw' || !Array.isArray(h.tokens)) {
        throw new Error(`[feedback] unsupported style handle in v0`);
      }
      for (const t of h.tokens) {
        if (typeof t !== 'string' || !t) {
          throw new Error(`[feedback] invalid tw token (unsafe): empty`);
        }
      }
      flattened.push(...readRootStyleEntries(h, 'rule'));
    }

    const entries = createRootStyleEffect(flattened).entries;
    this.chunks.add(entries);
    return () => {
      this.chunks.delete(entries);
    };
  }

  /**
   * runtime-only: write positive style patches over the current base result.
   */
  patch(...handles: StyleHandle[]): void {
    for (const token of this.flattenRuntimePatchHandles(handles, 'run.feedback.style.patch')) {
      this.runtimePatch.set(getSemanticGroupKeyV0(token), {
        kind: 'patch',
        entry: resolveRootStyleEntry(token, 'runtime'),
      });
    }
  }

  /**
   * runtime-only: suppress semantic groups from the current base result.
   */
  suppress(...handles: StyleHandle[]): void {
    for (const token of this.flattenRuntimePatchHandles(handles, 'run.feedback.style.suppress')) {
      this.runtimePatch.set(getSemanticGroupKeyV0(token), { kind: 'suppress' });
    }
  }

  /**
   * runtime-only: remove every style patch entry for the current instance.
   */
  clearPatch(): void {
    this.runtimePatch.clear();
  }

  /**
   * Export a semantic snapshot of merged tokens.
   *
   * v0 recommendation: export is allowed in any phase (pure snapshot).
   */
  export(): { tokens: string[] } {
    return this.exportWithAdditional();
  }

  /**
   * Export a semantic snapshot after appending additional base style handles,
   * then applying the runtime patch layer.
   *
   * Additional handles are used by rule/runtime internals: they are still part of
   * the pre-patch base semantic result, not host translation artifacts.
   */
  exportWithAdditional(...handles: StyleHandle[]): { tokens: string[] } {
    return { tokens: this.exportRootEffect(...handles).tokens };
  }

  exportBase(): { tokens: string[] } {
    return { tokens: this.exportBaseEntries().map((entry) => entry.token) };
  }

  /** Internal Root-only effect snapshot. Public export retains its token-only shape. */
  exportRootEffect(...handles: StyleHandle[]): RootStyleEffect {
    return createRootStyleEffect(this.applyPatchLayer(this.exportBaseEntries(handles)));
  }

  private exportBaseEntries(additionalHandles: StyleHandle[] = []): RootStyleEntry[] {
    const inputs: RootStyleEntry[] = [];
    for (const entries of this.chunks) {
      inputs.push(...entries);
    }
    for (const h of additionalHandles) {
      if (!h || h.kind !== 'tw' || !Array.isArray(h.tokens)) {
        throw new Error(`[feedback] unsupported style handle in v0`);
      }
      inputs.push(...readRootStyleEntries(h, 'rule'));
    }
    return mergeRootStyleEntries(inputs);
  }

  private applyPatchLayer(baseEntries: RootStyleEntry[]): RootStyleEntry[] {
    if (this.runtimePatch.size === 0) return baseEntries;

    const patchEntries: RootStyleEntry[] = [];
    const baseAfterSuppress: RootStyleEntry[] = [];

    for (const entry of baseEntries) {
      if (this.runtimePatch.has(getSemanticGroupKeyV0(entry.token))) continue;
      baseAfterSuppress.push(entry);
    }

    for (const entry of this.runtimePatch.values()) {
      if (entry.kind === 'patch') patchEntries.push(entry.entry);
    }

    return mergeRootStyleEntries([...baseAfterSuppress, ...patchEntries]);
  }

  private flattenRuntimePatchHandles(handles: StyleHandle[], op: string): string[] {
    const flattened: string[] = [];
    for (const h of handles) {
      if (!h || h.kind !== 'tw' || !Array.isArray(h.tokens)) {
        throw new Error(`[feedback] unsupported style handle in v0`);
      }
      for (const t of h.tokens) {
        assertTwTokenV0(t, op);
        if (t === 'data-pui-style') {
          throw new Error(`[feedback] invalid tw token (${op}): host style artifact is forbidden`);
        }
        flattened.push(t);
      }
    }
    return flattened;
  }
}
