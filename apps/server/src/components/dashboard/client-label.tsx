import { Avatar, AvatarFallback } from "../ui/avatar";

export function ClientLabel({ label }: { label: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5">
      <Avatar size="sm" className="rounded-md after:rounded-md">
        <AvatarFallback className="rounded-md bg-brand/10 text-[10px] text-brand">
          {label.slice(0, 2).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <span className="max-w-48 truncate" title={label}>
        {label}
      </span>
    </span>
  );
}
