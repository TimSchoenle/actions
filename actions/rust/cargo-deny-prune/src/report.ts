/**
 * Reads cargo-deny's `--format json` output down to the skip entries it reports as unnecessary.
 *
 * cargo-deny writes one JSON object per line to stderr. Only two record shapes matter here: an
 * `unnecessary-skip` diagnostic, whose first label carries the 1-based line and the crate name of the
 * entry, and the `summary` record that closes a check which actually ran.
 */
import { quoteForLog } from 'actions-util';

import { CargoDenyReportError } from './errors.js';

/** A `[bans] skip` entry cargo-deny matched to a crate with only one version in the graph. */
export interface StaleSkip {
  /** 1-based line of the entry in the configuration file. */
  readonly line: number;
  /** The crate the entry names, as cargo-deny quoted it in the label. */
  readonly crate: string;
}

interface DiagnosticLabel {
  readonly line?: unknown;
  readonly span?: unknown;
}

interface Diagnostic {
  readonly type?: unknown;
  readonly fields?: { readonly code?: unknown; readonly labels?: unknown };
}

function parseRecord(line: string): Diagnostic {
  try {
    return JSON.parse(line) as Diagnostic;
  } catch (error) {
    throw new CargoDenyReportError(`cargo-deny wrote a line that is not JSON: ${quoteForLog(line)}`, { cause: error });
  }
}

/** The span without one enclosing pair of quotes: cargo-deny keeps those of a literal string. */
function unquoted(span: string): string {
  const quote = span[0];

  return span.length >= 2 && (quote === '"' || quote === "'") && span.endsWith(quote) ? span.slice(1, -1) : span;
}

function staleSkipOf(record: Diagnostic, line: string): StaleSkip {
  const labels = record.fields?.labels;
  const label = (Array.isArray(labels) ? labels[0] : undefined) as DiagnosticLabel | undefined;

  if (typeof label?.line !== 'number' || !Number.isInteger(label.line) || typeof label.span !== 'string') {
    throw new CargoDenyReportError(
      `An unnecessary-skip diagnostic carries no line and crate label: ${quoteForLog(line)}`,
    );
  }

  return { line: label.line, crate: unquoted(label.span) };
}

/**
 * Extracts every `unnecessary-skip` diagnostic from a cargo-deny JSON report.
 *
 * @remarks
 * A report without a `summary` record means the check never ran: a configuration cargo-deny could not
 * load, or a `cargo metadata` that failed. Reading that as "nothing is stale" would leave the gate red
 * with nothing said about why, so it is an error. Non-JSON lines are skipped, because cargo can print
 * progress before cargo-deny takes over the stream.
 *
 * @throws {@link CargoDenyReportError} if a JSON line does not parse, a diagnostic has no usable
 * label, or no summary was written.
 */
export function parseStaleSkips(report: string): StaleSkip[] {
  const stale: StaleSkip[] = [];
  let summarised = false;

  for (const line of report.split(/\r?\n/)) {
    if (!line.trimStart().startsWith('{')) {
      continue;
    }

    const record = parseRecord(line);

    if (record.type === 'summary') {
      summarised = true;
    } else if (record.type === 'diagnostic' && record.fields?.code === 'unnecessary-skip') {
      stale.push(staleSkipOf(record, line));
    }
  }

  if (!summarised) {
    throw new CargoDenyReportError('cargo-deny wrote no summary, so the bans check did not run.');
  }

  return stale;
}
