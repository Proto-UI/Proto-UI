import type { ExposeState, State } from '@proto.ui/core';
import type { DerivedHandle, StateHandle } from '@proto.ui/core/authoring';

export interface MeterRootProps {
  value?: number;
  min?: number;
  max?: number;
  ariaLabel?: string;
  valueText?: string;
  low?: number;
  high?: number;
  optimum?: number;
}

export type MeterStates = {
  value: State<number>;
  percentage: State<number>;
  indeterminate: State<boolean>;
  status: State<string>;
};

export type MeterRootExposes = {
  [K in keyof MeterStates]: ExposeState<MeterStates[K] extends State<infer V> ? V : never>;
};

export type MeterRootAsHookContract = { state: MeterStates };
export interface MeterPartProps {}
export type MeterPartExposes = MeterRootExposes;

export interface MeterRootHookResult {
  readonly value: StateHandle<number>;
  readonly percentage: StateHandle<number>;
  readonly indeterminate: StateHandle<boolean>;
  readonly status: StateHandle<string>;
  readonly valueText: DerivedHandle<string>;
}

export interface MeterPartHookResult {
  readonly value: StateHandle<number>;
  readonly percentage: StateHandle<number>;
  readonly indeterminate: StateHandle<boolean>;
  readonly status: StateHandle<string>;
}

export interface MeterValueHookResult extends MeterPartHookResult {
  readonly valueText: StateHandle<string>;
}
