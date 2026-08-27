import { calculateDocumentStatus, calculateDaysRemaining } from '../src/utils/dateForecast';

describe('Document Review Forecasting Logic', () => {
  test('should return overdue if end_date is in the past', () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 2);
    const status = calculateDocumentStatus(yesterday.toISOString().split('T')[0]);
    expect(status).toBe('overdue');
  });

  test('should return due_soon if end_date is within 90 days (~3 months)', () => {
    const in30Days = new Date();
    in30Days.setDate(in30Days.getDate() + 30);
    const status = calculateDocumentStatus(in30Days.toISOString().split('T')[0]);
    expect(status).toBe('due_soon');

    const in85Days = new Date();
    in85Days.setDate(in85Days.getDate() + 85);
    const status85 = calculateDocumentStatus(in85Days.toISOString().split('T')[0]);
    expect(status85).toBe('due_soon');
  });

  test('should return active if end_date is further than 90 days', () => {
    const in6Months = new Date();
    in6Months.setDate(in6Months.getDate() + 180);
    const status = calculateDocumentStatus(in6Months.toISOString().split('T')[0]);
    expect(status).toBe('active');
  });

  test('should calculate correct days remaining', () => {
    const in10Days = new Date();
    in10Days.setDate(in10Days.getDate() + 10);
    const days = calculateDaysRemaining(in10Days.toISOString().split('T')[0]);
    expect(days).toBe(10);
  });
});
