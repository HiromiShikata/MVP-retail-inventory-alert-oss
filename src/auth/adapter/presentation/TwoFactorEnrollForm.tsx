import { useState, type FormEvent } from "react";
import { Button } from "../../../components/ui/button";
import { Card, CardContent, CardHeader } from "../../../components/ui/card";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Alert } from "../../../components/ui/alert";
import { TotpSetupDetails } from "./TotpSetupDetails";
export function TwoFactorEnrollForm({
  secret,
  otpauthUri,
  onSubmit,
  onCancel,
  errorMessage,
  submitting,
}: {
  secret: string;
  otpauthUri: string;
  onSubmit: (code: string) => void;
  onCancel: () => void;
  errorMessage: string | null;
  submitting: boolean;
}) {
  const [code, setCode] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(code);
  };
  return (
    <Card className="w-full max-w-sm overflow-hidden">
      <CardHeader className="border-b border-border px-6 py-4">
        <h1 className="text-lg font-semibold">二要素認証の登録</h1>
      </CardHeader>
      <CardContent className="p-6">
        <form onSubmit={submit} className="grid gap-4">
          <TotpSetupDetails secret={secret} otpauthUri={otpauthUri} />
          <div className="grid gap-1.5">
            <Label htmlFor="two-factor-enroll-code">認証コード</Label>
            <Input
              id="two-factor-enroll-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="one-time-code"
            />
          </div>
          {errorMessage && <Alert role="alert">{errorMessage}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" disabled={submitting}>
              登録
            </Button>
            <Button type="button" variant="secondary" onClick={onCancel}>
              戻る
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
