describe('Compliance Percentage Math Logic', () => {
  const calculateCompliancePercentage = (
    compliant: number,
    partiallyCompliant: number,
    applicableTotal: number
  ): number => {
    if (applicableTotal <= 0) return 0;
    // Standard industry GRC formula: (Compliant + 0.5 * Partially Compliant) / Applicable * 100
    const weightedScore = compliant + 0.5 * partiallyCompliant;
    return Math.round((weightedScore / applicableTotal) * 100);
  };

  test('should return 100% when all applicable clauses are compliant', () => {
    const pct = calculateCompliancePercentage(10, 0, 10);
    expect(pct).toBe(100);
  });

  test('should return 0% when no clauses are compliant or partially compliant', () => {
    const pct = calculateCompliancePercentage(0, 0, 10);
    expect(pct).toBe(0);
  });

  test('should give 50% weight to partially compliant clauses', () => {
    // 5 fully compliant + 4 partially compliant out of 10 applicable => (5 + 2) / 10 = 70%
    const pct = calculateCompliancePercentage(5, 4, 10);
    expect(pct).toBe(70);
  });

  test('should handle 0 applicable clauses gracefully', () => {
    const pct = calculateCompliancePercentage(0, 0, 0);
    expect(pct).toBe(0);
  });

  test('should calculate realistic mixed framework scenario (CCoP 7 clauses)', () => {
    // 5 compliant, 1 partially, 1 non-compliant out of 7 => (5 + 0.5) / 7 = 5.5 / 7 = ~79%
    const pct = calculateCompliancePercentage(5, 1, 7);
    expect(pct).toBe(79);
  });
});
