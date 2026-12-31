import { Alert } from "../../../components/ui/alert";
import { Button } from "../../../components/ui/button";
import { Card, CardContent, CardHeader } from "../../../components/ui/card";
export function RecoveryCodesPanel({
  codes,
  onDone,
  errorMessage,
}: {
  codes: string[];
  onDone: () => void;
  errorMessage?: string | null;
}) {
  return (
    <Card className="w-full max-w-sm overflow-hidden">
      <CardHeader className="border-b border-border px-6 py-4">
        <h1 className="text-lg font-semibold">リカバリーコード</h1>
      </CardHeader>
      <CardContent className="p-6">
        <div className="grid gap-4">
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
            {codes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
          {errorMessage && <Alert role="alert">{errorMessage}</Alert>}
          <Button onClick={onDone}>保存しました</Button>
        </div>
      </CardContent>
    </Card>
  );
}
