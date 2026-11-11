import { useForm } from "@tanstack/react-form";
import { z } from "zod";
import {
  type AppPolicy,
  accessModes,
  connections,
  type DashboardSearch,
} from "../prototype/dashboard-data";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldLabel } from "../ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

const policySchema = z.object({
  mode: z.enum(accessModes),
  tools: z.array(z.string()),
});

export function PrototypePolicyForm({
  id,
  search,
  policy,
  onSubmit,
}: {
  id: string;
  search: DashboardSearch;
  policy: AppPolicy;
  onSubmit: (policy: AppPolicy) => void;
}) {
  const connection =
    connections.find((item) => item.id === search.app) ?? connections[0];
  const form = useForm({
    defaultValues: { mode: policy.mode, tools: policy.allowed },
    validators: { onSubmit: policySchema },
    onSubmit: ({ value }) => {
      onSubmit({
        mode: value.mode,
        allowed: value.mode === "No access" ? [] : value.tools,
        blocked:
          value.mode === "All tools"
            ? connection.tools.filter((tool) => !value.tools.includes(tool))
            : [],
      });
    },
  });
  return (
    <form
      id={id}
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="mode">
        {(field) => {
          return (
            <Field>
              <FieldLabel htmlFor={`${id}-mode`}>Access mode</FieldLabel>
              <Select
                value={field.state.value}
                onValueChange={(value) => {
                  const parsed = z.enum(accessModes).safeParse(value);
                  if (parsed.success) {
                    field.handleChange(parsed.data);
                    if (parsed.data === "All tools") {
                      form.setFieldValue("tools", [...connection.tools]);
                    } else if (parsed.data === "Read-only") {
                      form.setFieldValue("tools", [
                        ...connection.readOnlyTools,
                      ]);
                    }
                  }
                }}
              >
                <SelectTrigger
                  id={`${id}-mode`}
                  className="h-9 min-w-48"
                  onBlur={field.handleBlur}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-mode-error`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {accessModes.map((mode) => {
                    return (
                      <SelectItem key={mode} value={mode}>
                        {mode}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              <FieldError
                id={`${id}-mode-error`}
                errors={field.state.meta.errors}
              />
              <p className="text-xs text-muted-foreground">
                All tools includes future tools. Selected tools grants only your
                selections. Read-only follows established tool classifications.
              </p>
            </Field>
          );
        }}
      </form.Field>
      <form.Subscribe selector={(state) => state.values.mode}>
        {(mode) => {
          return (
            <form.Field name="tools">
              {(field) => {
                return (
                  <fieldset className="space-y-1">
                    <legend className="mb-3 text-xs font-medium">
                      {mode === "All tools"
                        ? "Enabled tools · uncheck to block"
                        : "Enabled tools"}
                    </legend>
                    {connection.tools.map((tool) => {
                      return (
                        <label
                          key={tool}
                          htmlFor={`${id}-${tool}`}
                          className="flex items-center gap-3 rounded-lg border px-4 py-3"
                        >
                          <Checkbox
                            id={`${id}-${tool}`}
                            checked={
                              mode !== "No access" &&
                              field.state.value.includes(tool)
                            }
                            disabled={
                              mode === "No access" || mode === "Read-only"
                            }
                            onCheckedChange={(checked) => {
                              field.handleChange(
                                checked
                                  ? [...field.state.value, tool]
                                  : field.state.value.filter(
                                      (value) => value !== tool,
                                    ),
                              );
                            }}
                          />
                          <span className="font-mono text-xs">{tool}</span>
                        </label>
                      );
                    })}
                    <p className="pt-2 text-xs text-muted-foreground">
                      This draft previews the policy only. No Connection or
                      Client Authorization is changed.
                    </p>
                  </fieldset>
                );
              }}
            </form.Field>
          );
        }}
      </form.Subscribe>
    </form>
  );
}
