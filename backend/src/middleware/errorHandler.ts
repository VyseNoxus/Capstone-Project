import { Request, Response, NextFunction } from 'express';

export interface AppError extends Error {
  statusCode?: number;
  details?: any;
  /** PostgreSQL error fields (node-postgres). */
  code?: string;
  constraint?: string;
  column?: string;
}

const humanize = (name: string) => name.replace(/_/g, ' ').replace(/\bid\b/g, 'ID').trim();

/**
 * Turns PostgreSQL errors caused by bad input (an invalid date, an over-long value, a value a check
 * constraint rejects...) into a 400 with a readable message instead of an opaque 500. Errors that
 * point at a server fault keep their 500.
 */
export const translateDatabaseError = (err: AppError): { statusCode: number; message: string } | null => {
  const detail = String(err.message || '');
  switch (err.code) {
    case '22007': // invalid_datetime_format
    case '22008': { // datetime_field_overflow
      const value = detail.match(/"([^"]*)"/)?.[1];
      return { statusCode: 400, message: `${value ? `"${value}" is not a valid date` : 'A date is not valid'}. Use the format YYYY-MM-DD.` };
    }
    case '22P02': { // invalid_text_representation
      if (/type uuid/i.test(detail)) return { statusCode: 400, message: 'The record ID is not valid.' };
      const type = detail.match(/type (\w+)/)?.[1];
      const value = detail.match(/"([^"]*)"/)?.[1];
      return { statusCode: 400, message: `${value !== undefined ? `"${value}"` : 'A value'} is not a valid ${type === 'integer' || type === 'numeric' ? 'number' : type || 'value'}.` };
    }
    case '22001': { // string_data_right_truncation
      const limit = detail.match(/varying\((\d+)\)/)?.[1];
      return { statusCode: 400, message: `A text field is too long${limit ? ` (maximum ${limit} characters)` : ''}. Shorten it and try again.` };
    }
    case '22003': // numeric_value_out_of_range
      return { statusCode: 400, message: 'A number is out of the allowed range.' };
    case '23502': // not_null_violation
      return { statusCode: 400, message: `${err.column ? humanize(err.column).replace(/^\w/, c => c.toUpperCase()) : 'A required field'} is required.` };
    case '23514': { // check_violation, e.g. audits_audit_type_check -> "audit type"
      const field = err.constraint ? humanize(err.constraint.replace(/_check$/, '').split('_').slice(1).join('_')) : '';
      return { statusCode: 400, message: field ? `The ${field} value is not allowed.` : 'A value is not allowed.' };
    }
    case '23505': // unique_violation
      return { statusCode: 409, message: 'A record with the same ID or code already exists.' };
    case '23503': // foreign_key_violation
      return /update or delete/i.test(detail)
        ? { statusCode: 409, message: 'This record is still linked to other records and cannot be removed.' }
        : { statusCode: 400, message: 'A linked record does not exist.' };
    default:
      return null;
  }
};

/** Multer rejects files before the route runs; without this they surfaced as a 500 with no message. */
const translateUploadError = (err: AppError): { statusCode: number; message: string } | null => {
  if (err.name !== 'MulterError') return null;
  switch (err.code) {
    case 'LIMIT_FILE_SIZE': return { statusCode: 400, message: 'The file is larger than the 50 MB limit.' };
    case 'LIMIT_UNEXPECTED_FILE': return { statusCode: 400, message: 'This file type is not allowed. Upload a PDF, Word, Excel (.xlsx), CSV, text, Markdown, PNG or JPG file.' };
    default: return { statusCode: 400, message: 'The file could not be uploaded.' };
  }
};

export const errorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const translated = !err.statusCode ? (translateUploadError(err) || translateDatabaseError(err)) : null;
  const statusCode = translated?.statusCode || err.statusCode || 500;
  const isClientError = statusCode >= 400 && statusCode < 500;
  const message = translated?.message || (isClientError ? (err.message || 'Request could not be processed') : 'Internal Server Error');

  console.error(`[Error] ${req.method} ${req.originalUrl}:`, {
    statusCode,
    message,
    ...(translated ? { databaseError: err.message } : {}),
    details: err.details,
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });

  res.status(statusCode).json({
    error: isClientError ? (translated ? 'Validation Error' : (err.name || 'Error')) : 'Internal Server Error',
    message,
    ...(process.env.NODE_ENV === 'development' && err.details ? { details: err.details } : {})
  });
};
