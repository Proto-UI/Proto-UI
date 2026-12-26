import { expect, it } from 'vitest';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { drawerPresenceTokens as tokens } from './fixtures/drawer-presence-sources';

it('compiles the physical Drawer presence source closure into split styles', () => {
  expect(tokens.every((token) => typeof token === 'string')).toBe(true);
  // Actual a847 native failure: Root setup rejected before providing Drawer Context.
  expect(tokens).toContain('relative');
  expect(tokens).toContain('transition-[translate,width,height]');
  expect(tokens).toContain('duration-380');
  expect(tokens).toContain('ease-[cubic-bezier(0.32,0.72,0,1)]');
  expect(() => renderProtoShadowSplitStyleArtifact(tokens)).not.toThrow();
});
