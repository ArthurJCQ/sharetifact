export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Détails lisibles renvoyés au client (erreurs de compilation…). */
    readonly details?: string[],
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const unauthorized = (message = "Authentification requise") => new AppError(401, "unauthorized", message);
export const forbidden = (message = "Accès refusé") => new AppError(403, "forbidden", message);
export const notFound = (message = "Introuvable") => new AppError(404, "not_found", message);
export const badRequest = (message: string) => new AppError(400, "bad_request", message);
export const unprocessable = (code: string, message: string, details?: string[]) =>
  new AppError(422, code, message, details);
