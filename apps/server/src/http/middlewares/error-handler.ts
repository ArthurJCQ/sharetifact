import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../../shared/errors.js";

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res
      .status(err.status)
      .json({ error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: "validation_error", message: err.issues.map((i) => i.message).join(", ") },
    });
    return;
  }
  req.log?.error({ err }, "Erreur non gérée");
  res.status(500).json({ error: { code: "internal_error", message: "Erreur interne" } });
};
