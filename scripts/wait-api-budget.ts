import process from 'node:process';

import { main } from './lib/api-budget.js';

// Run by every end-to-end group job with a token in .github/workflows/verify.yaml, before the token
// the cases use is minted. The step lives in ./lib/api-budget.ts, where the unit suite covers it.
if (import.meta.main) {
  await main(process.env);
}
