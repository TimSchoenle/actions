/** The job summary: the document's hash, where it was published, and each image's referrer. */

/** One image and the referrer it got, if the run got that far. */
export interface SummaryRow {
  readonly image: string;
  readonly referrer: string | undefined;
}

export interface SummaryInput {
  readonly sha256: string;
  readonly releaseTag: string;
  readonly assetName: string;
  /** Whether the images and referrers were signed: false when signing was off or the run stopped first. */
  readonly signed: boolean;
  /** Whether every asset is on the release now; read only with a release tag. */
  readonly published: boolean;
  readonly rows: readonly SummaryRow[];
}

/** Escapes what Markdown table cells and inline code would otherwise read as syntax. */
function code(text: string): string {
  return `\`${text.replaceAll('`', "'").replaceAll('|', '\\|')}\``;
}

/** Renders the summary as Markdown. */
export function renderSummary(input: SummaryInput): string {
  const lines = ['### Configuration contract', '', `SHA-256 ${code(input.sha256)}`];
  if (input.releaseTag !== '') {
    lines.push(
      '',
      input.published
        ? `Published on release ${code(input.releaseTag)} as ${code(input.assetName)}.`
        : `Not published on release ${code(input.releaseTag)}: the run stopped first.`,
    );
  }
  lines.push('', `| Image | Referrer${input.signed ? ' (signed)' : ''} |`, '| --- | --- |');
  for (const row of input.rows) {
    lines.push(`| ${code(row.image)} | ${row.referrer === undefined ? 'not attached' : code(row.referrer)} |`);
  }

  return `${lines.join('\n')}\n`;
}
