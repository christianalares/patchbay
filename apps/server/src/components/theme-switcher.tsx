import { Icon } from "./icon";
import { useTheme } from "./theme-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

const themes = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "monitor" },
] as const;

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  return (
    <Select
      value={theme}
      onValueChange={(value) => {
        if (value === "light" || value === "dark" || value === "system") {
          setTheme(value);
        }
      }}
    >
      <SelectTrigger aria-label="Color theme" className="h-9 min-w-28 bg-card">
        <SelectValue>
          <Icon
            name={
              themes.find((item) => item.value === theme)?.icon ?? "monitor"
            }
          />
          {themes.find((item) => item.value === theme)?.label}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        {themes.map((item) => {
          return (
            <SelectItem key={item.value} value={item.value} className="min-h-9">
              <Icon name={item.icon} />
              {item.label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
