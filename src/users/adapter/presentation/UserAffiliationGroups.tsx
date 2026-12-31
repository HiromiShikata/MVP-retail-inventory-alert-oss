import type { OrgUnit } from "../../../api/client";
import { Checkbox } from "../../../components/ui/checkbox";
import { orgUnitDisplayName } from "../../../domain/orgUnitDisplayName";

type UserAffiliationOption = { label: string; units: OrgUnit[] };
type UserAffiliationStore = { store: OrgUnit; options: UserAffiliationOption[] };

export type UserAffiliationGroupsProps = {
  orgUnits: OrgUnit[];
  selectedIds: string[];
  onToggle: (unitIds: string[], checked: boolean) => void;
};

const displayName = (unit: OrgUnit) => unit.orgUnitDisplayName ?? orgUnitDisplayName(unit);

const optionsFor = (units: OrgUnit[]): UserAffiliationOption[] => {
  const options = new Map<string, UserAffiliationOption>();
  for (const unit of units) {
    const label = displayName(unit);
    const option = options.get(label) ?? { label, units: [] };
    option.units.push(unit);
    options.set(label, option);
  }
  return [...options.values()];
};

const groupByStore = (orgUnits: OrgUnit[]) => {
  const stores = orgUnits.filter((unit) => unit.kind === "店舗");
  const storeIds = new Set(stores.map((store) => store.id));
  const storeGroups: UserAffiliationStore[] = stores.map((store) => ({
    store,
    options: optionsFor([store, ...orgUnits.filter((unit) => unit.parentId === store.id)]),
  }));
  const standalone = orgUnits.filter(
    (unit) => unit.kind !== "店舗" && !storeIds.has(unit.parentId ?? ""),
  );
  return { storeGroups, standalone: optionsFor(standalone) };
};

function UserAffiliationOptionList({ options, selectedIds, onToggle }: {
  options: UserAffiliationOption[];
  selectedIds: string[];
  onToggle: (unitIds: string[], checked: boolean) => void;
}) {
  return options.map((option) => {
    const optionIds = option.units.map((unit) => unit.id);
    return (
      <label className="flex min-w-0 items-center gap-1" key={option.label}>
        <Checkbox
          aria-label={option.label}
          checked={optionIds.every((id) => selectedIds.includes(id))}
          onChange={(event) => onToggle(optionIds, event.target.checked)}
        />
        <span className="min-w-0 whitespace-normal break-words">{option.label}</span>
      </label>
    );
  });
}

export function UserAffiliationGroups({ orgUnits, selectedIds, onToggle }: UserAffiliationGroupsProps) {
  const { storeGroups, standalone } = groupByStore(orgUnits);
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {storeGroups.map(({ store, options }) => (
        <fieldset className="min-w-0 rounded border p-2" key={store.id}>
          <legend className="px-1 text-sm font-medium">{displayName(store)}</legend>
          <div className="grid grid-cols-1 gap-y-1 text-sm">
            <UserAffiliationOptionList options={options} selectedIds={selectedIds} onToggle={onToggle} />
          </div>
        </fieldset>
      ))}
      {standalone.length > 0 && (
        <div className="col-span-1 grid grid-cols-1 gap-x-2 gap-y-1 text-sm sm:col-span-2 sm:grid-cols-2 lg:col-span-3 lg:grid-cols-3">
          <UserAffiliationOptionList options={standalone} selectedIds={selectedIds} onToggle={onToggle} />
        </div>
      )}
    </div>
  );
}
