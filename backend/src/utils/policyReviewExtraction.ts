export type ReviewCycleUnit = 'month' | 'year';

export interface PolicyReviewMetadata {
  effectiveDate: string | null;
  reviewCycleText: string | null;
  reviewCycleValue: number | null;
  reviewCycleUnit: ReviewCycleUnit | null;
  nextReviewDate: string | null;
  effectiveDateDetected: boolean;
  reviewCycleDetected: boolean;
  warning?: string;
}

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
  september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

const WRITTEN_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

export function extractEffectiveDate(text: string): string | null {
  const match = text.match(/(?:effective\s+(?:date|from)|date\s+effective)\s*:?\s*([0-9]{4}-[0-9]{1,2}-[0-9]{1,2}|[0-9]{1,2}[\/-][0-9]{1,2}[\/-][0-9]{4}|[0-9]{1,2}\s+[A-Za-z]+\s+[0-9]{4})/i);
  return match ? normaliseDate(match[1]) : null;
}

export function extractReviewCycleText(text: string): string | null {
  const normalised = text.replace(/\s+/g, ' ').trim();
  const labelled = normalised.match(/(?:review\s+(?:cycle|frequency))\s*:\s*([^.!?]{1,240}[.!?]?)/i);
  if (labelled && /(review|annual|month|quarter|year|semi-annual)/i.test(labelled[1])) return labelled[1].trim();
  const sentence = normalised.match(/[^.!?]{0,120}(?:reviewed\s+(?:every\s+)?(?:[a-z0-9]+\s+)?(?:year|years|month|months)|every\s+(?:[a-z0-9]+\s+)?(?:year|years|month|months)|annually|semi-annually|quarterly|monthly)[^.!?]{0,120}[.!?]?/i);
  return sentence ? sentence[0].trim() : null;
}

export function parseReviewInterval(text: string | null): { value: number; unit: ReviewCycleUnit } | null {
  if (!text) return null;
  const valuePattern = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)';
  const every = text.match(new RegExp(`every\\s+${valuePattern}\\s+(year|years|month|months)`, 'i'));
  if (every) {
    const value = /^\d+$/.test(every[1]) ? Number(every[1]) : WRITTEN_NUMBERS[every[1].toLowerCase()];
    return value > 0 ? { value, unit: every[2].toLowerCase().startsWith('year') ? 'year' : 'month' } : null;
  }
  if (/annually|every\s+year/i.test(text)) return { value: 1, unit: 'year' };
  if (/semi-?annually/i.test(text)) return { value: 6, unit: 'month' };
  if (/quarterly/i.test(text)) return { value: 3, unit: 'month' };
  if (/monthly|every\s+month/i.test(text)) return { value: 1, unit: 'month' };
  return null;
}

export function calculateNextReviewDate(effectiveDate: string | null, value: number | null, unit: ReviewCycleUnit | null): string | null {
  if (!effectiveDate || !value || !unit) return null;
  const [year, month, day] = effectiveDate.split('-').map(Number);
  const monthOffset = unit === 'year' ? value * 12 : value;
  const targetMonthIndex = (month - 1) + monthOffset;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return toIsoDate(targetYear, targetMonth, Math.min(day, lastDay));
}

export function extractPolicyReviewMetadata(text: string): PolicyReviewMetadata {
  const effectiveDate = extractEffectiveDate(text);
  const reviewCycleText = extractReviewCycleText(text);
  const interval = parseReviewInterval(reviewCycleText);
  return {
    effectiveDate,
    reviewCycleText,
    reviewCycleValue: interval?.value || null,
    reviewCycleUnit: interval?.unit || null,
    nextReviewDate: calculateNextReviewDate(effectiveDate, interval?.value || null, interval?.unit || null),
    effectiveDateDetected: Boolean(effectiveDate),
    reviewCycleDetected: Boolean(interval),
  };
}

function normaliseDate(raw: string): string | null {
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const numeric = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  const named = raw.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  const values = iso ? [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])] : numeric ? [Number(numeric[3]), Number(numeric[2]) - 1, Number(numeric[1])] : named ? [Number(named[3]), MONTHS[named[2].toLowerCase()], Number(named[1])] : null;
  if (!values || values[1] === undefined) return null;
  const [year, month, day] = values;
  const parsed = new Date(Date.UTC(year, month, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month && parsed.getUTCDate() === day ? toIsoDate(year, month, day) : null;
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}