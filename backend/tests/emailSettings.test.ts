import { DEFAULT_EMAIL_SETTINGS, escapeHtml, parseEmailSettings } from '../src/services/emailService';

describe('email notification settings', () => {
  it('fills in defaults and tidies values', () => {
    const settings = parseEmailSettings({ reminder_days: [7, 30, 7, 1], grc_mailbox: ' GRC@Example.com ', app_url: 'https://grc.example.com/' });
    expect(settings.reminder_days).toEqual([30, 7, 1]);
    expect(settings.grc_mailbox).toBe('grc@example.com');
    expect(settings.app_url).toBe('https://grc.example.com');
    expect(settings.enabled).toBe(false);
    expect(settings.time_zone).toBe(DEFAULT_EMAIL_SETTINGS.time_zone);
  });

  it.each([
    [{ send_time: '8am' }, /HH:MM/],
    [{ time_zone: 'Mars/Olympus' }, /time zone/],
    [{ reminder_days: [0] }, /1 to 365/],
    [{ overdue_every_days: 0 }, /1 to 90/],
    [{ grc_mailbox: 'not-an-email' }, /email address/],
    [{ app_url: 'javascript:alert(1)' }, /http/],
    [{ bu_mailboxes: [{ bu: 'IT', email: 'x' }] }, /email address/],
  ])('rejects %j', (value, message) => {
    expect(() => parseEmailSettings(value)).toThrow(message);
  });

  it('escapes text placed in email HTML', () => {
    expect(escapeHtml('<b>"Tom" & Jerry\'s</b>')).toBe('&lt;b&gt;&quot;Tom&quot; &amp; Jerry&#39;s&lt;/b&gt;');
  });
});
