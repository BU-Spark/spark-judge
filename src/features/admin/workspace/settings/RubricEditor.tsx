import {
  formatRubricPercent,
  getRubricPercentTotal,
  isRubricPercentTotalValid,
  roundRubricPercent,
} from "../../../../lib/scoringWeights";
import { Badge, Button, NumberInput, inputClass } from "../../ui";
import type { CategoryDraft } from "./settingsModel";

/** Rubric categories with their percentage of the total score. */
export function RubricEditor({
  categories,
  onChange,
  disabled,
  error,
}: {
  categories: CategoryDraft[];
  onChange: (next: CategoryDraft[]) => void;
  disabled: boolean;
  error?: string;
}) {
  const total = getRubricPercentTotal(categories.filter((category) => category.name.trim()));
  const valid = isRubricPercentTotalValid(total);
  const update = (index: number, patch: Partial<CategoryDraft>) =>
    onChange(categories.map((category, i) => (i === index ? { ...category, ...patch } : category)));

  return (
    <fieldset className="admin-rubric" disabled={disabled}>
      <legend className="admin-field-label">Rubric</legend>
      <div className="admin-rubric-head" aria-hidden="true">
        <span>Category</span>
        <span>Weight</span>
        <span>Judges may skip</span>
        <span />
      </div>
      <ol className="admin-rubric-rows">
        {categories.map((category, index) => {
          const name = category.name.trim() || `category ${index + 1}`;
          return (
            <li key={index} className="admin-rubric-row">
              <input
                className={inputClass}
                aria-label={`Category ${index + 1} name`}
                value={category.name}
                placeholder="e.g. Innovation"
                onChange={(event) => update(index, { name: event.target.value })}
              />
              <div className="admin-rubric-percent">
                <NumberInput
                  aria-label={`${name} weight, percent`}
                  value={category.rubricPercent}
                  min={0}
                  max={100}
                  step={0.5}
                  onChange={(value) => update(index, { rubricPercent: roundRubricPercent(value) })}
                />
                <span aria-hidden="true">%</span>
              </div>
              <label className="admin-rubric-skip">
                <input
                  type="checkbox"
                  checked={category.optOutAllowed ?? false}
                  onChange={(event) => update(index, { optOutAllowed: event.target.checked })}
                />
                <span className="admin-rubric-skip-label">Judges may skip {name}</span>
              </label>
              <Button
                variant="ghost"
                iconOnly
                icon="trash"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(categories.filter((_, i) => i !== index))}
              />
            </li>
          );
        })}
      </ol>
      <div className="admin-row admin-rubric-foot">
        <Button
          size="sm"
          icon="plus"
          onClick={() => onChange([...categories, { name: "", weight: 0, rubricPercent: 0, optOutAllowed: false }])}
        >
          Add category
        </Button>
        <Badge tone={valid ? "success" : "warning"}>{formatRubricPercent(total)} of 100%</Badge>
      </div>
      {error && <p className="admin-field-error">{error}</p>}
    </fieldset>
  );
}
