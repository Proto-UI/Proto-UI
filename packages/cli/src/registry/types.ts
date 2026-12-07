export type ComponentFamily = 'base' | 'shadcn' | 'brutalist' | 'duostrap' | 'liquid-glass';

export interface ComponentItem {
  prototypeImport: string;
  reactExport: string;
  vueExport: string;
  wcExport: string;
  elementName: string;
}

export interface ComponentEntry {
  id: string;
  label: string;
  packageName: string;
  importPath: string;
  stylePreset: string | null;
  sourceOnly?: boolean;
  items: ComponentItem[];
  preset?: ComponentPreset;
}

export interface ComponentPreset {
  readonly kind: 'replaceable-default-part';
  readonly placement: 'direct-child';
  readonly exportName: string;
  readonly rootExport: string;
  readonly defaultPartExport: string;
  readonly defaultPartElementName: string;
  readonly inputName: string;
  readonly elementName: string;
  readonly omissionAttribute: string;
}

export interface ComponentPresetRecipe {
  readonly kind: 'replaceable-default-part';
  readonly placement: 'direct-child';
  readonly exportName: string;
  readonly rootPrototype: string;
  readonly defaultPartPrototype: string;
  readonly inputName: string;
  readonly elementName: string;
  readonly omissionAttribute: string;
}

export type ComponentPartInput =
  | string
  | {
      prototypeImport: string;
      exportBaseName?: string;
      elementName?: string;
    };
