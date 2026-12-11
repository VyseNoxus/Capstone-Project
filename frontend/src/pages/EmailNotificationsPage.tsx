import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Eye, Mail, Plus, RefreshCw, RotateCcw, Send, Trash2, XCircle } from 'lucide-react';
import { Modal } from '../components/common/Modal';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

/**
 * Email Notifications (administrators only): the mail connection, a test email, the daily reminder
 * digest settings, a preview of today's digest, and the log of every email sent.
 * Mail server credentials are set in the environment, never on this page.
 */
interface BuMailbox { bu: string; email: string }
interface EmailSettings {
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
interface Overview {
  settings: EmailSettings;
  transport: { transport: 'smtp' | 'graph'; sender: string; configured: boolean; missing: string[]; detail: string };
  now: { date: string; time: string };
  last30Days: Record<string, number>;
  recentRuns: Array<{ run_date: string; triggered_by: string; finished_at: string | null; emails_queued: number; items_included: number; unrouted_items: number }>;
}
interface DigestItem { module: string; type: string; code: string; title: string; due: string; days: number; overdue: boolean }
interface DigestPlan {
  date: string;
  emails: Array<{ recipient: string; reason: string; overdue: number; dueSoon: number; items: DigestItem[] }>;
  unrouted: DigestItem[];
  itemsIncluded: number;
}
interface OutboxEmail {
  id: string; kind: string; to_addresses: string[]; cc_addresses: string[]; delivered_to: string[] | null; subject: string;
  status: 'pending' | 'sending' | 'sent' | 'failed'; attempts: number; last_error: string | null; transport: string | null;
  created_at: string; sent_at: string | null; html_body?: string;
}

const fieldClass = 'bg-grc-800 border border-grc-700 rounded-lg px-2.5 py-2 text-xs text-white w-full';
const labelClass = 'block text-[11px] font-semibold uppercase tracking-wider text-grc-400 mb-1';
const cardClass = 'rounded-2xl theme-bg-card border theme-border';
const MAILPIT_URL = 'http://localhost:8025';

const statusText = (item: DigestItem) => (item.days < 0 ? `${-item.days} day${item.days === -1 ? '' : 's'} overdue`
  : item.days === 0 ? 'Due today' : `Due in ${item.days} day${item.days === 1 ? '' : 's'}`);
const STATUS_STYLE: Record<OutboxEmail['status'], string> = {
  sent: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  sending: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  failed: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
};
const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export const EmailNotificationsPage: React.FC = () => {
  const { user } = useAuth();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [draft, setDraft] = useState<EmailSettings | null>(null);
  const [reminderText, setReminderText] = useState('');
  const [outbox, setOutbox] = useState<OutboxEmail[]>([]);
  const [plan, setPlan] = useState<DigestPlan | null>(null);
  const [testTo, setTestTo] = useState(user?.email || '');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [viewing, setViewing] = useState<OutboxEmail | null>(null);

  const load = useCallback(async () => {
    try {
      const [data, log] = await Promise.all([api.getEmailOverview(), api.getEmailOutbox({ limit: 50 })]);
      setOverview(data);
      setDraft(data.settings);
      setReminderText(data.settings.reminder_days.join(', '));
      setOutbox(log.emails);
    } catch (err) {
      setMessage({ tone: 'bad', text: errorText(err, 'Email settings could not be loaded.') });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (key: string, run: () => Promise<string>) => {
    setBusy(key);
    setMessage(null);
    try {
      setMessage({ tone: 'good', text: await run() });
    } catch (err) {
      setMessage({ tone: 'bad', text: errorText(err, 'That did not work.') });
    } finally {
      setBusy(null);
    }
  };

  const save = () => act('save', async () => {
    if (!draft) return '';
    const reminder_days = reminderText.split(/[,\s]+/).filter(Boolean).map(Number);
    const result = await api.saveEmailSettings({ ...draft, reminder_days });
    setDraft(result.settings);
    setReminderText(result.settings.reminder_days.join(', '));
    await load();
    return 'Email settings saved.';
  });

  const sendTest = () => act('test', async () => {
    const result = await api.sendTestEmail(testTo.trim() || undefined);
    await load();
    const email: OutboxEmail | null = result.email;
    if (email?.status === 'sent') return `Test email sent to ${(email.delivered_to || email.to_addresses).join(', ')}.`;
    throw new Error(`The test email was not sent: ${email?.last_error || 'it is still queued'}. It will be retried automatically.`);
  });

  const preview = () => act('preview', async () => {
    const result: DigestPlan = await api.previewEmailDigest();
    setPlan(result);
    return result.emails.length
      ? `Today's digest would send ${result.emails.length} email${result.emails.length === 1 ? '' : 's'} covering ${result.itemsIncluded} item${result.itemsIncluded === 1 ? '' : 's'}.`
      : 'No items reach a reminder point today, so no digest emails would be sent.';
  });

  const runNow = () => act('run', async () => {
    const result = await api.runEmailDigest();
    await load();
    return result.queued
      ? `Sent today's digest: ${result.queued} email${result.queued === 1 ? '' : 's'}.`
      : result.recipients ? 'Everyone in today\'s digest has already been sent it today.' : 'No items reach a reminder point today, so nothing was sent.';
  });

  const openEmail = async (email: OutboxEmail) => {
    try { setViewing((await api.getOutboxEmail(email.id)).email); } catch (err) { setMessage({ tone: 'bad', text: errorText(err, 'The email could not be opened.') }); }
  };
  const retry = (email: OutboxEmail) => act(`retry-${email.id}`, async () => {
    const result = await api.retryOutboxEmail(email.id);
    await load();
    return result.email?.status === 'sent' ? 'Email sent.' : `Still not sent: ${result.email?.last_error || 'queued for retry'}.`;
  });

  if (!overview || !draft) {
    return <div className="p-8 text-sm text-grc-400">{message ? message.text : 'Loading email settings...'}</div>;
  }
  const set = <K extends keyof EmailSettings>(key: K, value: EmailSettings[K]) => setDraft({ ...draft, [key]: value });
  const { transport } = overview;
  const isMailpit = transport.transport === 'smtp' && /mailpit/i.test(transport.detail);

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-grc-700/80 pb-4">
        <div className="min-w-0">
          <h3 className="font-bold text-base text-white">Email Notifications</h3>
          <p className="text-xs text-grc-400">A daily reminder email to each owner of items that are due soon or overdue, sent from the platform's mailbox.</p>
        </div>
        <button type="button" onClick={load} className="ui-button ui-button-secondary"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
      </div>

      {message && (
        <div role={message.tone === 'bad' ? 'alert' : 'status'} className={`px-4 py-3 rounded-xl text-xs border ${message.tone === 'good' ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-200' : 'bg-rose-950/30 border-rose-800/50 text-rose-200'}`}>
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Connection and test */}
        <section className={`${cardClass} p-5 space-y-4`}>
          <h4 className="font-semibold text-white text-sm flex items-center gap-2"><Mail className="w-4 h-4 text-brand-400" /> Mail connection</h4>
          <div className="text-xs space-y-1.5">
            <p className="flex items-center gap-1.5">
              {transport.configured ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <XCircle className="w-4 h-4 text-rose-400" />}
              <span className="text-white font-semibold">{transport.detail}</span>
            </p>
            <p className="text-grc-400">Sends from <span className="text-grc-200 font-mono">{transport.sender}</span></p>
            {!transport.configured && <p className="text-rose-300">Not configured: set {transport.missing.join(', ')} in the environment.</p>}
            {isMailpit && (
              <a href={MAILPIT_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300 font-semibold">
                Open the Mailpit test inbox <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <p className="text-grc-500">Last 30 days: {['sent', 'pending', 'failed'].map(status => `${overview.last30Days[status] || 0} ${status}`).join(' · ')}</p>
          </div>
          <div className="pt-3 border-t theme-border space-y-2">
            <label className={labelClass} htmlFor="email-test-to">Send a test email to</label>
            <div className="flex gap-2">
              <input id="email-test-to" type="email" value={testTo} onChange={event => setTestTo(event.target.value)} className={fieldClass} placeholder="name@example.com" />
              <button type="button" onClick={sendTest} disabled={busy === 'test'} className="ui-button ui-button-primary shrink-0"><Send className="w-3.5 h-3.5" /> {busy === 'test' ? 'Sending...' : 'Send'}</button>
            </div>
            <p className="text-[11px] text-grc-500">The test is sent even when notifications are turned off{draft.redirect_to ? `, and goes to the test address ${draft.redirect_to}` : ''}.</p>
          </div>
        </section>

        {/* Settings */}
        <section className={`${cardClass} p-5 space-y-4 xl:col-span-2`}>
          <div className="flex items-center justify-between gap-3">
            <h4 className="font-semibold text-white text-sm">Daily reminder digest</h4>
            <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
              <input type="checkbox" checked={draft.enabled} onChange={event => set('enabled', event.target.checked)} className="w-4 h-4 accent-brand-500" />
              Email notifications on
            </label>
          </div>
          {draft.redirect_to && (
            <p className="text-xs px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> Test mode: every email goes to {draft.redirect_to} instead of its real recipients. Clear the test address to go live.
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div><label className={labelClass} htmlFor="email-send-time">Send time</label><input id="email-send-time" type="time" value={draft.send_time} onChange={event => set('send_time', event.target.value)} className={fieldClass} /></div>
            <div><label className={labelClass} htmlFor="email-tz">Time zone</label><input id="email-tz" value={draft.time_zone} onChange={event => set('time_zone', event.target.value)} className={fieldClass} placeholder="Asia/Singapore" /></div>
            <div><label className={labelClass} htmlFor="email-sender-name">Sender name</label><input id="email-sender-name" value={draft.sender_name} onChange={event => set('sender_name', event.target.value)} className={fieldClass} maxLength={100} /></div>
            <div>
              <label className={labelClass} htmlFor="email-reminder-days">Remind days before due</label>
              <input id="email-reminder-days" value={reminderText} onChange={event => setReminderText(event.target.value)} className={fieldClass} placeholder="30, 14, 7, 1" />
            </div>
            <div>
              <label className={labelClass} htmlFor="email-overdue">Overdue: remind every</label>
              <div className="flex items-center gap-2">
                <input id="email-overdue" type="number" min={1} max={90} value={draft.overdue_every_days} onChange={event => set('overdue_every_days', Number(event.target.value))} className={fieldClass} />
                <span className="text-xs text-grc-400 shrink-0">days</span>
              </div>
            </div>
            <div><label className={labelClass} htmlFor="email-app-url">Link in emails</label><input id="email-app-url" value={draft.app_url} onChange={event => set('app_url', event.target.value)} className={fieldClass} /></div>
            <div>
              <label className={labelClass} htmlFor="email-grc">GRC team mailbox</label>
              <input id="email-grc" type="email" value={draft.grc_mailbox} onChange={event => set('grc_mailbox', event.target.value)} className={fieldClass} placeholder="grc-team@yourorg.com" />
            </div>
            <div className="md:col-span-2">
              <label className={labelClass} htmlFor="email-redirect">Test address (send every email here instead)</label>
              <input id="email-redirect" type="email" value={draft.redirect_to} onChange={event => set('redirect_to', event.target.value)} className={fieldClass} placeholder="Leave empty to send to the real recipients" />
            </div>
          </div>
          <p className="text-[11px] text-grc-500">
            Each person gets one email on days when any of their items is {reminderText || '…'} day(s) from its due date, due that day, or overdue (on the first day and then every {draft.overdue_every_days} days).
            Items whose owner is not a user, or whose owner's role cannot open the module, go to the GRC team mailbox.
          </p>

          <div className="pt-3 border-t theme-border space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className={labelClass}>Business unit mailboxes (optional)</span>
              <button type="button" onClick={() => set('bu_mailboxes', [...draft.bu_mailboxes, { bu: '', email: '' }])} className="ui-button ui-button-secondary !py-1 text-xs"><Plus className="w-3.5 h-3.5" /> Add</button>
            </div>
            {draft.bu_mailboxes.length === 0 && <p className="text-[11px] text-grc-500">A business unit mailbox also receives the reminders for items of that unit (matched on "BU responsible" or business unit).</p>}
            {draft.bu_mailboxes.map((entry, index) => (
              <div key={index} className="flex gap-2">
                <input aria-label="Business unit" value={entry.bu} onChange={event => set('bu_mailboxes', draft.bu_mailboxes.map((row, i) => (i === index ? { ...row, bu: event.target.value } : row)))} className={fieldClass} placeholder="Business unit, e.g. IT Infrastructure" />
                <input aria-label="Mailbox" type="email" value={entry.email} onChange={event => set('bu_mailboxes', draft.bu_mailboxes.map((row, i) => (i === index ? { ...row, email: event.target.value } : row)))} className={fieldClass} placeholder="itinfra@yourorg.com" />
                <button type="button" aria-label="Remove" onClick={() => set('bu_mailboxes', draft.bu_mailboxes.filter((_, i) => i !== index))} className="ui-button ui-button-secondary !px-2 shrink-0"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={save} disabled={busy === 'save'} className="ui-button ui-button-primary">{busy === 'save' ? 'Saving...' : 'Save settings'}</button>
          </div>
        </section>
      </div>

      {/* Today's digest */}
      <section className={`${cardClass} p-5 space-y-4`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-semibold text-white text-sm">Today's digest ({overview.now.date})</h4>
            <p className="text-xs text-grc-400">
              {overview.settings.enabled ? `Sends automatically at ${overview.settings.send_time} ${overview.settings.time_zone} (now ${overview.now.time}).` : 'Notifications are off, so the digest does not send automatically.'}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={preview} disabled={busy === 'preview'} className="ui-button ui-button-secondary"><Eye className="w-3.5 h-3.5" /> {busy === 'preview' ? 'Checking...' : 'Preview'}</button>
            <button type="button" onClick={runNow} disabled={busy === 'run' || !overview.settings.enabled} title={overview.settings.enabled ? 'Send today\'s digest now' : 'Turn notifications on and save first'} className="ui-button ui-button-primary"><Send className="w-3.5 h-3.5" /> {busy === 'run' ? 'Sending...' : 'Send now'}</button>
          </div>
        </div>
        {plan && (
          <div className="space-y-3">
            {plan.emails.map(email => (
              <details key={email.recipient} className="rounded-xl border theme-border bg-grc-900/40">
                <summary className="px-4 py-2.5 cursor-pointer text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-white">{email.recipient}</span>
                  <span className="text-grc-400">{email.reason}</span>
                  <span className="ml-auto text-grc-300">{email.overdue ? <strong className="text-rose-300">{email.overdue} overdue</strong> : null}{email.overdue && email.dueSoon ? ' · ' : ''}{email.dueSoon ? `${email.dueSoon} due soon` : ''}</span>
                </summary>
                <ul className="px-4 pb-3 space-y-1 text-xs">
                  {email.items.map((item, index) => (
                    <li key={index} className="flex flex-wrap gap-x-2"><span className="font-mono text-brand-300">{item.code}</span><span className="text-white">{item.title}</span><span className="text-grc-500">{item.type}</span><span className={`ml-auto ${item.overdue ? 'text-rose-300' : 'text-grc-300'}`}>{statusText(item)}</span></li>
                  ))}
                </ul>
              </details>
            ))}
            {plan.unrouted.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 space-y-1">
                <p className="font-semibold">{plan.unrouted.length} item{plan.unrouted.length === 1 ? '' : 's'} would not be sent to anyone: the owner is not a user and there is no GRC team mailbox.</p>
                {plan.unrouted.slice(0, 10).map((item, index) => <p key={index}><span className="font-mono">{item.code}</span> {item.title} ({statusText(item)})</p>)}
              </div>
            )}
          </div>
        )}
        {overview.recentRuns.length > 0 && (
          <p className="text-[11px] text-grc-500">
            Recent runs: {overview.recentRuns.map(run => `${run.run_date} (${run.triggered_by}, ${run.emails_queued} sent${run.unrouted_items ? `, ${run.unrouted_items} unrouted` : ''})`).join(' · ')}
          </p>
        )}
      </section>

      {/* Delivery log */}
      <section className={`${cardClass} overflow-hidden`}>
        <div className="px-5 py-4 border-b theme-border">
          <h4 className="font-semibold text-white text-sm">Delivery log</h4>
          <p className="text-xs text-grc-400">The latest 50 emails. Failed emails are retried automatically up to 5 times.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-grc-400 border-b theme-border">
              <tr>
                <th className="px-4 py-3 font-semibold">Queued</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">To</th>
                <th className="px-4 py-3 font-semibold">Subject</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-grc-800">
              {outbox.map(email => {
                const redirected = email.delivered_to && email.delivered_to.join() !== [...email.to_addresses, ...email.cc_addresses].join();
                return (
                  <tr key={email.id} className="hover:bg-grc-800/40">
                    <td className="px-4 py-3 font-mono text-xs text-grc-400 whitespace-nowrap">{new Date(email.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3 text-xs text-grc-300 capitalize">{email.kind}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-white font-mono">{email.to_addresses.join(', ')}</div>
                      {redirected && <div className="text-amber-300">sent to {email.delivered_to!.join(', ')} (test mode)</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-white max-w-sm truncate" title={email.subject}>{email.subject}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className={`px-2 py-0.5 rounded-md border font-semibold capitalize ${STATUS_STYLE[email.status]}`}>{email.status}</span>
                      {email.last_error && <div className="mt-1 text-rose-300 max-w-xs truncate" title={email.last_error}>{email.last_error}</div>}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => openEmail(email)} className="ui-button ui-button-secondary !py-1 text-xs"><Eye className="w-3.5 h-3.5" /> View</button>
                      {email.status === 'failed' && (
                        <button type="button" onClick={() => retry(email)} disabled={busy === `retry-${email.id}`} className="ui-button ui-button-secondary !py-1 text-xs ml-2"><RotateCcw className="w-3.5 h-3.5" /> Retry</button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {outbox.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-grc-400">No emails have been sent yet. Send a test email to check the connection.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {viewing && (
        <Modal isOpen onClose={() => setViewing(null)} title={viewing.subject} subtitle={`To ${viewing.to_addresses.join(', ')} · ${viewing.status}`} maxWidth="4xl">
          {/* The email exactly as queued, rendered in a sandbox with scripts disabled. */}
          <iframe title="Email preview" sandbox="" srcDoc={viewing.html_body} className="w-full h-[70vh] rounded-lg bg-white" />
        </Modal>
      )}
    </div>
  );
};
