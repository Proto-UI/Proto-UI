import { tw } from '@proto.ui/core/authoring';
import { BRUTALIST_ACTION_MOTION_TOKENS } from '../style';

// Track 的内边距固定，只有 Thumb 随选中状态移动。
export const TRACK_STYLE = tw(
  'peer inline-flex relative h-6 w-12 shrink-0 items-center rounded-base border-2 border-black bg-secondary-background p-0 outline-none select-none font-sans font-medium shadow-[4px_4px_0_0_#000]'
);
export const TRACK_MOTION = tw(BRUTALIST_ACTION_MOTION_TOKENS);
export const TRACK_STATIC = tw('transition-none');
export const TRACK_SMALL = tw('h-5 w-9');
