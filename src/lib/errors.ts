export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 500, code = "INTERNAL_ERROR") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export function errorResponse(err: unknown): {
  message: string;
  status: number;
  code: string;
} {
  if (err instanceof AppError) {
    return { message: err.message, status: err.status, code: err.code };
  }
  return {
    message: err instanceof Error ? err.message : "Unexpected error",
    status: 500,
    code: "INTERNAL_ERROR",
  };
}
