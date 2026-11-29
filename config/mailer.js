const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  host: "smtp.us.appsuite.cloud",
  port: 465,
  secure: true, // SSL
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const sendMail = async ({ to, subject, html }) => {
  try {
    const info = await transporter.sendMail({
      from: `"Twinkleweetphyn" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      html,
    });

    console.log(`📧 Email sent, Message ID: ${info.messageId}`);
    return info;
  } catch (error) {
    console.error("❌ Nodemailer error:", error.message);
    throw error; // don’t wrap it — let the real error bubble up
  }
};

// Fire-and-forget variant: an email failure must never fail the request
// (e.g. a paid order must not show "payment failed" because SMTP was down).
const sendMailSafe = (options) => sendMail(options).catch(() => {});

module.exports = { sendMail, sendMailSafe };