export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: object,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
