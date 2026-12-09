import fs from 'node:fs';

import { renderApiUsageLine, renderApiUsageMarkdown, summarizeApiUsage } from './lib/api-usage.js';

// Reports the GitHub REST requests one Verify end-to-end job made, from the log that
// packages/e2e/src/api-usage-recorder.mjs wrote: a section in the step summary, and one
// `github-api-usage ...` line in the job log that a whole run can be totalled from.
//
//   GITHUB_API_USAGE_LOG=<file> API_USAGE_JOB=<title> bun scripts/api-usage-summary.ts
//
// A missing log means the job made no recorded request, which is reported as zero rather than as an
// error: the step runs after failed cases too, and must not turn a test failure into a second one.

const logFile = process.env['GITHUB_API_USAGE_LOG'];
if (!logFile) {
  console.error('GITHUB_API_USAGE_LOG is not set; nothing to report.');
  process.exit(1);
}
const title = process.env['API_USAGE_JOB'] || 'job';

const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
const summary = summarizeApiUsage(log);

console.log(renderApiUsageLine(title, summary));

const stepSummary = process.env['GITHUB_STEP_SUMMARY'];
if (stepSummary) {
  fs.appendFileSync(stepSummary, renderApiUsageMarkdown(title, summary), 'utf8');
}
