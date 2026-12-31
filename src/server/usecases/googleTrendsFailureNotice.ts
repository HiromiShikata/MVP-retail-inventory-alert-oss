import type { MailSendResult, MailSender } from "./mailSender";
import type { GoogleTrendsFetchRepository } from "./ports";

export async function sendGoogleTrendsDailyFailureNotice(
  deps: {
    repository: Pick<GoogleTrendsFetchRepository, "listUnresolvedFailures">;
    mailSender: MailSender;
    to: string | undefined;
  },
  now: Date,
): Promise<MailSendResult | undefined> {
  const day = now.toISOString().slice(0, 10);
  const failures = await deps.repository.listUnresolvedFailures(day);
  if (failures.length === 0) return undefined;
  if (!deps.to) {
    console.error("Google Trends failure notice not sent: recipient is not configured");
    return { ok: false, reason: "not_configured" };
  }
  const result = await deps.mailSender.send({
    to: deps.to,
    subject: `[在庫アラート] Google トレンドの取得に失敗 ${day} (${failures.length} 件)`,
    text: [
      `${day} の Google トレンドの取得で、次の ${failures.length} 件が失敗しました。`,
      ...failures.map((failure) => `- ${failure.searchTerm}（${failure.failedAt}）: ${failure.reason}`),
    ].join("\n"),
  });
  if (!result.ok) console.error(`Google Trends failure notice not sent: ${result.reason}`);
  return result;
}
