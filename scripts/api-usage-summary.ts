import { reportApiUsage } from './lib/api-usage.js';

// Reports the GitHub REST requests one Verify end-to-end job made, from the log that
// packages/e2e/src/api-usage-recorder.mjs wrote; see reportApiUsage for the contract.
//
//   GITHUB_API_USAGE_LOG=<file> API_USAGE_JOB=<title> bun scripts/api-usage-summary.ts

console.log(reportApiUsage(process.env));
