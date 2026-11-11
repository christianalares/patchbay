import {
  Activity,
  ArrowRight,
  Cable,
  Check,
  ChevronRight,
  Copy,
  Database,
  Download,
  FlaskConical,
  KeyRound,
  Landmark,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Terminal,
  Users,
} from "lucide-react";
import type { ComponentProps } from "react";

const icons = {
  plus: Plus,
  check: Check,
  chevronRight: ChevronRight,
  copy: Copy,
  download: Download,
  experiment: FlaskConical,
  sidebarClose: PanelLeftClose,
  sidebarOpen: PanelLeftOpen,
  terminal: Terminal,
  search: Search,
  bank: Landmark,
  database: Database,
  arrowRight: ArrowRight,
  key: KeyRound,
  logout: LogOut,
  shield: ShieldCheck,
  activity: Activity,
  cable: Cable,
  monitor: Monitor,
  moon: Moon,
  plug: Plug,
  settings: Settings,
  sun: Sun,
  users: Users,
};
export type IconName = keyof typeof icons;
export function Icon({
  name,
  ...props
}: { name: IconName } & ComponentProps<typeof KeyRound>) {
  const Component = icons[name];
  return <Component aria-hidden="true" {...props} />;
}
