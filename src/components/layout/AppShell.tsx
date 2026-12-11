"use client";

import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { BarChart3, Briefcase, ClipboardList, LayoutGrid, Package, Receipt, Settings, Tags, Truck, type LucideIcon } from "lucide-react";
import type { UserRole } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { useOptionalData } from "@/contexts/DataContext";
import { cn } from "@/lib/utils";
import UserRoleSwitcher from "@/components/auth/UserRoleSwitcher";

type NavItem = { href: string; label: string; short?: string; icon: LucideIcon; roles: UserRole[]; tab?: string };

const STAFF: UserRole[] = ["Patron", "Magasin", "Dépôt", "Caucri"];

/** Sections du tableau de bord : barre basse sur téléphone, haut de la barre latérale sur ordinateur. */
const SECTIONS: NavItem[] = [
  { href: "/?tab=products", tab: "products", label: "Produits", icon: Package, roles: STAFF },
  { href: "/?tab=orders", tab: "orders", label: "Commandes", icon: ClipboardList, roles: STAFF },
  { href: "/?tab=reception", tab: "reception", label: "Réception", icon: Truck, roles: ["Patron", "Dépôt", "Caucri"] },
  { href: "/?tab=management", tab: "management", label: "Gestion", icon: LayoutGrid, roles: ["Patron"] },
];

/** Espaces d'administration (menu du compte sur téléphone). */
const ADMIN: NavItem[] = [
  { href: "/billing", label: "Facturation", icon: Receipt, roles: ["Patron"] },
  { href: "/reports", label: "Rapports", icon: BarChart3, roles: ["Patron"] },
  { href: "/pricing", label: "Prix & catalogues", icon: Tags, roles: ["Patron"] },
  { href: "/pro", label: "Portail Pro", icon: Briefcase, roles: ["Patron"] },
];

function useActive() {
  const pathname = usePathname();
  const params = useSearchParams();
  const { userRole } = useAuth();
  const sections = SECTIONS.filter((s) => s.roles.includes(userRole));
  const tab = params.get("tab") ?? sections[0]?.tab;
  return (item: NavItem) => (item.tab ? pathname === "/" && tab === item.tab : pathname === item.href || pathname.startsWith(`${item.href}/`));
}

/**
 * Les sections du tableau de bord sont des onglets de la même page : on change
 * simplement l'adresse (le tableau de bord suit le paramètre « tab »), sans
 * aller-retour serveur ; ailleurs, navigation normale.
 */
function useSectionClick() {
  const pathname = usePathname();
  return (item: NavItem) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!item.tab || pathname !== "/" || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    window.history.pushState(null, "", item.href);
    window.scrollTo({ top: 0 });
  };
}

function Brand({ compact = false }: { compact?: boolean }) {
  const name = useOptionalData()?.settings.company.name || "Le Monde des Saveurs";
  return (
    <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <Package className="h-5 w-5" aria-hidden />
      </span>
      <span className={cn("font-bold leading-tight", compact ? "truncate text-base" : "line-clamp-2 text-[15px]")}>{name}</span>
    </Link>
  );
}

function SideLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  const onSection = useSectionClick();
  return (
    <Link
      href={item.href}
      onClick={onSection(item)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        active ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
      )}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
      {item.label}
    </Link>
  );
}

function Sidebar() {
  const { userRole } = useAuth();
  const isActive = useActive();
  const sections = SECTIONS.filter((s) => s.roles.includes(userRole));
  const admin = ADMIN.filter((s) => s.roles.includes(userRole));
  const settings: NavItem = { href: "/settings", label: userRole === "Patron" ? "Paramètres" : "Mon compte", icon: Settings, roles: STAFF };
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r bg-card lg:flex" aria-label="Navigation principale">
      <div className="flex h-16 items-center border-b px-4">
        <Brand />
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto p-3">
        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Activité</p>
          {sections.map((item) => <SideLink key={item.href} item={item} active={isActive(item)} />)}
        </div>
        {admin.length > 0 && (
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Administration</p>
            {admin.map((item) => <SideLink key={item.href} item={item} active={isActive(item)} />)}
          </div>
        )}
      </nav>
      <div className="space-y-1 border-t p-3">
        <SideLink item={settings} active={isActive(settings)} />
        <div className="flex items-center justify-between px-1 pt-2">
          <UserRoleSwitcher />
        </div>
      </div>
    </aside>
  );
}

function MobileTopBar() {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background/90 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/75 lg:hidden">
      <Brand compact />
      <UserRoleSwitcher />
    </header>
  );
}

function BottomNav() {
  const { userRole } = useAuth();
  const isActive = useActive();
  const onSection = useSectionClick();
  const sections = SECTIONS.filter((s) => s.roles.includes(userRole));
  if (sections.length < 2) return null;
  return (
    <nav
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85 lg:hidden"
      aria-label="Navigation principale"
    >
      <div className="grid h-16" style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }}>
        {sections.map((item) => {
          const active = isActive(item);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onSection(item)}
              aria-current={active ? "page" : undefined}
              className={cn("flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors", active ? "text-primary" : "text-muted-foreground")}
            >
              <span className={cn("flex h-8 w-14 items-center justify-center rounded-full transition-colors", active && "bg-accent")}>
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Coquille de l'espace équipe : barre latérale sur ordinateur, barre du haut et
 * navigation au pouce sur téléphone. Les écrans de travail plein écran
 * (préparation) s'affichent sans coquille.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith("/orders/")) return <>{children}</>;
  // L'éditeur de document a sa propre barre d'actions en bas : pas de navigation basse.
  const bottomNav = !pathname.startsWith("/billing/");
  return (
    <div
      className={cn("min-h-screen lg:pl-60 lg:[--app-left:15rem]", bottomNav && "[--app-bottom:4rem] lg:[--app-bottom:0px]")}
    >
      <Suspense fallback={null}>
        <Sidebar />
        <MobileTopBar />
      </Suspense>
      <div key={pathname} className={cn("animate-in fade-in-0 duration-200", bottomNav && "pb-20 lg:pb-0")}>
        {children}
      </div>
      {bottomNav && (
        <Suspense fallback={null}>
          <BottomNav />
        </Suspense>
      )}
    </div>
  );
}
