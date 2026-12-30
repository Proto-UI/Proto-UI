import { expect, it } from 'vitest';
import { FeedbackStyleRecorder, tw } from '@proto.ui/core';
import { mergeTwTokensV0 } from '../../core/src/spec/feedback/semantic-merge';
import {
  renderProtoStyleTokenCss,
  renderProtoShadowStyleArtifact,
  renderProtoShadowSplitStyleArtifact,
} from '../src/services/proto-style-css';
const cases = [
  ['rounded-', 'border-radius'],
  ['rounded-t-', 'border-top-left-radius'],
  ['rounded-b-', 'border-bottom-right-radius'],
] as const;
it.each(cases)(
  'closes finite bounded theme radius %s on existing CSS targets',
  (prefix, property) => {
    const token = `${prefix}[min(var(--pui-radius-4xl),24px)]`;
    const recorder = new FeedbackStyleRecorder();
    recorder.use(tw(token));
    expect(recorder.export().tokens).toEqual([token]);
    // A directional radius retains the whole-box base for its other corners.
    expect(mergeTwTokensV0([token, 'rounded-none', token]).tokens).toEqual(
      prefix === 'rounded-' ? [token] : [token, 'rounded-none']
    );
    for (const css of [
      renderProtoStyleTokenCss([token]),
      renderProtoShadowStyleArtifact([token]).cssText,
      renderProtoShadowSplitStyleArtifact([token], { rootTokens: [token], templateTokens: [] })
        .cssText,
    ]) {
      expect(css).not.toContain('Unsupported Proto UI style tokens');
      expect(css).toContain(`${property}: min(var(--pui-radius-4xl), 24px);`);
    }
  }
);
it('draws a continuous corner in a larger box only where the browser has the shape', () => {
  const css = renderProtoStyleTokenCss(['rounded-continuous-[34px]']);
  const plain = css.indexOf('border-radius: 34px;');
  expect(plain).toBeGreaterThan(-1);
  expect(
    css.indexOf(
      'border-radius: if(supports(corner-shape: superellipse(1.55)): 46.58px; else: 34px);'
    )
  ).toBeGreaterThan(plain);
  expect(css).toContain('corner-shape: superellipse(1.55);');
});
it.each([
  'rounded-continuous-[34em]',
  'rounded-[min(var(--pui-radius-4xl),25px)]',
  'rounded-l-[min(var(--pui-radius-4xl),24px)]',
  'rounded-t-[min(var(--pui-radius-3xl),24px)]',
])('does not guess unsupported radius %s', (token) => {
  for (const css of [
    renderProtoStyleTokenCss([token]),
    renderProtoShadowStyleArtifact([token]).cssText,
    renderProtoShadowSplitStyleArtifact([token]).cssText,
  ])
    expect(css).toContain(`* - ${token}`);
});
