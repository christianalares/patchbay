import { useForm } from "@tanstack/react-form";
import { useEffect, useRef } from "react";
import { Icon } from "../icon";
import {
  type ActivityFilters,
  clients,
  connections,
  filterDefaults,
  groups,
} from "../prototype/dashboard-data";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

const filters = [
  {
    name: "status",
    label: "Status",
    options: [
      { value: "all", label: "All" },
      ...["Success", "Denied"].map((label) => ({ value: label, label })),
      { value: "errors", label: "Errors" },
    ],
  },
  {
    name: "client",
    label: "Client",
    options: [
      { value: "all", label: "All clients" },
      ...clients
        .filter((client) => !client.revoked)
        .map((client) => ({ value: client.id, label: client.name })),
    ],
  },
  {
    name: "group",
    label: "Group",
    options: [
      { value: "all", label: "All groups" },
      ...groups.map((group) => ({ value: group.id, label: group.name })),
    ],
  },
  {
    name: "app",
    label: "App",
    options: [
      { value: "all", label: "All apps" },
      ...connections.map((app) => ({ value: app.id, label: app.name })),
    ],
  },
  {
    name: "period",
    label: "Last",
    options: [
      { value: "24h", label: "24 hours" },
      { value: "15m", label: "15 minutes" },
    ],
  },
] as const;

export function PrototypeActivityFilterForm({
  onChange,
}: {
  onChange: (filters: ActivityFilters) => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const form = useForm({
    defaultValues: filterDefaults,
    listeners: { onChange: ({ formApi }) => onChange(formApi.state.values) },
  });

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        !(event.target instanceof HTMLElement) ||
        event.target.closest(
          "input, textarea, select, [role=combobox], [contenteditable=true]",
        )
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  return (
    <form
      id="prototype-activity-filters"
      className="prototype-filters"
      aria-label="Filter Activity"
      onSubmit={(event) => event.preventDefault()}
    >
      <form.Field name="query">
        {(field) => {
          return (
            <div className="prototype-search">
              <Icon
                name="search"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <Input
                ref={searchRef}
                id="prototype-activity-query"
                aria-label="Filter by tool, client or code"
                placeholder="Filter by tool, client or code…"
                className="h-full border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
              />
              <kbd className="rounded border px-1 text-[10px] text-muted-foreground">
                /
              </kbd>
            </div>
          );
        }}
      </form.Field>
      {filters.map((filter) => {
        return (
          <form.Field key={filter.name} name={filter.name}>
            {(field) => {
              const selected = filter.options.find(
                (option) => option.value === field.state.value,
              );
              return (
                <Select
                  value={field.state.value}
                  onValueChange={(value) => field.handleChange(value ?? "all")}
                >
                  <SelectTrigger
                    id={`prototype-filter-${filter.name}`}
                    aria-label={filter.label}
                    className="prototype-filter-select"
                    data-unselected={
                      field.state.value === "all" && filter.name !== "status"
                    }
                    onBlur={field.handleBlur}
                  >
                    <SelectValue>
                      <span className="text-muted-foreground">
                        {filter.label}
                      </span>
                      {(field.state.value !== "all" ||
                        filter.name === "status") && (
                        <span>{selected?.label}</span>
                      )}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    {filter.options.map((option) => {
                      return (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              );
            }}
          </form.Field>
        );
      })}
      <form.Subscribe selector={(state) => state.values}>
        {(values) => {
          const changed =
            JSON.stringify(values) !== JSON.stringify(filterDefaults);
          return changed ? (
            <Button
              variant="ghost"
              className="h-8 text-xs"
              onClick={() => {
                form.reset();
                onChange(filterDefaults);
              }}
            >
              Clear
            </Button>
          ) : null;
        }}
      </form.Subscribe>
      <span className="ml-auto inline-flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground">
        <span className="prototype-live-dot" />
        Live preview
      </span>
    </form>
  );
}
