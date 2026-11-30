import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

/** Addresses that can never receive mail (RFC 2606 / test domains) are not sent to. */
export function reservedMailDomain(addr: string): boolean {
  const domain = addr.slice(addr.lastIndexOf('@') + 1).toLowerCase();
  if (['example.com', 'example.net', 'example.org', 'test.com', 'test.local'].includes(domain)) return true;
  return ['.test', '.example', '.invalid', '.localhost', '.local'].some((s) => domain.endsWith(s));
}

/** The same Mailcow account and settings as the app's mail (SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASSWORD / SMTP_FROM_NAME), STARTTLS on 587. */
@Injectable()
export class AdminMailService {
  private readonly log = new Logger('AdminMail');
  private transport: nodemailer.Transporter | null = null;

  private get(): nodemailer.Transporter | null {
    const pass = process.env.SMTP_PASSWORD || '';
    if (!pass) return null;
    this.transport ??= nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'mail.seoulbeauty.app',
      port: Number(process.env.SMTP_PORT || 587),
      secure: false,
      requireTLS: true,
      // our own mail server, whose certificate is not issued for the name used here
      tls: { rejectUnauthorized: false },
      auth: { user: process.env.SMTP_USER || 'admin@seoulbeauty.app', pass },
      connectionTimeout: 30_000, greetingTimeout: 30_000, socketTimeout: 30_000,
    });
    return this.transport;
  }

  async send(to: string, subject: string, html: string): Promise<boolean> {
    if (/[\r\n]/.test(to) || /[\r\n]/.test(subject) || reservedMailDomain(to)) return false;
    const t = this.get();
    if (!t) return false;
    const text = html.replace(/<(br|\/p|\/div|\/li|hr)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
    try {
      await t.sendMail({ from: { name: process.env.SMTP_FROM_NAME || 'Seoul Beauty Admin', address: process.env.SMTP_USER || 'admin@seoulbeauty.app' }, to, subject, text, html });
      return true;
    } catch (e) {
      this.log.error(`smtp send failed: ${(e as Error).message}`);
      return false;
    }
  }
}
