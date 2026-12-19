// Notification center: sends alert emails through one Gmail account (Nodemailer + app password).
// Without EMAIL_USER and EMAIL_APP_PASSWORD in .env, nothing is sent and the app works as before.
const nodemailer = require("nodemailer");

let transport = null;
let fakeTransport = null;

function config() {
  const port = process.env.PORT || 3000;
  return {
    user: String(process.env.EMAIL_USER || "").trim(),
    pass: String(process.env.EMAIL_APP_PASSWORD || "").replace(/\s+/g, ""),
    fromName: String(process.env.EMAIL_FROM_NAME || "ScholarBridge").trim(),
    appUrl: String(process.env.APP_URL || `http://localhost:${port}`).replace(/\/+$/, "")
  };
}

function isConfigured() {
  if (fakeTransport) return true;
  const { user, pass } = config();
  return Boolean(user && pass);
}

function getTransport() {
  if (fakeTransport) return fakeTransport;
  if (!transport) {
    const { user, pass } = config();
    transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  }
  return transport;
}

// Tests swap in an object with sendMail(message); pass null to go back to Gmail.
function setTransport(fake) {
  fakeTransport = fake;
  transport = null;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Builds the email for one notification. Only the recipient's own address is used.
function buildEmail({ to, title, message, link }) {
  const { user, fromName, appUrl } = config();
  const url = `${appUrl}${link && link.startsWith("/") ? link : "/notifications"}`;
  const settings = `${appUrl}/notifications`;
  const text = `${title}\n\n${message}\n\nOpen ScholarBridge: ${url}\n\nYou get these emails because email alerts are on. Turn them off at ${settings}`;
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#F8FAFC;font-family:Inter,Arial,sans-serif;color:#0F172A">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E2E8F0;border-radius:14px;padding:28px">
<div style="font-weight:700;font-size:18px;margin-bottom:18px">Scholar<span style="color:#2563EB">Bridge</span></div>
<h1 style="font-size:18px;margin:0 0 10px">${escapeHtml(title)}</h1>
<p style="font-size:14px;line-height:1.6;color:#475569;margin:0 0 22px">${escapeHtml(message)}</p>
<a href="${escapeHtml(url)}" style="display:inline-block;background:#2563EB;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;font-weight:600">Open in ScholarBridge</a>
<p style="font-size:12px;color:#94A3B8;margin:26px 0 0">You get these emails because email alerts are on. <a href="${escapeHtml(settings)}" style="color:#94A3B8">Change your settings</a>.</p>
</div></body></html>`;
  return {
    from: user ? `"${fromName.replace(/"/g, "")}" <${user}>` : fromName,
    to,
    subject: `ScholarBridge: ${title}`,
    text,
    html
  };
}

async function sendNotificationEmail(details) {
  if (!isConfigured() || !details.to) return false;
  await getTransport().sendMail(buildEmail(details));
  return true;
}

module.exports = { config, isConfigured, setTransport, buildEmail, sendNotificationEmail, escapeHtml };
