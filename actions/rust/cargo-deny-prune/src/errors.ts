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

/** The committed configuration verify mode compares against could not be read. */
export class BaseConfigError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'BaseConfigError';
  }
}

/** The configuration has no skip list to edit, or does not hold the entry cargo-deny reported where it reported it. */
export class SkipListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SkipListError';
  }
}
