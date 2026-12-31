import { Select } from "./ui/select";

type TimePointSelectProps = {
  value: string;
  choices: readonly string[];
  onChange: (value: string) => void;
};

export function TimePointSelect({
  value,
  choices,
  onChange,
}: TimePointSelectProps) {
  return (
    <Select
      aria-label="時点"
      className="w-full min-w-0 shrink-0 whitespace-nowrap md:w-auto md:min-w-[11rem]"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">最新</option>
      {choices.map((choice) => (
        <option key={choice} value={choice}>
          {choice}
        </option>
      ))}
    </Select>
  );
}
