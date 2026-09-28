import { calculateNextOccurrenceDate, deriveActivityStatus } from '../src/utils/governanceRecurrence';

describe('governance recurrence', () => {
  test('annual completion advances to the same calendar date next year', () => {
    expect(calculateNextOccurrenceDate('2026-12-31', 'annual')).toBe('2027-12-31');
  });

  test('quarterly completion advances by three calendar months', () => {
    expect(calculateNextOccurrenceDate('2026-11-30', 'quarterly')).toBe('2027-02-28');
  });

  test('monthly recurrence handles month end safely', () => {
    expect(calculateNextOccurrenceDate('2026-01-31', 'monthly')).toBe('2026-02-28');
  });

  test('ad-hoc completion has no future occurrence', () => {
    expect(calculateNextOccurrenceDate('2026-09-23', 'ad_hoc')).toBeNull();
  });

  test('incomplete past-due activities are derived as overdue', () => {
    expect(deriveActivityStatus('upcoming', '2026-09-22', new Date('2026-09-23T12:00:00Z'))).toBe('overdue');
    expect(deriveActivityStatus('completed', '2026-09-22', new Date('2026-09-23T12:00:00Z'))).toBe('completed');
  });
});