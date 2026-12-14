import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Envío de correo. Si SMTP_HOST está vacío solo se registra en consola (desarrollo
 * y demo). Los envíos nunca bloquean ni hacen fallar la operación de caseta.
 */
let transporter: Transporter | null | undefined;
function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return (transporter = null);
  transporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" } : undefined,
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
  });
  return transporter;
}

export interface MailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: { filename: string; content: Buffer; cid?: string; contentType?: string }[];
}

export function sendMailInBackground(input: MailInput): void {
  const t = getTransporter();
  if (!t) {
    console.info(`[correo] (SMTP no configurado) para=${input.to} asunto="${input.subject}"`);
    return;
  }
  t.sendMail({ from: process.env.SMTP_FROM ?? "SCA <no-responder@example.com>", ...input }).catch((err: unknown) => {
    console.error("[correo] no se pudo enviar:", err instanceof Error ? err.message : err);
  });
}
