import { calculateNextReviewDate, extractPolicyReviewMetadata } from '../src/utils/policyReviewExtraction';

describe('policy review extraction', () => {
  test('extracts annual review with an as-needed qualifier', () => {
    expect(extractPolicyReviewMetadata('Effective Date: 13 Jul 2026. This document will be reviewed every year or as needed.')).toMatchObject({
      effectiveDate: '2026-07-13', reviewCycleValue: 1, reviewCycleUnit: 'year', nextReviewDate: '2027-07-13',
    });
  });

  test('supports numbered, written, and month intervals', () => {
    expect(extractPolicyReviewMetadata('Effective From: 1 January 2026. Review Cycle: This document will be reviewed every 3 years.').nextReviewDate).toBe('2029-01-01');
    expect(extractPolicyReviewMetadata('Date Effective: 15 Mar 2026. Every five years.').nextReviewDate).toBe('2031-03-15');
    expect(extractPolicyReviewMetadata('Effective Date: 31 Aug 2026. Review Frequency: Every 6 months.').nextReviewDate).toBe('2027-02-28');
  });

  test('does not guess missing fields', () => {
    expect(extractPolicyReviewMetadata('Effective Date: 13 Jul 2026.')).toMatchObject({ reviewCycleValue: null, nextReviewDate: null });
    expect(extractPolicyReviewMetadata('This document will be reviewed every 3 years.')).toMatchObject({ effectiveDate: null, nextReviewDate: null });
  });

  test('derives the next review only from effective date and review cycle', () => {
    const result = extractPolicyReviewMetadata('Effective Date: 13 Jul 2026. Review Cycle: reviewed every 3 years. Next Review Date: 01 Jan 2030. Modified: 2035-05-20.');
    expect(result.nextReviewDate).toBe('2029-07-13');
  });

  test('uses calendar-aware month addition', () => {
    expect(calculateNextReviewDate('2026-08-31', 6, 'month')).toBe('2027-02-28');
  });
});