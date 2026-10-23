import { ArrowRight, KeyRound, LogOut, Plus, ShieldCheck } from "lucide-react";
import type { ComponentProps } from "react";

const icons = {
  plus: Plus,
  arrowRight: ArrowRight,
  key: KeyRound,
  logout: LogOut,
  shield: ShieldCheck,
};
export type IconName = keyof typeof icons;
export function Icon({
  name,
  ...props
}: { name: IconName } & ComponentProps<typeof KeyRound>) {
  const Component = icons[name];
  return <Component aria-hidden="true" {...props} />;
}
