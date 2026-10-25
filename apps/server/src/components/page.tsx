import { cn } from "cn";
import { type ComponentProps, useEffect, useRef } from "react";

export function PageContent({
  className,
  ...props
}: ComponentProps<"section">) {
  return <section className={cn("min-w-0 space-y-6", className)} {...props} />;
}

export function PageHeader(props: ComponentProps<"header">) {
  return <header className="space-y-2" {...props} />;
}

export function PageTitle(props: ComponentProps<"h1">) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      className="text-2xl font-semibold tracking-tight outline-none sm:text-3xl"
      {...props}
    />
  );
}

export function PageDescription({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      className={cn(
        "max-w-2xl text-sm leading-relaxed text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function PageFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 border-t pt-5",
        className,
      )}
      {...props}
    />
  );
}
