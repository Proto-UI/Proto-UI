import { collectProtoStyleTokensFromFiles } from '../../../../cli/src/services/prototype-style-tokens';

/** Executed Root/Content/Mask/Handle recipes and their style-bearing Base hook closure. */
const DRAWER_PRESENCE_SOURCE_FILES = [
  'packages/prototypes/shadcn/src/drawer/root.proto.ts',
  'packages/prototypes/shadcn/src/drawer/content.proto.ts',
  'packages/prototypes/shadcn/src/drawer/mask.proto.ts',
  'packages/prototypes/shadcn/src/drawer/recipes.ts',
  'packages/prototypes/shadcn/src/dialog/style.ts',
  'packages/prototypes/base/src/drawer/root.proto.ts',
  'packages/prototypes/base/src/drawer/content.proto.ts',
  'packages/prototypes/base/src/drawer/overlay.proto.ts',
  'packages/prototypes/base/src/drawer/snap.ts',
  'packages/prototypes/base/src/drawer/handle.proto.ts',
  'packages/prototypes/shadcn/src/drawer/handle.proto.ts',
];

export const drawerPresenceTokens = await collectProtoStyleTokensFromFiles(
  DRAWER_PRESENCE_SOURCE_FILES
);
