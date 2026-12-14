export class ApiError extends Error {
  statusCode: number;
  errors: string[];
  code?: string;
  details?: unknown;

  constructor(
    statusCode: number,
    message: string,
    errors: string[] = [],
    options?: { code?: string; details?: unknown },
  ) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    if (options?.code !== undefined) {
      this.code = options.code;
    }
    if (options?.details !== undefined) {
      this.details = options.details;
    }
  }
}
