import { cn } from "cn";
import gmail from "../assets/providers/gmail.svg";
import calendar from "../assets/providers/google-calendar.svg";
import notion from "../assets/providers/notion.svg";
import { Icon } from "./icon";

const logos = new Map([
  ["gmail", gmail],
  ["calendar", calendar],
  ["notion", notion],
]);

export function ProviderLogo({
  providerId,
  className,
}: {
  providerId?: string | undefined;
  className?: string;
}) {
  const logo = providerId ? logos.get(providerId) : undefined;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-xl border bg-background text-muted-foreground",
        className,
      )}
    >
      {logo ? (
        <img
          src={logo}
          alt=""
          width={24}
          height={24}
          className={cn(
            "size-6 object-contain",
            providerId === "notion" && "dark:invert",
          )}
        />
      ) : (
        <Icon name="plug" className="size-5" />
      )}
    </span>
  );
}
