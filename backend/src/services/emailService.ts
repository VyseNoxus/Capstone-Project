import { query } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { AppModule, canViewModule } from '../middleware/moduleAccess';
import { UserRole } from '../types';
import { OutgoingEmail, sendEmail, transportName, transportStatus } from './mailTransport';

/**
 * Email notifications: settings, the outbox worker and the daily reminder digest.
 *
 * Every email is queued in email_outbox and sent by a background worker (with retries), so a mail
 * server problem never breaks a save. The daily digest runs once a day at the configured time and
 * sends each person ONE email listing their items that reach a reminder point that day:
 * N days before the due date (e.g. 30, 14, 7, 1), on the due date, and while overdue on the first
 * day and then every few days (e.g. days 1, 8, 15 ...). People with nothing at a reminder point get
 * no email. While "redirect_to" is set, every email goes to that one test address instead.
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export interface BuMailbox { bu: string; email: string }
export interface EmailSettings {
  enabled: boolean;
  sender_name: string;
  grc_mailbox: string;
  redirect_to: string;
  send_time: string;
  time_zone: string;
  reminder_days: number[];
  overdue_every_days: number;
  app_url: string;
  bu_mailboxes: BuMailbox[];
}

export const DEFAULT_EMAIL_SETTINGS: EmailSettings = {
  enabled: false,
  sender_name: 'GRC Platform',
  grc_mailbox: '',
  redirect_to: '',
  send_time: '08:00',
  time_zone: 'Asia/Singapore',
  reminder_days: [30, 14, 7, 1],
  overdue_every_days: 7,
  app_url: 'http://localhost:3000',
  bu_mailboxes: [],
};

const SETTINGS_KEY = 'email_notifications';
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const fail = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

const isTimeZone = (zone: string) => {
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
};

/** Checks every field; throws a 400 with a plain message when something is wrong. */
export const parseEmailSettings = (raw: any): EmailSettings => {
  const value = { ...DEFAULT_EMAIL_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  const email = (field: string, text: unknown, optional = true) => {
    const address = String(text ?? '').trim();
    if (!address && optional) return '';
    if (!EMAIL_RE.test(address) || address.length > 254) throw fail(`${field} must be an email address.`);
    return address.toLowerCase();
  };
  const senderName = String(value.sender_name ?? '').trim();
  if (!senderName || senderName.length > 100) throw fail('The sender name must be 1 to 100 characters.');
  const sendTime = String(value.send_time ?? '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) throw fail('The send time must be HH:MM in 24-hour time, e.g. 08:00.');
  const timeZone = String(value.time_zone ?? '').trim();
  if (!isTimeZone(timeZone)) throw fail(`"${timeZone}" is not a time zone (e.g. Asia/Singapore).`);
  const days: number[] = (Array.isArray(value.reminder_days) ? value.reminder_days : []).map(Number);
  if (days.some((day: number) => !Number.isInteger(day) || day < 1 || day > 365)) throw fail('Reminder days must be whole numbers from 1 to 365.');
  const reminderDays = [...new Set(days)].sort((a, b) => b - a);
  if (reminderDays.length > 10) throw fail('Choose up to 10 reminder days.');
  const overdueEvery = Number(value.overdue_every_days);
  if (!Number.isInteger(overdueEvery) || overdueEvery < 1 || overdueEvery > 90) throw fail('Overdue reminders must repeat every 1 to 90 days.');
  const appUrl = String(value.app_url ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(appUrl)) throw fail('The app link must start with http:// or https://.');
  const buList = Array.isArray(value.bu_mailboxes) ? value.bu_mailboxes : [];
  if (buList.length > 50) throw fail('Add up to 50 business unit mailboxes.');
  const buMailboxes = buList.map((entry: any, index: number) => {
    const bu = String(entry?.bu ?? '').trim();
    if (!bu || bu.length > 100) throw fail(`Business unit mailbox ${index + 1} needs a business unit name.`);
    return { bu, email: email(`The mailbox for "${bu}"`, entry?.email, false) };
  });
  return {
    enabled: value.enabled === true,
    sender_name: senderName,
    grc_mailbox: email('The GRC team mailbox', value.grc_mailbox),
    redirect_to: email('The test address', value.redirect_to),
    send_time: sendTime,
    time_zone: timeZone,
    reminder_days: reminderDays,
    overdue_every_days: overdueEvery,
    app_url: appUrl,
    bu_mailboxes: buMailboxes,
  };
};

export const getEmailSettings = async (): Promise<EmailSettings> => {
  const row = (await query<{ value: unknown }>('SELECT value FROM app_settings WHERE key = $1', [SETTINGS_KEY])).rows[0];
  try { return parseEmailSettings(row?.value); } catch { return DEFAULT_EMAIL_SETTINGS; }
};

export const saveEmailSettings = async (raw: unknown, user?: any): Promise<EmailSettings> => {
  const settings = parseEmailSettings(raw);
  const previous = await getEmailSettings();
  await query(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, CURRENT_TIMESTAMP)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP
  `, [SETTINGS_KEY, JSON.stringify(settings), user?.userId || null]);
  await logAuditTrail({
    userId: user?.userId, userName: user?.fullName || 'System', userRole: user?.role || 'system',
    action: 'UPDATE_EMAIL_SETTINGS', module: 'settings', recordId: SETTINGS_KEY, recordName: 'Email notifications',
    previousValue: previous, newValue: settings,
  });
  return settings;
};

// ---------------------------------------------------------------------------
// Dates in the organisation's time zone
// ---------------------------------------------------------------------------
const partsIn = (zone: string, date = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
};
const dayNumber = (isoDate: string) => Date.UTC(+isoDate.slice(0, 4), +isoDate.slice(5, 7) - 1, +isoDate.slice(8, 10)) / 86_400_000;
const formatDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// ---------------------------------------------------------------------------
// Outbox
// ---------------------------------------------------------------------------
export interface QueueEmail {
  kind: 'digest' | 'test' | 'event';
  to: string[];
  cc?: string[];
  subject: string;
  html: string;
  text: string;
  dedupeKey?: string;
  createdBy?: string | null;
}

/** Queues an email. Returns its id, or null when an email with the same dedupe key was already queued. */
export const queueEmail = async (email: QueueEmail): Promise<string | null> => {
  const result = await query<{ id: string }>(`
    INSERT INTO email_outbox (kind, dedupe_key, to_addresses, cc_addresses, subject, html_body, text_body, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING id
  `, [email.kind, email.dedupeKey || null, email.to, email.cc || [], email.subject.slice(0, 255), email.html, email.text, email.createdBy || null]);
  return result.rows[0]?.id || null;
};

const MAX_ATTEMPTS = 5;
let processing = false;

/** Sends queued emails that are due; failures are retried with a growing delay, up to 5 attempts. */
export const processOutbox = async (): Promise<{ sent: number; failed: number }> => {
  if (processing) return { sent: 0, failed: 0 };
  processing = true;
  let sent = 0; let failed = 0;
  try {
    // Emails left "sending" by a crash or restart go back in the queue.
    await query(`UPDATE email_outbox SET status = 'pending' WHERE status = 'sending' AND next_attempt_at < NOW() - INTERVAL '10 minutes'`);
    const batch = (await query<any>(`
      UPDATE email_outbox SET status = 'sending', attempts = attempts + 1, next_attempt_at = NOW()
      WHERE id IN (
        SELECT id FROM email_outbox WHERE status = 'pending' AND next_attempt_at <= NOW()
        ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED
      )
      RETURNING *
    `)).rows;
    if (!batch.length) return { sent, failed };
    const settings = await getEmailSettings();
    for (const row of batch) {
      const message = deliveryFor(row, settings);
      try {
        await sendEmail(message);
        await query(`UPDATE email_outbox SET status = 'sent', sent_at = NOW(), last_error = NULL, delivered_to = $2, transport = $3 WHERE id = $1`,
          [row.id, [...message.to, ...(message.cc || [])], transportName()]);
        sent++;
      } catch (error: any) {
        const finalAttempt = row.attempts >= MAX_ATTEMPTS;
        await query(`
          UPDATE email_outbox SET status = $2, last_error = $3, transport = $4,
            next_attempt_at = NOW() + ($5 || ' minutes')::interval
          WHERE id = $1
        `, [row.id, finalAttempt ? 'failed' : 'pending', String(error?.message || error).slice(0, 1000), transportName(), String(2 ** row.attempts)]);
        failed++;
      }
    }
  } finally {
    processing = false;
  }
  return { sent, failed };
};

/** Where an email really goes: its recipients, or only the test address while redirect is on. */
const deliveryFor = (row: any, settings: EmailSettings): OutgoingEmail => {
  const to: string[] = row.to_addresses || [];
  const cc: string[] = row.cc_addresses || [];
  if (!settings.redirect_to) return { to, cc, subject: row.subject, html: row.html_body, text: row.text_body, senderName: settings.sender_name };
  const intended = [...to, ...cc.map(address => `${address} (cc)`)].join(', ');
  const banner = `<div style="background:#fef3c7;border:1px solid #f59e0b;color:#78350f;padding:10px 14px;margin:0 0 16px;font:13px Arial,sans-serif;border-radius:6px">
    <strong>Test mode.</strong> This email was meant for ${escapeHtml(intended)}. All emails go to ${escapeHtml(settings.redirect_to)} until the test address is cleared in Email Notifications.</div>`;
  return {
    to: [settings.redirect_to],
    cc: [],
    subject: `[TEST to ${to[0] || 'recipient'}] ${row.subject}`.slice(0, 255),
    html: row.html_body.replace(/(<body[^>]*>)/i, `$1${banner}`),
    text: `TEST MODE: this email was meant for ${intended}.\n\n${row.text_body}`,
    senderName: settings.sender_name,
  };
};

export const retryEmail = async (id: string) => {
  const result = await query(`UPDATE email_outbox SET status = 'pending', attempts = 0, next_attempt_at = NOW(), last_error = NULL WHERE id = $1 AND status = 'failed' RETURNING id`, [id]);
  if (!result.rowCount) throw Object.assign(new Error('Only a failed email can be retried.'), { statusCode: 409 });
};

// ---------------------------------------------------------------------------
// Email layout
// ---------------------------------------------------------------------------
export const escapeHtml = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** A plain, email-client-safe page: inline styles only, one column, a link back to the platform. */
const layout = (settings: EmailSettings, heading: string, bodyHtml: string, footer: string) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px">
<tr><td style="padding:20px 24px;border-bottom:1px solid #e2e8f0">
  <div style="font-size:12px;color:#64748b;letter-spacing:.04em;text-transform:uppercase">${escapeHtml(settings.sender_name)}</div>
  <div style="font-size:20px;font-weight:bold;margin-top:4px">${escapeHtml(heading)}</div>
</td></tr>
<tr><td style="padding:20px 24px;font-size:14px;line-height:1.5">${bodyHtml}
  <p style="margin:24px 0 0"><a href="${escapeHtml(settings.app_url)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Open GRC Platform</a></p>
</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b">${footer}</td></tr>
</table></body></html>`;

export const buildTestEmail = (settings: EmailSettings, requestedBy: string) => {
  const transport = transportStatus();
  const sentAt = new Date().toLocaleString('en-GB', { timeZone: settings.time_zone, dateStyle: 'medium', timeStyle: 'short' });
  return {
    subject: 'GRC Platform test email',
    html: layout(settings, 'Email notifications are working',
      `<p style="margin:0 0 12px">This test email was sent by ${escapeHtml(requestedBy)} on ${escapeHtml(sentAt)} (${escapeHtml(settings.time_zone)}).</p>
       <p style="margin:0">Sent through: ${escapeHtml(transport.detail)}, from ${escapeHtml(transport.sender)}.</p>`,
      'You received this because someone sent a test from Email Notifications in the GRC Platform.'),
    text: `Email notifications are working.\n\nSent by ${requestedBy} on ${sentAt} (${settings.time_zone}) through ${transport.detail}, from ${transport.sender}.\n\nOpen the GRC Platform: ${settings.app_url}`,
  };
};

// ---------------------------------------------------------------------------
// Daily digest
// ---------------------------------------------------------------------------
type DigestModule = 'governance' | 'risk' | 'compliance' | 'documents';

interface DueItem {
  module: DigestModule;
  type: string;
  code: string;
  title: string;
  due: string;               // YYYY-MM-DD
  ownerIds: string[];
  ownerTexts: string[];
  bu: string | null;
}

export interface DigestEntry extends DueItem { days: number; overdue: boolean }
export interface DigestEmailPlan { recipient: string; reason: string; overdue: number; dueSoon: number; items: DigestEntry[] }
export interface DigestPlan {
  date: string;
  settings: { reminder_days: number[]; overdue_every_days: number };
  emails: DigestEmailPlan[];
  unrouted: DigestEntry[];
  itemsIncluded: number;
}

const MODULE_LABEL: Record<DigestModule, string> = { governance: 'Governance', risk: 'Risk', compliance: 'Compliance', documents: 'Documents' };
const clean = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();
const texts = (...values: unknown[]) => values.map(clean).filter(Boolean);

/** Every open item with a due date, with whoever owns it. */
const loadDueItems = async (): Promise<DueItem[]> => {
  const iso = (column: string) => `to_char(${column}, 'YYYY-MM-DD')`;
  const [docs, findings, activities, treatments, items, exceptions, gaps, periods] = await Promise.all([
    query<any>(`SELECT document_number, title, ${iso('end_date')} AS due, owner_id, owner_name, department
      FROM documents WHERE status NOT IN ('archived', 'draft') AND end_date IS NOT NULL`),
    query<any>(`SELECT f.finding_code, f.title, ${iso('f.due_date')} AS due, f.owner_id, f.responsible_owner, f.responsible_bu, a.audit_code
      FROM audit_findings f JOIN audits a ON a.id = f.audit_id
      WHERE f.status IN ('open', 'remediation_in_progress') AND f.due_date IS NOT NULL`),
    query<any>(`SELECT name, activity_type, ${iso('due_date')} AS due, owner_id, owner
      FROM governance_activities WHERE status <> 'completed' AND due_date IS NOT NULL`),
    query<any>(`SELECT r.risk_code, r.risk_name, ${iso('t.remediation_date')} AS due, r.owner_id, r.risk_owner, r.team_department
      FROM risk_treatments t JOIN risks r ON r.id = t.risk_id
      WHERE t.status <> 'completed' AND t.remediation_date IS NOT NULL AND COALESCE(r.status, '') NOT IN ('closed', 'retired')`),
    query<any>(`SELECT item_code, title, ${iso('COALESCE(remediation_date, due_date)')} AS due, owner, person_in_charge, business_unit
      FROM risk_items WHERE status IN ('open', 'in_progress') AND COALESCE(remediation_date, due_date) IS NOT NULL`),
    query<any>(`SELECT deviation_code, title, system_name, ${iso('COALESCE(expiry_date, remediation_date)')} AS due,
        requestor_id, requestor_name, risk_owner, person_in_charge, business_unit
      FROM risk_deviations WHERE status NOT IN ('closed', 'revoked', 'expired') AND COALESCE(expiry_date, remediation_date) IS NOT NULL`),
    query<any>(`SELECT g.gap_description, ${iso('g.due_date')} AS due, g.remediation_owner, fr.clause_number, f.code AS framework_code
      FROM compliance_gaps g JOIN framework_requirements fr ON fr.id = g.requirement_id JOIN frameworks f ON f.id = fr.framework_id
      WHERE g.status IN ('open', 'in_progress') AND g.due_date IS NOT NULL`),
    query<any>(`SELECT e.name, ${iso('p.due_date')} AS due, ${iso('p.period_start')} AS period_start, ${iso('p.period_end')} AS period_end, e.owner_id, e.owner
      FROM evidence_periods p JOIN evidence e ON e.id = p.evidence_id
      WHERE p.status = 'pending' AND p.due_date IS NOT NULL AND NOT COALESCE(e.is_archived, FALSE)`),
  ]);
  const list: DueItem[] = [];
  const add = (item: DueItem) => { if (item.due) list.push(item); };
  docs.rows.forEach(r => add({ module: 'documents', type: 'Document review', code: r.document_number || 'Document', title: clean(r.title), due: r.due,
    ownerIds: texts(r.owner_id), ownerTexts: texts(r.owner_name), bu: clean(r.department) || null }));
  findings.rows.forEach(r => add({ module: 'governance', type: `Audit finding (${r.audit_code})`, code: r.finding_code, title: clean(r.title), due: r.due,
    ownerIds: texts(r.owner_id), ownerTexts: texts(r.responsible_owner), bu: clean(r.responsible_bu) || null }));
  activities.rows.forEach(r => add({ module: 'governance', type: 'Governance activity', code: clean(r.activity_type).replace(/_/g, ' '), title: clean(r.name), due: r.due,
    ownerIds: texts(r.owner_id), ownerTexts: texts(r.owner), bu: null }));
  treatments.rows.forEach(r => add({ module: 'risk', type: 'Risk treatment', code: r.risk_code, title: clean(r.risk_name), due: r.due,
    ownerIds: texts(r.owner_id), ownerTexts: texts(r.risk_owner), bu: clean(r.team_department) || null }));
  items.rows.forEach(r => add({ module: 'risk', type: 'Risk item', code: r.item_code, title: clean(r.title), due: r.due,
    ownerIds: [], ownerTexts: texts(r.owner, r.person_in_charge), bu: clean(r.business_unit) || null }));
  exceptions.rows.forEach(r => add({ module: 'risk', type: 'Risk exception', code: r.deviation_code, title: clean(r.title || r.system_name), due: r.due,
    ownerIds: texts(r.requestor_id), ownerTexts: texts(r.risk_owner, r.person_in_charge, r.requestor_name), bu: clean(r.business_unit) || null }));
  gaps.rows.forEach(r => add({ module: 'compliance', type: 'Compliance gap', code: `${r.framework_code} ${r.clause_number}`,
    title: clean(r.gap_description).slice(0, 140), due: r.due, ownerIds: [], ownerTexts: texts(r.remediation_owner), bu: null }));
  periods.rows.forEach(r => add({ module: 'compliance', type: 'Evidence due', code: clean(r.name).slice(0, 60),
    title: `Evidence for ${formatDate(r.period_start)} to ${formatDate(r.period_end)}`, due: r.due,
    ownerIds: texts(r.owner_id), ownerTexts: texts(r.owner), bu: null }));
  return list;
};

interface Person { id: string; email: string; full_name: string; role: UserRole }

/** Builds today's digest without sending anything: who gets which items, and items nobody can receive. */
export const planDigest = async (settings: EmailSettings, date?: string): Promise<DigestPlan> => {
  const today = date || partsIn(settings.time_zone).date;
  const users = (await query<Person>('SELECT id, email, full_name, role FROM users WHERE is_active')).rows;
  const byId = new Map(users.map(user => [user.id, user]));
  const byText = new Map<string, Person>();
  users.forEach(user => { byText.set(clean(user.full_name).toLowerCase(), user); byText.set(user.email.toLowerCase(), user); });
  const buMailbox = new Map(settings.bu_mailboxes.map(entry => [entry.bu.toLowerCase(), entry.email]));

  // An owner named in free text is matched by full name or email address, also inside "Name (email)".
  const personFor = (item: DueItem): Person | null => {
    for (const id of item.ownerIds) if (byId.has(id)) return byId.get(id)!;
    for (const text of item.ownerTexts) {
      const exact = byText.get(text.toLowerCase());
      if (exact) return exact;
      const address = text.match(/[^\s<>(),;]+@[^\s<>(),;]+/)?.[0];
      if (address && byText.has(address.toLowerCase())) return byText.get(address.toLowerCase())!;
    }
    return null;
  };

  const due = (await loadDueItems()).map(item => {
    const days = dayNumber(item.due) - dayNumber(today);
    return { ...item, days, overdue: days < 0 };
  }).filter(item => (item.days >= 0
    ? item.days === 0 || settings.reminder_days.includes(item.days)
    : (-item.days - 1) % settings.overdue_every_days === 0));

  const emails = new Map<string, DigestEmailPlan>();
  const unrouted: DigestEntry[] = [];
  const deliver = (address: string, reason: string, item: DigestEntry) => {
    const key = address.toLowerCase();
    const plan = emails.get(key) || { recipient: key, reason, overdue: 0, dueSoon: 0, items: [] };
    if (!plan.items.includes(item)) {
      plan.items.push(item);
      if (item.overdue) plan.overdue++; else plan.dueSoon++;
    }
    emails.set(key, plan);
  };
  for (const item of due) {
    const person = personFor(item);
    const bu = item.bu ? buMailbox.get(item.bu.toLowerCase()) : undefined;
    let routed = false;
    // An owner gets the reminder only if their role can open the item's module.
    if (person && canViewModule(person.role, item.module as AppModule)) {
      deliver(person.email, `Owner: ${person.full_name}`, item); routed = true;
    } else if (settings.grc_mailbox) {
      deliver(settings.grc_mailbox, 'GRC team mailbox (owner not matched to a user)', item); routed = true;
    }
    if (bu) { deliver(bu, `Business unit mailbox: ${item.bu}`, item); routed = true; }
    if (!routed) unrouted.push(item);
  }
  const sortItems = (list: DigestEntry[]) => list.sort((a, b) => a.days - b.days || a.code.localeCompare(b.code));
  const plans = [...emails.values()].map(plan => ({ ...plan, items: sortItems(plan.items) })).sort((a, b) => a.recipient.localeCompare(b.recipient));
  return {
    date: today,
    settings: { reminder_days: settings.reminder_days, overdue_every_days: settings.overdue_every_days },
    emails: plans,
    unrouted: sortItems(unrouted),
    itemsIncluded: due.length,
  };
};

const statusText = (item: DigestEntry) => (item.days < 0 ? `${-item.days} day${item.days === -1 ? '' : 's'} overdue`
  : item.days === 0 ? 'Due today' : `Due in ${item.days} day${item.days === 1 ? '' : 's'}`);

const digestEmail = (settings: EmailSettings, plan: DigestEmailPlan) => {
  const parts = [plan.overdue ? `${plan.overdue} overdue` : '', plan.dueSoon ? `${plan.dueSoon} due soon` : ''].filter(Boolean).join(', ');
  const section = (title: string, list: DigestEntry[], colour: string) => (list.length ? `
    <h3 style="margin:18px 0 8px;font-size:15px;color:${colour}">${escapeHtml(title)} (${list.length})</h3>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
      <tr style="background:#f8fafc;color:#475569;text-align:left">
        <th style="padding:6px 8px;border-bottom:1px solid #e2e8f0">Item</th>
        <th style="padding:6px 8px;border-bottom:1px solid #e2e8f0">Module</th>
        <th style="padding:6px 8px;border-bottom:1px solid #e2e8f0;white-space:nowrap">Due date</th>
        <th style="padding:6px 8px;border-bottom:1px solid #e2e8f0">Status</th>
      </tr>
      ${list.map(item => `<tr>
        <td style="padding:8px;border-bottom:1px solid #f1f5f9;vertical-align:top"><strong>${escapeHtml(item.code)}</strong> ${escapeHtml(item.title)}<br><span style="color:#64748b;font-size:12px">${escapeHtml(item.type)}</span></td>
        <td style="padding:8px;border-bottom:1px solid #f1f5f9;vertical-align:top">${escapeHtml(MODULE_LABEL[item.module])}</td>
        <td style="padding:8px;border-bottom:1px solid #f1f5f9;vertical-align:top;white-space:nowrap">${escapeHtml(formatDate(item.due))}</td>
        <td style="padding:8px;border-bottom:1px solid #f1f5f9;vertical-align:top;white-space:nowrap;color:${item.overdue ? '#b91c1c' : '#334155'}">${escapeHtml(statusText(item))}</td>
      </tr>`).join('')}
    </table>` : '');
  const overdue = plan.items.filter(item => item.overdue);
  const upcoming = plan.items.filter(item => !item.overdue);
  const schedule = `Reminders are sent ${settings.reminder_days.join(', ')} day(s) before an item is due, on the due date, and every ${settings.overdue_every_days} day(s) while it is overdue.`;
  const html = layout(settings, `${plan.items.length} item${plan.items.length === 1 ? '' : 's'} need${plan.items.length === 1 ? 's' : ''} your attention`,
    `<p style="margin:0">These items reach a reminder point today. Please update them in the GRC Platform.</p>
     ${section('Overdue', overdue, '#b91c1c')}${section('Due soon', upcoming, '#1d4ed8')}`,
    `${escapeHtml(plan.reason)}. ${escapeHtml(schedule)}`);
  const line = (item: DigestEntry) => `- ${item.code} ${item.title} (${item.type}, ${MODULE_LABEL[item.module]}): due ${formatDate(item.due)}, ${statusText(item).toLowerCase()}`;
  const text = [
    'These items reach a reminder point today. Please update them in the GRC Platform.',
    overdue.length ? `\nOVERDUE (${overdue.length})\n${overdue.map(line).join('\n')}` : '',
    upcoming.length ? `\nDUE SOON (${upcoming.length})\n${upcoming.map(line).join('\n')}` : '',
    `\nOpen the GRC Platform: ${settings.app_url}`,
    `\n${plan.reason}. ${schedule}`,
  ].filter(Boolean).join('\n');
  return { subject: `GRC reminders: ${parts}`, html, text };
};

/** Queues today's digest emails (at most one per person per day, even if run again). */
export const runDigest = async (triggeredBy: 'schedule' | 'manual', userId?: string | null) => {
  const settings = await getEmailSettings();
  const plan = await planDigest(settings);
  let queued = 0;
  for (const email of plan.emails) {
    const content = digestEmail(settings, email);
    const id = await queueEmail({ kind: 'digest', to: [email.recipient], dedupeKey: `digest:${plan.date}:${email.recipient}`, createdBy: userId || null, ...content });
    if (id) queued++;
  }
  await query(`
    INSERT INTO email_digest_runs (run_date, triggered_by, finished_at, emails_queued, items_included, unrouted_items)
    VALUES ($1, $2, NOW(), $3, $4, $5)
    ON CONFLICT (run_date) DO UPDATE SET finished_at = NOW(), triggered_by = EXCLUDED.triggered_by,
      emails_queued = email_digest_runs.emails_queued + EXCLUDED.emails_queued,
      items_included = EXCLUDED.items_included, unrouted_items = EXCLUDED.unrouted_items
  `, [plan.date, triggeredBy, queued, plan.itemsIncluded, plan.unrouted.length]);
  return { date: plan.date, queued, recipients: plan.emails.length, items: plan.itemsIncluded, unrouted: plan.unrouted.length };
};

// ---------------------------------------------------------------------------
// Scheduler
// ---------------------------------------------------------------------------
let timer: NodeJS.Timeout | null = null;

/** Once a day, at the send time in the organisation's time zone, if email is turned on. */
const runDigestIfDue = async () => {
  const settings = await getEmailSettings();
  if (!settings.enabled) return;
  const now = partsIn(settings.time_zone);
  if (now.time < settings.send_time) return;
  const claimed = await query(`INSERT INTO email_digest_runs (run_date) VALUES ($1) ON CONFLICT (run_date) DO NOTHING RETURNING run_date`, [now.date]);
  if (claimed.rowCount) await runDigest('schedule');
};

/** Starts the background worker: sends queued email and runs the daily digest. Checks once a minute. */
export const startEmailScheduler = () => {
  if (timer) return;
  const tick = async () => {
    try {
      await runDigestIfDue();
      await processOutbox();
    } catch (error) {
      console.error('[email] scheduler error:', error instanceof Error ? error.message : error);
    }
  };
  timer = setInterval(tick, 60_000);
  setTimeout(tick, 5_000);
};

export const stopEmailScheduler = () => { if (timer) clearInterval(timer); timer = null; };

// ---------------------------------------------------------------------------
// Admin views
// ---------------------------------------------------------------------------
export const emailOverview = async () => {
  const [settings, counts, runs] = await Promise.all([
    getEmailSettings(),
    query<{ status: string; count: string }>(`SELECT status, count(*) FROM email_outbox WHERE created_at > NOW() - INTERVAL '30 days' GROUP BY status`),
    query(`SELECT to_char(run_date, 'YYYY-MM-DD') AS run_date, started_at, finished_at, triggered_by, emails_queued, items_included, unrouted_items FROM email_digest_runs ORDER BY run_date DESC LIMIT 7`),
  ]);
  const now = partsIn(settings.time_zone);
  return {
    settings,
    transport: transportStatus(),
    now: { date: now.date, time: now.time },
    last30Days: Object.fromEntries(counts.rows.map(row => [row.status, Number(row.count)])),
    recentRuns: runs.rows,
  };
};

export const listOutbox = async (limit = 50, status?: string) => {
  const params: unknown[] = [Math.min(Math.max(Number(limit) || 50, 1), 200)];
  const where = status && ['pending', 'sending', 'sent', 'failed'].includes(status) ? (params.push(status), 'WHERE status = $2') : '';
  return (await query(`
    SELECT id, kind, to_addresses, cc_addresses, delivered_to, subject, status, attempts, last_error, transport, created_at, sent_at
    FROM email_outbox ${where} ORDER BY created_at DESC LIMIT $1
  `, params)).rows;
};

export const getOutboxEmail = async (id: string) => {
  const row = (await query(`SELECT id, kind, to_addresses, cc_addresses, delivered_to, subject, status, attempts, last_error, transport, created_at, sent_at, html_body FROM email_outbox WHERE id = $1`, [id])).rows[0];
  if (!row) throw Object.assign(new Error('Email not found.'), { statusCode: 404 });
  return row;
};
