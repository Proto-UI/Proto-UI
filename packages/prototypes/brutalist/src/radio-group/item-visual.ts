import { tw } from '@proto.ui/core/authoring';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

// neobrutalism-components radio-group.tsx@3306a802 只改变选中圆点，保留 16px 外圈。
export const ITEM_SURFACE = tw(
  'inline-flex aspect-square size-4 shrink-0 items-center justify-center rounded-full border-2 border-border bg-transparent text-black cursor-pointer outline-none select-none transition-none'
);
export const ITEM_MOTION = tw(BRUTALIST_FLAT_MOTION_TOKENS);
