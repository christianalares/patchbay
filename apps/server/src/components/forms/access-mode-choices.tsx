import { inputValidators } from "../../server-fns";
import { Field, FieldLabel } from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";

const modeSchema = inputValidators.accessGroups.grant.shape.mode;
export const accessModeLabels = {
  all: "All tools",
  selected: "Selected tools",
  "read-only": "Read-only",
};

export function AccessModeChoices({
  id,
  value,
  pending,
  invalid,
  descriptionId,
  onChange,
  onBlur,
}: {
  id: string;
  value: typeof modeSchema._input;
  pending: boolean;
  invalid: boolean;
  descriptionId: string;
  onChange: (value: typeof modeSchema._input) => void;
  onBlur: () => void;
}) {
  return (
    <>
      <p id={`${id}-mode-label`} className="text-sm font-medium">
        Access mode
      </p>
      <RadioGroup
        value={value}
        disabled={pending}
        onValueChange={(value) => {
          const parsed = modeSchema.safeParse(value);
          if (parsed.success) {
            onChange(parsed.data);
          }
        }}
        onBlur={onBlur}
        aria-labelledby={`${id}-mode-label`}
        aria-invalid={invalid}
        aria-describedby={descriptionId}
        className="grid gap-3 sm:grid-cols-3"
      >
        {Object.entries(accessModeLabels).map(([value, label]) => {
          return (
            <Field
              key={value}
              orientation="horizontal"
              className="rounded-md border p-3"
            >
              <RadioGroupItem id={`${id}-mode-${value}`} value={value} />
              <FieldLabel htmlFor={`${id}-mode-${value}`}>{label}</FieldLabel>
            </Field>
          );
        })}
      </RadioGroup>
    </>
  );
}
