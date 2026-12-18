import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Users,
  ClipboardCheck,
  CalendarOff,
  MapPin,
  Settings,
  FileBarChart,
  Clock,
  Coffee,
  UserCog,
  GraduationCap,
  Wallet,
  Contact,
  CalendarDays,
  Calculator,
  FileSpreadsheet,
  Archive,
  SlidersHorizontal,
  KeyRound,
} from "lucide-react";

/** Clé des compteurs « à traiter » renvoyés par GET /api/nav-counts. */
export type NavCountKey = "overtime" | "leaves" | "missions" | "interns";

export type NavLink = {
  href: string;
  label: string;
  /** Libellé plus court pour le menu latéral (sinon `label`) */
  menuLabel?: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  countKey?: NavCountKey;
  /** Espace Paie : visible seulement avec un profil paie (ou, pour `payrollAdmin`, aux administrateurs). */
  payroll?: boolean;
  payrollAdmin?: boolean;
};

/** Ce qui décide des liens visibles : rôle de l'application et accès à l'espace Paie. */
export type NavContext = { role: string; payrollEnabled: boolean; payrollAccess: boolean };

export type NavGroup = {
  label: string;
  links: NavLink[];
};

/** Source unique du menu latéral, du fil d'Ariane et des titres de page. */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Pilotage",
    links: [
      { href: "/", label: "Tableau de bord", icon: LayoutDashboard },
      { href: "/reports", label: "Rapports", icon: FileBarChart },
    ],
  },
  {
    label: "Présences",
    links: [
      { href: "/attendance", label: "Pointages", icon: ClipboardCheck },
      { href: "/breaks", label: "Pauses", icon: Coffee },
      { href: "/overtime", label: "Heures sup", icon: Clock, countKey: "overtime" },
    ],
  },
  {
    label: "Demandes",
    links: [
      { href: "/leaves", label: "Autorisations d'absence", menuLabel: "Autorisations", icon: CalendarOff, countKey: "leaves" },
      { href: "/missions", label: "Missions", icon: MapPin, countKey: "missions" },
    ],
  },
  {
    label: "Administration",
    links: [
      { href: "/employees", label: "Employés", icon: Users },
      { href: "/interns", label: "Stagiaires", icon: GraduationCap, countKey: "interns" },
      { href: "/users", label: "Utilisateurs", icon: UserCog, adminOnly: true },
      { href: "/settings", label: "Paramètres", icon: Settings },
    ],
  },
  {
    label: "Paie",
    links: [
      { href: "/payroll", label: "Synthèse paie", icon: Wallet, payroll: true },
      { href: "/payroll/employees", label: "Dossiers salariés", icon: Contact, payroll: true },
      { href: "/payroll/attendance", label: "Présences paie", icon: CalendarDays, payroll: true },
      { href: "/payroll/periods", label: "Paie du mois", icon: Calculator, payroll: true },
      { href: "/payroll/reports", label: "États sociaux et fiscaux", menuLabel: "États", icon: FileSpreadsheet, payroll: true },
      { href: "/payroll/archives", label: "Archives paie", menuLabel: "Archives", icon: Archive, payroll: true },
      { href: "/payroll/settings", label: "Paramètres paie", icon: SlidersHorizontal, payroll: true },
      { href: "/payroll/access", label: "Accès paie", icon: KeyRound, payrollAdmin: true },
    ],
  },
];

/** Lien visible pour ce compte ? Le rôle DAF ne voit que l'espace Paie. */
export function isLinkVisible(link: NavLink, ctx: NavContext): boolean {
  if (link.payrollAdmin) return ctx.payrollEnabled && ctx.role === "ADMIN";
  if (link.payroll) return ctx.payrollEnabled && ctx.payrollAccess;
  if (ctx.role === "DAF") return false;
  return !link.adminOnly || ctx.role === "ADMIN";
}

export const NAV_LINKS: NavLink[] = NAV_GROUPS.flatMap((g) => g.links);

export function isNavLinkActive(pathname: string, href: string): boolean {
  if (href === "/" || href === "/payroll") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Lien de menu correspondant à la page courante (le plus spécifique). */
export function findNavLink(pathname: string): NavLink | undefined {
  return NAV_LINKS.filter((l) => isNavLinkActive(pathname, l.href)).sort(
    (a, b) => b.href.length - a.href.length
  )[0];
}

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administrateur",
  HR: "Ressources humaines",
  DG: "Direction générale",
  DAF: "DAF / Comptabilité",
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}
