import { BookOpen, CalendarDays, Clapperboard, Music, Palette, Sparkles, Trophy } from "lucide-react";

const ICONS = {
  "Cultural festival & fair": Sparkles,
  "Book fair": BookOpen,
  "Music festival & concert": Music,
  "Art exhibition": Palette,
  Sports: Trophy,
  Movies: Clapperboard,
};

export function eventTypeIcon(type) {
  return ICONS[type] || CalendarDays;
}

export function formatTaka(amount) {
  return amount === 0 ? "Free" : `৳${Number(amount).toLocaleString("en-US")}`;
}
