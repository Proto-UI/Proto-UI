// Every linked Content prototype composes the same Base Tabs Content hook.
type WebsiteTabsContentProps = import('@proto.ui/prototypes-base/tabs').TabsContentProps;
type WebsiteTabsContentProjection = Readonly<{
  value: string;
  current: boolean;
  hidden: boolean;
}>;
type WebsiteTabsContentStyle = (
  projection: WebsiteTabsContentProjection
) => Partial<CSSStyleDeclaration>;
interface WebsiteTabsContent extends HTMLElement {
  get value(): string;
  set value(value: WebsiteTabsContentProps['value']);
  keepMounted: WebsiteTabsContentProps['keepMounted'];
  readonly current: boolean;
  readonly hidden: boolean;
  styleProjection: WebsiteTabsContentStyle | undefined;
  setProps(props: WebsiteTabsContentProps & { styleProjection?: WebsiteTabsContentStyle }): void;
}

declare module 'virtual:proto-ui/wc/base-tabs-content' {
  export const BaseTabsContent: new () => WebsiteTabsContent;
}

declare module 'virtual:proto-ui/wc/brutalist-tabs-content' {
  export const BrutalistTabsContent: new () => WebsiteTabsContent;
}

declare module 'virtual:proto-ui/wc/duostrap-tabs-content' {
  export const DuostrapTabsContent: new () => WebsiteTabsContent;
}

declare module 'virtual:proto-ui/wc/liquid-glass-tabs-content' {
  export const LiquidGlassTabsContent: new () => WebsiteTabsContent;
}
