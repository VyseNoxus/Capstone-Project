import { ActivityFrequency, ActivityStatus } from '../types';

const recurrenceMonths: Record<Exclude<ActivityFrequency, 'ad_hoc'>, number> = {
  monthly: 1,
  quarterly: 3,
  semi_annual: 6,
  annual: 12,
};

export const calculateNextOccurrenceDate = (dueDate: string, frequency: ActivityFrequency): string | null => {
  if (frequency === 'ad_hoc') return null;

  const source = new Date(`${dueDate.slice(0, 10)}T00:00:00Z`);
  const targetMonth = source.getUTCMonth() + recurrenceMonths[frequency];
  const targetYear = source.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = targetMonth % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();

  return new Date(Date.UTC(targetYear, normalizedMonth, Math.min(source.getUTCDate(), lastDay)))
    .toISOString()
    .slice(0, 10);
};

export const deriveActivityStatus = (status: ActivityStatus, dueDate: string, today = new Date()): ActivityStatus => {
  if (status === 'completed') return 'completed';
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00Z`);
  const current = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  return due < current ? 'overdue' : status;
};