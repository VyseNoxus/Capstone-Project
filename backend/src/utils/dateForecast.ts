import { DocumentStatus } from '../types';

/**
 * Calculates deterministic document review status based on end_date (review due date).
 * - If end_date < today -> 'overdue'
 * - If end_date <= today + 90 days (~3 months) -> 'due_soon'
 * - Otherwise -> 'active'
 */
export const calculateDocumentStatus = (endDateInput?: Date | string | null): DocumentStatus => {
  if (!endDateInput) return 'draft';
  const endDate = typeof endDateInput === 'string' ? new Date(endDateInput) : endDateInput;
  const now = new Date();
  
  // Normalize to midnight UTC for fair day comparison
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const due = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate()));

  if (isNaN(due.getTime())) {
    return 'active';
  }

  // Check if overdue
  if (due.getTime() < today.getTime()) {
    return 'overdue';
  }

  // 3-month forecast window (90 days)
  const threeMonthsAhead = new Date(today);
  threeMonthsAhead.setUTCDate(threeMonthsAhead.getUTCDate() + 90);

  if (due.getTime() <= threeMonthsAhead.getTime()) {
    return 'due_soon';
  }

  return 'active';
};

export const calculateDaysRemaining = (targetDateInput?: Date | string | null): number => {
  if (!targetDateInput) return 0;
  const target = typeof targetDateInput === 'string' ? new Date(targetDateInput) : targetDateInput;
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const due = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()));

  const diffMs = due.getTime() - today.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
};
