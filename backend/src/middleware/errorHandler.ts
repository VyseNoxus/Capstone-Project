import { Request, Response, NextFunction } from 'express';

export interface AppError extends Error {
  statusCode?: number;
  details?: any;
}

export const errorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const statusCode = err.statusCode || 500;
  const isClientError = statusCode >= 400 && statusCode < 500;
  const message = isClientError ? (err.message || 'Request could not be processed') : 'Internal Server Error';

  console.error(`[Error] ${req.method} ${req.originalUrl}:`, {
    statusCode,
    message,
    details: err.details,
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });

  res.status(statusCode).json({
    error: isClientError ? (err.name || 'Error') : 'Internal Server Error',
    message,
    ...(process.env.NODE_ENV === 'development' && err.details ? { details: err.details } : {})
  });
};
