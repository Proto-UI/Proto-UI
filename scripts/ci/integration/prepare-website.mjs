import { execFileSync } from 'node:child_process';
import { prepareIntegrationInputs } from '../../../apps/www/scripts/mobile-prepared-inputs.mjs';

const receipt = await prepareIntegrationInputs({
  root: process.cwd(),
  receiptFile: process.env.PROTO_UI_INTEGRATION_STYLE_RECEIPT,
  expectedRevision: process.env.GITHUB_SHA,
  generate() {
    execFileSync(
      'corepack',
      ['pnpm@10.32.1', '--filter', 'apps-www', 'run', 'generate:proto-ui-style'],
      {
        stdio: 'inherit',
        timeout: 15 * 60_000,
      }
    );
  },
});
console.log(
  `Prepared ${receipt.outputs.length} website outputs in ${Math.round(receipt.preparationMs)} ms`
);
