// config/mailer.js
// Sends email through Brevo (free plan: 300 emails/day) using its HTTPS API,
// which works even on servers where SMTP ports are blocked.
//
// Environment variables (set them in Coolify):
//   BREVO_API_KEY     – Brevo > Settings > SMTP & API > API keys (starts with "xkeysib-")
//   MAIL_FROM_EMAIL   – a sender you verified in Brevo > Senders, e.g. orders@twinkleweetphyn.com.ng
//   MAIL_FROM_NAME    – optional, defaults to "Twinkleweetphyn"
//   MAIL_REPLY_TO     – optional reply-to address (e.g. your Gmail / support inbox)
//
// If BREVO_API_KEY is not set, it falls back to the old SMTP account
// (EMAIL_USER / EMAIL_PASS), so email never silently stops working.
const axios = require("axios");
const nodemailer = require("nodemailer");

const FROM_NAME = process.env.MAIL_FROM_NAME || "Twinkleweetphyn";

// Plain-text version (improves inbox placement; some phones show it in previews)
function htmlToText(html) {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

async function sendViaBrevo({ to, subject, html, replyTo }) {
  const fromEmail = process.env.MAIL_FROM_EMAIL || process.env.EMAIL_USER;
  if (!fromEmail) throw new Error("MAIL_FROM_EMAIL is not set");
  const recipients = (Array.isArray(to) ? to : String(to).split(","))
    .map((e) => e.trim()).filter(Boolean).map((email) => ({ email }));

  const body = {
    sender: { name: FROM_NAME, email: fromEmail },
    to: recipients,
    subject,
    htmlContent: html,
    textContent: htmlToText(html),
  };
  const reply = replyTo || process.env.MAIL_REPLY_TO;
  if (reply) body.replyTo = { email: reply };

  const res = await axios.post("https://api.brevo.com/v3/smtp/email", body, {
    headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    timeout: 15000,
  });
  console.log(`📧 Brevo email sent to ${recipients.map((r) => r.email).join(", ")} (id ${res.data?.messageId || "?"})`);
  return res.data;
}

let smtp = null;
async function sendViaSmtp({ to, subject, html, replyTo }) {
  if (!smtp) {
    smtp = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.us.appsuite.cloud",
      port: Number(process.env.SMTP_PORT || 465),
      secure: String(process.env.SMTP_PORT || 465) === "465",
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    });
  }
  const info = await smtp.sendMail({
    from: `"${FROM_NAME}" <${process.env.MAIL_FROM_EMAIL || process.env.EMAIL_USER}>`,
    to, subject, html, text: htmlToText(html),
    replyTo: replyTo || process.env.MAIL_REPLY_TO || undefined,
  });
  console.log(`📧 SMTP email sent, Message ID: ${info.messageId}`);
  return info;
}

const sendMail = async (options) => {
  try {
    if (process.env.BREVO_API_KEY) return await sendViaBrevo(options);
    return await sendViaSmtp(options);
  } catch (error) {
    const detail = error.response?.data ? JSON.stringify(error.response.data) : error.message;
    console.error("❌ Email error:", detail);
    throw error;
  }
};

// Fire-and-forget variant: an email failure must never fail the request
// (e.g. a paid order must not show "payment failed" because email was down).
const sendMailSafe = (options) => sendMail(options).catch(() => {});

module.exports = { sendMail, sendMailSafe, htmlToText };
