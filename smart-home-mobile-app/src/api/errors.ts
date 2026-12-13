/** The server answered with an error status. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string> | undefined;
  /** Seconds from the Retry-After header (429), when present. */
  readonly retryAfter: number | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: Record<string, string>,
    retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
  }
}

/** The server could not be reached, or did not answer within the timeout. */
export class NetworkError extends Error {
  constructor(message = "Can't reach your home server. Check your connection.") {
    super(message);
    this.name = 'NetworkError';
  }
}

/** A request was made with no active server (a programming error: screens guard against it). */
export class NoServerError extends Error {
  constructor() {
    super('No server is selected.');
    this.name = 'NoServerError';
  }
}
