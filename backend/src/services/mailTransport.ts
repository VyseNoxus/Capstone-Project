import nodemailer, { Transporter } from 'nodemailer';

/**
 * Sends one email, through Microsoft Graph or SMTP, chosen by the environment:
 *   MAIL_TRANSPORT=graph  Microsoft 365 via Graph (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_SENDER).
 *                         The app signs in as itself (client credentials) and sends as MAIL_SENDER,
 *                         a shared mailbox the Microsoft 365 admin limits the app to.
 *   MAIL_TRANSPORT=smtp   any SMTP server (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS).
 *                         In development this is Mailpit, which keeps every email in a local inbox.
 * Credentials only ever come from the environment.
 */
export interface OutgoingEmail {
  to: string[];
  cc?: string[];
  subject: string;
  html: string;
  text: string;
  senderName: string;
}

export type TransportName = 'graph' | 'smtp';

const env = (name: string) => (process.env[name] || '').trim();

export const transportName = (): TransportName => (env('MAIL_TRANSPORT').toLowerCase() === 'graph' ? 'graph' : 'smtp');
export const senderAddress = () => env('MAIL_SENDER') || 'grc-notifications@grc.local';

/** What the admin page shows about the mail connection (never the secrets themselves). */
export const transportStatus = () => {
  const name = transportName();
  if (name === 'graph') {
    const missing = ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MAIL_SENDER'].filter(key => !env(key));
    return { transport: name, sender: senderAddress(), configured: missing.length === 0, missing, detail: 'Microsoft 365 (Microsoft Graph)' };
  }
  const host = env('SMTP_HOST');
  return {
    transport: name,
    sender: senderAddress(),
    configured: Boolean(host),
    missing: host ? [] : ['SMTP_HOST'],
    detail: host === 'mailpit' ? 'Mailpit test inbox (emails are not delivered to real mailboxes)' : `SMTP server ${host || '(not set)'}`,
  };
};

// ---------------------------------------------------------------------------
// SMTP
// ---------------------------------------------------------------------------
let smtp: Transporter | null = null;
const smtpTransport = () => {
  if (!smtp) {
    smtp = nodemailer.createTransport({
      host: env('SMTP_HOST') || 'localhost',
      port: Number(env('SMTP_PORT') || 1025),
      secure: env('SMTP_SECURE') === 'true',
      auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: env('SMTP_PASS') } : undefined,
    });
  }
  return smtp;
};

const sendSmtp = async (email: OutgoingEmail) => {
  await smtpTransport().sendMail({
    from: { name: email.senderName, address: senderAddress() },
    to: email.to,
    cc: email.cc && email.cc.length ? email.cc : undefined,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
};

// ---------------------------------------------------------------------------
// Microsoft Graph
// ---------------------------------------------------------------------------
let graphToken: { value: string; expiresAt: number } | null = null;

const graphAccessToken = async (): Promise<string> => {
  if (graphToken && graphToken.expiresAt > Date.now() + 60_000) return graphToken.value;
  const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env('MS_TENANT_ID'))}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('MS_CLIENT_ID'),
      client_secret: env('MS_CLIENT_SECRET'),
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
  });
  const body: any = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    throw new Error(`Microsoft sign-in failed: ${body.error_description || body.error || response.status}`);
  }
  graphToken = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in || 3600) * 1000 };
  return graphToken.value;
};

const sendGraph = async (email: OutgoingEmail) => {
  const missing = transportStatus().missing;
  if (missing.length) throw new Error(`Microsoft Graph is not configured: set ${missing.join(', ')}.`);
  const recipients = (list: string[] = []) => list.map(address => ({ emailAddress: { address } }));
  const response = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(senderAddress())}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await graphAccessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: email.subject,
        body: { contentType: 'HTML', content: email.html },
        toRecipients: recipients(email.to),
        ccRecipients: recipients(email.cc),
        // Graph sends as the mailbox; its display name is set on the mailbox in Microsoft 365.
      },
      saveToSentItems: true,
    }),
  });
  if (!response.ok) {
    const body: any = await response.json().catch(() => ({}));
    throw new Error(`Microsoft Graph refused the email (${response.status}): ${body.error?.message || response.statusText}`);
  }
};

export const sendEmail = (email: OutgoingEmail) => (transportName() === 'graph' ? sendGraph(email) : sendSmtp(email));
