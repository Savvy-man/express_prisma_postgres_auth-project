import "dotenv/config";
import nodemailer from "nodemailer";

let messenger;

if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
  messenger = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "://gmail.com",
    port: Number(process.env.SMTP_PORT) || 465,
    secure: true,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
} else {
  // Automatically creates a free Ethereal test inbox when EMAIL_PASS is not set
  const testAccount = await nodemailer.createTestAccount();
  messenger = nodemailer.createTransport({
    host: "smtp.ethereal.email",
    port: 587,
    secure: false,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass,
    },
  });
  console.log("🧪 Using Ethereal Test Email:", testAccount.user);
}

export { messenger };
