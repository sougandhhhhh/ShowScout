import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CirclePlay,
  Clock,
  Film,
  Flame,
  HandHeart,
  Heart,
  Info,
  LayoutGrid,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Menu,
  Moon,
  Play,
  Search,
  Sparkles,
  Star,
  Sun,
  Tag,
  ThumbsUp,
  Ticket,
  Users,
  X,
} from 'lucide-static';

export const ICONS = {
  arrowLeft: ArrowLeft,
  arrowLeftRight: ArrowLeftRight,
  arrowRight: ArrowRight,
  arrowUpRight: ArrowUpRight,
  briefcase: Briefcase,
  calendar: Calendar,
  check: Check,
  checkCircle: CheckCircle2,
  chevronDown: ChevronDown,
  chevronRight: ChevronRight,
  clock: Clock,
  film: Film,
  flame: Flame,
  handHeart: HandHeart,
  heart: Heart,
  info: Info,
  layoutGrid: LayoutGrid,
  list: List,
  locate: LocateFixed,
  map: MapIcon,
  mapPin: MapPin,
  menu: Menu,
  moon: Moon,
  play: Play,
  playCircle: CirclePlay,
  search: Search,
  sparkles: Sparkles,
  star: Star,
  sun: Sun,
  tag: Tag,
  thumbsUp: ThumbsUp,
  ticket: Ticket,
  users: Users,
  x: X,
} as const;

export type IconName = keyof typeof ICONS;

export function getIconSvg(name: IconName, className = 'w-4 h-4'): string {
  const raw = ICONS[name];
  if (!raw) return '';
  return raw
    .replace(/width="\d+"/, '')
    .replace(/height="\d+"/, '')
    .replace('class="lucide ', `aria-hidden="true" class="${className} lucide `);
}
