import type { ModuleInstance } from '@proto.ui/core';
import type { PreferenceKey } from './caps';

export type RuleMetaFacade = {
  /** Reads the current host/environment value when the adapter provides one. */
  get(key: string): unknown;
  /** Subscribes to live preference changes using the shared mount-scoped preference lease. */
  subscribe?(keys: readonly PreferenceKey[], onInvalidate: () => void): () => void;
};

export type RuleMetaModule = ModuleInstance<RuleMetaFacade> & {
  name: 'rule-meta';
  scope: 'instance';
};
