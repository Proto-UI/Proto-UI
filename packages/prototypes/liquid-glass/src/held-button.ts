// Apple's glass buttons in the iOS 26.2 simulator grow by 16 px in width while held, whatever
// their width (61 to 240 px), and by the same factor in height. Both springs are fitted to the
// frames of the layer. A long button comes back calmer; the host
// takes that spring from its table of touch, because the part does not know its width.
export const HELD_GROWTH = 16;
export const PRESS = { response: 0.26, damping: 0.62 };
export const RELEASE = { response: 0.42, damping: 0.36 };
