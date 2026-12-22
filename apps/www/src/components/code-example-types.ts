import type { CodeLang, HighlightLinesInput } from './PrototypePreviewer/code-highlight';
import type { PublicRuntimeId } from './PrototypePreviewer/runtimes/ids';

export type CodeExampleFile = Readonly<{
  name: string;
  lang: CodeLang;
  code: string;
  highlightLines?: HighlightLinesInput;
  /** Short role note shown with this file in the source-to-target mapping. */
  hint?: string;
}>;

export type CodeExamplesByHost = Partial<Record<PublicRuntimeId, readonly CodeExampleFile[]>>;

export type CodeExampleHostId = PublicRuntimeId | 'gpui' | 'qt' | 'flutter';

export type CodeExampleConceptTerm = Readonly<{
  slug: 'prototype' | 'adapter' | 'host';
  label: string;
  summary?: string;
}>;

export type CodeExampleMappingStep = Readonly<{
  label: string;
  value: string;
  /** Name of a file in this target's `files` list; renders a link selecting that file tab. */
  fileName?: string;
}>;

export type CodeExampleTargetMapping = Readonly<{
  title: string;
  summary: string;
  steps: readonly CodeExampleMappingStep[];
  concepts?: readonly CodeExampleConceptTerm[];
  sourceHref?: string;
}>;

/** Per-target real CLI facade facts and application usage files. */
export interface PrototypeUsageHostSource {
  host: PublicRuntimeId;
  targetLabel: string;
  facadeImport: string;
  facadePath: string;
  facadeCode: string;
  adapterPackage: string;
  adapterFactory: string;
  targetExport: string;
  elementTag?: string;
  appFiles: readonly CodeExampleFile[];
}

/** Locale-neutral source-to-target usage input shared by localized MDX pages. */
export interface PrototypeUsageDefinition {
  cliComponent: string;
  cliVersion?: string;
  prototypeFileName: string;
  prototypeSourcePath: string;
  prototypeSourceHref: string;
  prototypeCode: string;
  packageImport: string;
  prototypeExport: string;
  stylePreset?: 'shadcn' | 'brutalist' | null;
  hosts: readonly PrototypeUsageHostSource[];
}

export interface CodeExampleProps {
  files?: CodeExamplesByHost;
  /** Supplies files, CLI commands, target mappings, guidance and WIP hosts from one prototype spec. */
  usage?: PrototypeUsageDefinition;
  /** Per-target source-to-target mapping chains shown beside that target's files. */
  mappings?: Partial<Record<CodeExampleHostId, CodeExampleTargetMapping>>;
  /** Commands run in a terminal, never filenames or generated shell scripts. */
  commands?: Partial<Record<PublicRuntimeId, Readonly<{ label: string; code: string }>>>;
  /** Explicit non-runnable entries. No command/file is invented for these hosts. */
  pendingHosts?: readonly Readonly<{ id: CodeExampleHostId; label: string; message: string }>[];
  /** Host-specific integration guidance, shown beside that host’s usage. */
  guidance?: Partial<Record<PublicRuntimeId, string>>;
  labels?: Readonly<{
    install: string;
    usage: string;
    copy: string;
    pending: string;
    overflow: string;
    files?: string;
    mapping?: string;
    sourceLink?: string;
  }>;
  initialHost?: CodeExampleHostId;
  label?: string;
  layout?: 'steps' | 'browser';
  class?: string;
}
