/**
 * The failures this action reports, one class per situation a caller can act on.
 *
 * Every message names the input of the composite action, which is the only interface a workflow
 * author sees.
 */

/** An action input is not a value this action can use, reported before anything is installed. */
export class InvalidInputError extends Error {
  constructor(
    readonly input: string,
    reason: string,
  ) {
    super(`${input}: ${reason}`);
    this.name = 'InvalidInputError';
  }
}

/** The build legs disagree on the document, or there is no document to release. */
export class DocumentError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'DocumentError';
  }
}

/** An image does not publish the document, so nothing was attached or signed. */
export class VerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VerificationError';
  }
}

/** A delegated tool failed, or printed something other than what it documents. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

/** A referrer read back by its digest is not the document attached to the image it names. */
export class ReferrerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReferrerError';
  }
}

/** The GitHub release cannot be found, or already holds other bytes under an asset name. */
export class ReleaseError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ReleaseError';
  }
}

/** The job could not mint the OIDC token cosign signs with. */
export class SigningTokenError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'SigningTokenError';
  }
}
