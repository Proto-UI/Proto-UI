import type { SpecReleaseEntry } from '@proto.ui/spec-engine';
import type { SpecEntity, SpecLifecyclePlan, SpecValidationIssue } from '@proto.ui/spec-schema';

export type Locale = 'zh' | 'en';

export type SpecLocalizedText = string | { en?: string | undefined; 'zh-CN'?: string | undefined };

export type SpecWorkspaceDataset = {
  generatedAt: string;
  releases: SpecReleaseEntry[];
  versions: string[];
  latestVersion: string;
  entities: SpecEntity[];
  catalogValid: boolean;
  lifecyclePlans: Record<string, SpecLifecyclePlan | null | undefined>;
  issues: SpecValidationIssue[];
};

export type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; dataset: SpecWorkspaceDataset }
  | { status: 'error'; message: string };
