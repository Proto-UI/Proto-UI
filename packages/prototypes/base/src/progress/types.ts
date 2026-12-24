import type { ExposeState, State } from '@proto.ui/core';
import type { DerivedHandle, StateHandle } from '@proto.ui/core/authoring';

export interface ProgressRootProps {
  value?: number;
  min?: number;
  max?: number;
  ariaLabel?: string;
  valueText?: string;
  indeterminate?: boolean;
}

export type ProgressStates = {
  value: State<number>;
  percentage: State<number>;
  indeterminate: State<boolean>;
  status: State<string>;
};

export type ProgressRootExposes = {
  [K in keyof ProgressStates]: ExposeState<ProgressStates[K] extends State<infer V> ? V : never>;
};

export type ProgressRootAsHookContract = { state: ProgressStates };
export interface ProgressPartProps {}
export type ProgressPartExposes = ProgressRootExposes;

export interface ProgressRootHookResult {
  readonly value: StateHandle<number>;
  readonly percentage: StateHandle<number>;
  readonly indeterminate: StateHandle<boolean>;
  readonly status: StateHandle<string>;
  readonly valueText: DerivedHandle<string>;
}

export interface ProgressPartHookResult {
  readonly value: StateHandle<number>;
  readonly percentage: StateHandle<number>;
  readonly indeterminate: StateHandle<boolean>;
  readonly status: StateHandle<string>;
}

export interface ProgressValueHookResult extends ProgressPartHookResult {
  readonly valueText: StateHandle<string>;
}
