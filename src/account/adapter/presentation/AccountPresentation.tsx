import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { RecoveryCodesPanel } from "../../../auth/adapter/presentation/RecoveryCodesPanel";
import { TotpSetupDetails } from "../../../auth/adapter/presentation/TotpSetupDetails";

type Status = {
  enabled: boolean;
  recoveryCodesRemaining: number;
  tenantRequired: boolean;
};
export function AccountPresentation(props: {
  status: Status;
  setup: { secret: string; otpauthUri: string } | null;
  codes: string[] | null;
  password: string;
  code: string;
  error: string | null;
  submitting: boolean;
  onPassword(value: string): void;
  onCode(value: string): void;
  onBegin(): void;
  onEnable(): void;
  onRegenerate(): void;
  onDisable(): void;
  onDone(): void;
}) {
  const {
    status,
    setup,
    codes,
    password,
    code,
    error,
    submitting,
    onPassword,
    onCode,
    onBegin,
    onEnable,
    onRegenerate,
    onDisable,
    onDone,
  } = props;
  if (codes) return <RecoveryCodesPanel codes={codes} onDone={onDone} />;
  return (
    <section className="grid max-w-xl gap-6">
      <h2 className="text-xl font-semibold">二要素認証</h2>
      {status.enabled ? (
        <>
          <p>登録済み</p>
          <p>リカバリーコード残り {status.recoveryCodesRemaining}</p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onRegenerate();
            }}
            className="grid gap-1.5"
          >
            <Label htmlFor="account-password">パスワード</Label>
            <Input
              id="account-password"
              type="password"
              value={password}
              onChange={(event) => onPassword(event.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" disabled={submitting}>
                リカバリーコードを再発行
              </Button>
              {!status.tenantRequired && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={onDisable}
                >
                  解除
                </Button>
              )}
            </div>
          </form>
        </>
      ) : setup ? (
        <>
          <TotpSetupDetails {...setup} />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onEnable();
            }}
            className="grid gap-2"
          >
            <Label htmlFor="account-code">認証コード</Label>
            <Input
              id="account-code"
              value={code}
              onChange={(event) => onCode(event.target.value)}
            />
            <Button type="submit" disabled={submitting}>
              登録
            </Button>
          </form>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onBegin();
          }}
          className="grid gap-2"
        >
          <Label htmlFor="account-password">パスワード</Label>
          <Input
            id="account-password"
            type="password"
            value={password}
            onChange={(event) => onPassword(event.target.value)}
          />
          <Button type="submit" disabled={submitting}>
            登録を始める
          </Button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
