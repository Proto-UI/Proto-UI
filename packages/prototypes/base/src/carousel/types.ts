import type { ExposeEvent, ExposeMethod, ExposeState } from '@proto.ui/core';
import type { Focusable, StateHandle } from '@proto.ui/core/authoring';
import type { asButton, ButtonExposes, ButtonProps } from '../button';

export interface CarouselRootProps {
  index?: number;
  defaultIndex?: number;
  loop?: boolean;
  disabled?: boolean;
  orientation?: 'horizontal' | 'vertical';
  direction?: 'ltr' | 'rtl';
  a11yLabel?: string;
  /** Maximum equal items in the viewport, before the minimum size is applied. */
  slidesPerView?: number;
  /** Minimum item extent in logical host pixels, capped by the viewport. */
  minSlideSize?: number;
}
export type CarouselViewportProps = Record<string, never>;
export interface CarouselSlideProps {
  /** Without it a Slide takes its place among the others. */
  index?: number;
}
export type CarouselRootExposes = {
  index: ExposeState<number>;
  slideCount: ExposeState<number>;
  visibleSlides: ExposeState<number>;
  maxIndex: ExposeState<number>;
  requestIndex: ExposeMethod<(next: number) => boolean>;
  indexChange: ExposeEvent<{ index: number }>;
};
export type CarouselViewportExposes = {
  focusVisible: ExposeState<boolean>;
  dragging: ExposeState<boolean>;
  scrolling: ExposeState<boolean>;
  scrollPosition: ExposeState<number>;
};
export type CarouselSlideExposes = {
  current: ExposeState<boolean>;
  hidden: ExposeState<boolean>;
  basis: ExposeState<number>;
  minSize: ExposeState<number>;
};
export type CarouselPreviousProps = ButtonProps;
export type CarouselPreviousExposes = ButtonExposes;
export type CarouselNextProps = CarouselPreviousProps;
export type CarouselNextExposes = CarouselPreviousExposes;
export type CarouselNavigationAsHookContract = {
  asHooks: { 'as-button': ReturnType<typeof asButton> };
};

/** The facts of a part that a skin reads. */
export type CarouselRootHookResult = { readonly slideCount: StateHandle<number> };
export type CarouselViewportHookResult = {
  readonly focusVisible: Focusable['focusVisible'];
  readonly dragging: StateHandle<boolean>;
  readonly orientation: StateHandle<'horizontal' | 'vertical'>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
};
export type CarouselSlideHookResult = {
  readonly current: StateHandle<boolean>;
  readonly hidden: StateHandle<boolean>;
  readonly label: StateHandle<string>;
  readonly basis: StateHandle<number>;
  readonly minSize: StateHandle<number>;
};
