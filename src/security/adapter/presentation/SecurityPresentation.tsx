import { Switch } from "../../../components/ui/switch";
export function SecurityPresentation(props: {
  required: boolean;
  loaded: boolean;
  submitting: boolean;
  error: string | null;
  onChange(value: boolean): void;
}) {
  return (
    <section className="grid max-w-xl gap-4">
      <h2 className="text-xl font-semibold">セキュリティ</h2>
      <label className="flex items-center gap-3">
        <Switch
          role="switch"
          aria-label="二要素認証を必須にする"
          checked={props.required}
          disabled={!props.loaded || props.submitting}
          onCheckedChange={props.onChange}
        />
        二要素認証を必須にする
      </label>
      {props.error && <p role="alert">{props.error}</p>}
    </section>
  );
}
