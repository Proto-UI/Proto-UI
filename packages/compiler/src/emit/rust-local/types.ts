/** Shared types and lowering input for Rust component body lowering. */
import type { ChildView, ComponentBody, SourceSpan, ValueType } from '../../ir.ts';
import type { LoweredUnit } from '../../middle.ts';
import type { Block, Expr, Param } from '../rust-ast.ts';
import type { RustTaskSegment } from '../rust-flow.ts';
import type { RustTypes } from '../rust-data.ts';
import type { RustPartRole } from '../rust-anatomy.ts';
import type { RustHost } from '../rust-local.ts';

export type Receiver = 'self' | 'view' | 'new';

export type Place = { kind: 'p' | 'f' | 'c'; index: number; type: ValueType; optional?: boolean };

export interface RustEntry {
  index: number;
  params: Param[];
  args: Expr[];
  type: ValueType;
  mayFail: boolean;
  /** The method body in direct or value mode. */
  body: Block;
}

export interface RustAction extends RustEntry {
  synchronous: boolean;
  /** Public facade name. */
  name: string;
}

export interface RustTaskInfo {
  readonly index: number;
  readonly fnIndex: number;
  readonly name: string;
  readonly policy: 'latest' | 'serial' | 'parallel';
  readonly retType: ValueType;
  readonly entryMethod: string;
  readonly writtenFields: readonly { index: number; type: ValueType }[];
  readonly segments: readonly RustTaskSegment[];
}

export interface LowerBodyInput {
  unit: LoweredUnit;
  body: ComponentBody;
  index: number;
  host: RustHost;
  types: RustTypes;
  scoped: boolean;
  childSites: readonly ChildView[];
  styled: boolean;
  reqStyle: SourceSpan | undefined;
  partRoles: readonly RustPartRole[];
}
