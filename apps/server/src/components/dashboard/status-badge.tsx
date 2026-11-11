import { cn } from "cn";
import type { ReactNode } from "react";
import { Badge } from "../ui/badge";

const tones = {
  success: "border-success/25 bg-success/10 text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  danger: "border-destructive/25 bg-destructive/10 text-destructive",
  info: "border-info/25 bg-info/10 text-info",
  muted: "border-border bg-muted/40 text-muted-foreground",
} as const;

export function StatusBadge({
  children,
  tone = "success",
  dot = true,
}: {
  children: ReactNode;
  tone?: keyof typeof tones;
  dot?: boolean;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("h-5 gap-1.5 px-2 text-[11px] font-medium", tones[tone])}
    >
      {dot && <span className="size-1.5 shrink-0 rounded-full bg-current" />}
      {children}
    </Badge>
  );
}
