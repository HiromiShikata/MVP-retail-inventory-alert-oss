import { renderSVG } from "uqr";
export function TotpSetupDetails({
  secret,
  otpauthUri,
}: {
  secret: string;
  otpauthUri: string;
}) {
  const qr = renderSVG(otpauthUri, { pixelSize: 4, border: 2 });
  return (
    <div className="grid gap-3">
      <img
        src={`data:image/svg+xml,${encodeURIComponent(qr)}`}
        alt="認証アプリ用QRコード"
        className="h-48 w-48"
      />
      <p className="font-mono text-sm">{secret}</p>
      <a href={otpauthUri} className="text-primary underline">
        認証アプリで開く
      </a>
    </div>
  );
}
