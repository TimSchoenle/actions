/**
 * The failures this action reports by name, so a test can assert which one it got.
 */

/** cargo-deny did not run the check, or wrote output this action cannot read. */
export class CargoDenyReportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CargoDenyReportError';
  }
}

/** The configuration has no skip list to edit, or does not hold the entry cargo-deny reported where it reported it. */
export class SkipListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SkipListError';
  }
}
