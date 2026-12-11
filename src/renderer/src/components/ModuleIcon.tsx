import type { ReactNode } from 'react'
import {
  Archive,
  AtSign,
  Award,
  BarChart3,
  Bell,
  Bot,
  Braces,
  CalendarClock,
  Coins,
  Contact,
  Database,
  DatabaseBackup,
  DoorOpen,
  Gamepad2,
  Heart,
  HeartCrack,
  Home,
  LayoutGrid,
  LayoutTemplate,
  ListChecks,
  Megaphone,
  MessageSquareText,
  Mic,
  Network,
  Palette,
  PhoneCall,
  Radio,
  Send,
  Server,
  Settings as SettingsIcon,
  ShieldAlert,
  SlidersHorizontal,
  Smile,
  Swords,
  Ticket,
  Trash2,
  Twitch,
  Users,
  Webhook,
  type LucideIcon
} from 'lucide-react'

const MAP: Record<string, LucideIcon> = {
  Archive,
  AtSign,
  Award,
  BarChart3,
  Bell,
  Bot,
  Braces,
  CalendarClock,
  Coins,
  Contact,
  Database,
  DatabaseBackup,
  DoorOpen,
  Gamepad2,
  Heart,
  HeartCrack,
  Home,
  LayoutGrid,
  LayoutTemplate,
  ListChecks,
  Megaphone,
  MessageSquareText,
  Mic,
  Network,
  Palette,
  PhoneCall,
  Radio,
  Send,
  Server,
  Settings: SettingsIcon,
  ShieldAlert,
  SlidersHorizontal,
  Smile,
  Swords,
  Ticket,
  Trash2,
  Twitch,
  Users,
  Webhook
}

export function ModuleIcon({
  name,
  className,
  strokeWidth = 2
}: {
  name: string
  className?: string
  strokeWidth?: number
}): ReactNode {
  const Icon = MAP[name] ?? ListChecks
  return <Icon className={className} strokeWidth={strokeWidth} />
}
