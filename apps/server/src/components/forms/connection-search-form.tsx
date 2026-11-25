import { useForm } from "@tanstack/react-form";
import { Icon } from "../icon";
import { Button } from "../ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../ui/input-group";

const defaults = { query: "", attentionOnly: false };
export function ConnectionSearchForm({
  total,
  attentionCount,
  onChange,
}: {
  total: number;
  attentionCount: number;
  onChange: (value: typeof defaults) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    listeners: { onChange: ({ formApi }) => onChange(formApi.state.values) },
  });
  return (
    <form
      className="flex flex-wrap items-center justify-between gap-3"
      onSubmit={(event) => event.preventDefault()}
    >
      <form.Field name="query">
        {(field) => {
          return (
            <InputGroup className="h-9 w-full bg-card sm:max-w-sm">
              <InputGroupAddon>
                <Icon name="search" />
              </InputGroupAddon>
              <InputGroupInput
                aria-label="Search connections"
                placeholder="Search connections or credentials…"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
              />
            </InputGroup>
          );
        }}
      </form.Field>
      <form.Field name="attentionOnly">
        {(field) => {
          return (
            <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
              <Button
                size="sm"
                variant={field.state.value ? "ghost" : "secondary"}
                aria-pressed={!field.state.value}
                onClick={() => field.handleChange(false)}
              >
                All<span className="ml-1 text-muted-foreground">{total}</span>
              </Button>
              <Button
                size="sm"
                variant={field.state.value ? "secondary" : "ghost"}
                aria-pressed={field.state.value}
                onClick={() => field.handleChange(true)}
              >
                Needs attention
                <span className="ml-1 text-muted-foreground">
                  {attentionCount}
                </span>
              </Button>
            </div>
          );
        }}
      </form.Field>
    </form>
  );
}
