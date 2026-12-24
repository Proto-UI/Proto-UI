import type { CodeLang, HighlightLinesInput } from './PrototypePreviewer/code-highlight';
import type { PublicRuntimeId } from './PrototypePreviewer/runtimes/ids';

export type CodeExampleFile = Readonly<{
  name: string;
  lang: CodeLang;
  code: string;
  highlightLines?: HighlightLinesInput;
  /** Optional direct repository source URL shown cleanly in the code header bar. */
  sourceHref?: string;
}>;

export type CodeExampleHostId = PublicRuntimeId | 'gpui' | 'flutter';

export type CodeExamplesByHost = Partial<Record<CodeExampleHostId, readonly CodeExampleFile[]>>;

export type PrototypeUsageMode = 'cli' | 'workspace-source' | 'package';

export type UsagePropValue = string | number | boolean | null;

/** Precomputed, prop-validated composition node shared by every target tab. */
export type PrototypeUsageTreeNode =
  | Readonly<{ kind: 'text'; text: string }>
  | Readonly<{
      kind: 'element';
      tag: string;
      isProto: boolean;
      itemIdx: number;
      props: Readonly<Record<string, unknown>>;
      className?: string;
      children: readonly PrototypeUsageTreeNode[];
    }>;

export interface PrototypeUsageSourceRef {
  fileName: string;
  sourcePath: string;
}

export interface PrototypeUsagePageItem {
  /** Named export from `packageImport` that defines this prototype part. */
  prototypeImport: string;
  /** Component binding rendered in React app code. */
  reactExport: string;
  /** Component binding rendered in Vue app code. */
  vueExport: string;
  /** Facade symbol name exported for the WC host. */
  wcExport: string;
  /** Custom-element tag used on the WC host. */
  elementName: string;
  /** Prototype `name` identifier matched against demo trees. */
  prototypeId: string;
}

/** Locale-neutral per-page usage descriptor generated from repo and CLI facts. */
export interface PrototypeUsagePageSpec {
  key: string;
  title: string;
  family: string;
  mode: PrototypeUsageMode;
  cliComponent?: string;
  demoId?: string;
  packageImport: string;
  prototypeExport: string;
  stylePreset?: string | null;
  primarySource: PrototypeUsageSourceRef;
  extraSources: readonly PrototypeUsageSourceRef[];
  items: readonly PrototypeUsagePageItem[];
  tree: readonly PrototypeUsageTreeNode[];
}

/** Per-target real CLI facade facts and application usage files. */
export interface PrototypeUsageHostSource {
  host: PublicRuntimeId;
  targetLabel: string;
  facadeImport?: string;
  facadePath?: string;
  facadeCode?: string;
  adapterPackage: string;
  adapterFactory: string;
  targetExport: string;
  elementTag?: string;
  appFiles: readonly CodeExampleFile[];
}

/** Locale-neutral usage input shared by localized MDX pages. */
export interface PrototypeUsageDefinition {
  /** Acquisition path: published `proto-ui add`, workspace-source codegen, or direct package + Adapter. */
  mode?: PrototypeUsageMode;
  cliComponent?: string;
  cliVersion?: string;
  prototypeFileName: string;
  prototypeSourcePath: string;
  prototypeSourceHref: string;
  prototypeCode: string;
  /** Additional prototype source files shown beside the primary source in every target tab. */
  prototypeSources?: readonly Readonly<{
    fileName: string;
    sourcePath: string;
    code: string;
  }>[];
  packageImport: string;
  prototypeExport: string;
  stylePreset?: string | null;
  hosts: readonly PrototypeUsageHostSource[];
}

export interface CodeExampleProps {
  files?: CodeExamplesByHost;
  /** Supplies files, CLI/compiler commands, and host notes from one prototype spec. */
  usage?: PrototypeUsageDefinition;
  /** Commands run in a terminal, never filenames or generated shell scripts. */
  commands?: Partial<
    Record<CodeExampleHostId, Readonly<{ label: string; code: string; heading?: string }>>
  >;
  /** Explicit non-runnable entries when a custom CodeExample opts into WIP targets. */
  pendingHosts?: readonly Readonly<{ id: CodeExampleHostId; label: string; message: string }>[];
  /** Concise host-specific note shown subtly below the code block. */
  guidance?: Partial<Record<CodeExampleHostId, string>>;
  labels?: Readonly<{
    install?: string;
    compile?: string;
    usage?: string;
    copy?: string;
    pending?: string;
    files?: string;
    sourceLink?: string;
  }>;
  initialHost?: CodeExampleHostId;
  label?: string;
  layout?: 'steps' | 'browser';
  class?: string;
}
