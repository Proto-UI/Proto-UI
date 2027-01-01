import { expect, it } from 'vitest';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { drawerPresenceTokens as tokens } from './fixtures/drawer-presence-sources';

it('compiles the physical Drawer presence source closure into split styles', () => {
  expect(tokens.every((token) => typeof token === 'string')).toBe(true);
  // Actual a847 native failure: Root setup rejected before providing Drawer Context.
  expect(tokens).toContain('relative');
  // The host settles the layout on a spring. A transition of the same lengths would lag behind it.
  expect(tokens.filter((token) => /^transition-.*(translate|width|height)/.test(token))).toEqual(
    []
  );
  expect(() => renderProtoShadowSplitStyleArtifact(tokens)).not.toThrow();
});
