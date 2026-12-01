import type { Role } from "@prisma/client";
import {
  Activity,
  BarChart3,
  CalendarDays,
  Disc3,
  Image,
  LayoutDashboard,
  Megaphone,
  Settings,
  ShieldCheck,
  Trophy,
  UserCircle,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
  /** Roles that see this item. Server-side permission checks still apply. */
  roles: readonly Role[];
};

const ALL: readonly Role[] = ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"];
const ADMINS: readonly Role[] = ["SUPER_ADMIN", "TEAM_ADMIN"];

export const navItems: NavItem[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
    roles: ALL,
    description: "Team overview, upcoming fixtures and announcements.",
  },
  {
    title: "My profile",
    href: "/me",
    icon: UserCircle,
    roles: ["PLAYER"],
    description: "Your profile, attendance and statistics.",
  },
  {
    title: "Players",
    href: "/players",
    icon: Users,
    roles: ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
    description: "Roster, profiles, jersey numbers and status.",
  },
  {
    title: "Coaches",
    href: "/coaches",
    icon: UserCog,
    roles: ALL,
    description: "Coach profiles, responsibilities and assignments.",
  },
  {
    title: "Training",
    href: "/training",
    icon: CalendarDays,
    roles: ALL,
    description: "Training sessions and attendance.",
  },
  {
    title: "Matches",
    href: "/matches",
    icon: Disc3,
    roles: ALL,
    description: "Fixtures, scores, results and player stats.",
  },
  {
    title: "Tournaments",
    href: "/tournaments",
    icon: Trophy,
    roles: ALL,
    description: "Tournaments, entrants, fixtures and results.",
  },
  {
    title: "Statistics",
    href: "/stats",
    icon: Activity,
    roles: ALL,
    description:
      "Every player's numbers: points, O/D, goals, assists, blocks, hucks, skies, drops, turnovers.",
  },
  {
    title: "Analytics",
    href: "/analytics",
    icon: BarChart3,
    roles: ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
    description: "Team record and player leaderboard.",
  },
  {
    title: "Announcements",
    href: "/announcements",
    icon: Megaphone,
    roles: ALL,
    description: "Team news, training notices and match updates.",
  },
  {
    title: "Media",
    href: "/media",
    icon: Image,
    roles: ALL,
    description: "Team, match and tournament photos and videos.",
  },
  {
    title: "Users",
    href: "/users",
    icon: ShieldCheck,
    roles: ADMINS,
    description: "Accounts, roles and invitations.",
  },
  {
    title: "Settings",
    href: "/settings",
    icon: Settings,
    roles: ["SUPER_ADMIN"],
    description: "Team name, branding and time zone.",
  },
];

/** Bottom bar on mobile shows these (first four the role can see); the rest live in the drawer. */
export const mobilePrimaryHrefs = ["/dashboard", "/me", "/training", "/matches", "/players"];

/** Items a role can see; `hide` removes hrefs (e.g. /users when there is no sign-in). */
export function navForRole(role: Role, hide: readonly string[] = []) {
  return navItems.filter((i) => i.roles.includes(role) && !hide.includes(i.href));
}

export function mobileNavForRole(role: Role, hide: readonly string[] = []) {
  const visible = navForRole(role, hide);
  return mobilePrimaryHrefs
    .map((h) => visible.find((i) => i.href === h))
    .filter((i): i is NavItem => Boolean(i))
    .slice(0, 4);
}

export function findNavItem(pathname: string): NavItem | undefined {
  return navItems.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
}
