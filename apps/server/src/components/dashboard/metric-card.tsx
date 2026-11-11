import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

export function MetricCard({
  title,
  value,
  children,
}: {
  title: string;
  value: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Card className="gap-2 border py-4 shadow-none ring-0">
      <CardHeader className="px-4">
        <CardTitle className="text-xs font-normal text-muted-foreground">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 items-center gap-2 px-4">
        <span className="min-w-0 text-2xl font-semibold tracking-tight tabular-nums">
          {value}
        </span>
        {children}
      </CardContent>
    </Card>
  );
}
