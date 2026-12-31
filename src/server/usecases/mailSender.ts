export type MailMessage = {
  to: string;
  subject: string;
  text: string;
};

export type MailSendResult =
  | { ok: true }
  | { ok: false; reason: "not_configured" | "send_failed" };

export interface MailSender {
  send(message: MailMessage): Promise<MailSendResult>;
}
