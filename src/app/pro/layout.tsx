"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import useSWR from "swr";
import { ArrowLeft, ArrowRight, ChevronDown, History, LogOut, Package, Search, ShoppingBag, Store, Users } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { fetcher } from "@/lib/api";
import { formatEuro } from "@/lib/pricing";
import type { Client } from "@/lib/types";
import { ProProvider, usePro } from "@/components/pro/ProContext";
import FullPageLoader from "@/components/layout/FullPageLoader";
import NotificationBell from "@/components/notifications/NotificationBell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn, normalizeString } from "@/lib/utils";

const PATRON_CLIENT_KEY = "mds-pro-client";

const NAV = [
  { href: "/pro", label: "Catalogue", icon: Store },
  { href: "/pro/cart", label: "Panier", icon: ShoppingBag },
  { href: "/pro/orders", label: "Mes commandes", short: "Commandes", icon: History },
];

function ClientPicker({ onPick }: { onPick: (id: string) => void }) {
  const { data: clients } = useSWR<Client[]>("/api/clients", fetcher);
  const [search, setSearch] = useState("");
  const list = useMemo(() => {
    const term = normalizeString(search.trim());
    return (clients ?? []).filter((c) => !term || normalizeString(`${c.name} ${c.city ?? ""}`).includes(term)).sort((a, b) => a.name.localeCompare(b.name));
  }, [clients, search]);
  return (
    <div className="min-h-[100dvh] bg-background">
      <div className="mx-auto max-w-xl space-y-4 p-4 sm:p-8">
        <Button variant="ghost" asChild className="-ml-2">
          <Link href="/"><ArrowLeft className="mr-2 h-4 w-4" />Espace équipe</Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">Portail Pro</h1>
          <p className="text-sm text-muted-foreground">Choisissez un client : vous verrez son catalogue et ses prix comme lui.</p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Rechercher un client…" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus className="h-12 pl-10 text-base" />
        </div>
        <div className="overflow-hidden rounded-xl border bg-card">
          {!clients && <p className="py-10 text-center text-sm text-muted-foreground">Chargement…</p>}
          {list.map((c) => (
            <button key={c.id} type="button" onClick={() => onPick(c.id)} className="flex w-full items-center gap-3 border-b px-4 py-3 text-left last:border-b-0 hover:bg-accent">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground">{c.name.trim().charAt(0).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                {c.city && <span className="block truncate text-xs text-muted-foreground">{c.city}</span>}
              </span>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
            </button>
          ))}
          {clients && list.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">Aucun client trouvé.</p>}
        </div>
      </div>
    </div>
  );
}

function CartBadge({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full bg-highlight px-1.5 text-[11px] font-bold tabular-nums text-highlight-foreground", className)}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

function ProHeader({ onChangeClient }: { onChangeClient: () => void }) {
  const pathname = usePathname();
  const { info, cartCount, cartTotal, isPatron } = usePro();
  const { logout } = useAuth();
  return (
    <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-3 sm:px-6">
        <Link href="/pro" className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Package className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{info?.company.name ?? "Portail professionnel"}</span>
            <span className="block truncate font-bold">{info?.client.name ?? "…"}</span>
          </span>
        </Link>

        <nav className="ml-6 hidden items-center gap-1 md:flex" aria-label="Portail pro">
          {NAV.filter((n) => n.href !== "/pro/cart").map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                pathname === href ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <Button asChild className="hidden h-10 gap-2 md:inline-flex" variant={pathname === "/pro/cart" ? "default" : "outline"}>
            <Link href="/pro/cart">
              <ShoppingBag className="h-4 w-4" />
              {cartCount ? <span className="tabular-nums">{formatEuro(cartTotal)}</span> : "Panier"}
              <CartBadge count={cartCount} />
            </Link>
          </Button>
          <NotificationBell />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Compte">
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <span className="block truncate">{info?.client.name}</span>
                {info?.client.email && <span className="block truncate text-xs font-normal text-muted-foreground">{info.client.email}</span>}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {isPatron ? (
                <>
                  <DropdownMenuItem onClick={onChangeClient}><Users className="mr-2 h-4 w-4" />Changer de client</DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href="/"><ArrowLeft className="mr-2 h-4 w-4" />Espace équipe</Link></DropdownMenuItem>
                </>
              ) : (
                <DropdownMenuItem onClick={() => void logout()}><LogOut className="mr-2 h-4 w-4" />Déconnexion</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  const pathname = usePathname();
  const { cartCount } = usePro();
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85 md:hidden" aria-label="Portail pro">
      <div className="grid h-16 grid-cols-3">
        {NAV.map(({ href, label, short, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("flex flex-col items-center justify-center gap-1 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}>
              <span className={cn("relative flex h-8 w-14 items-center justify-center rounded-full transition-colors", active && "bg-accent")}>
                <Icon className="h-5 w-5" aria-hidden />
                {href === "/pro/cart" && <CartBadge count={cartCount} className="absolute -right-0.5 -top-1" />}
              </span>
              {short ?? label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/** Rappel du panier sur téléphone, au-dessus de la navigation, pendant la navigation dans le catalogue. */
function CartBar() {
  const pathname = usePathname();
  const { cart, cartTotal } = usePro();
  if (pathname !== "/pro" || cart.length === 0) return null;
  return (
    <div className="fixed inset-x-3 z-30 md:hidden" style={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }}>
      <Link
        href="/pro/cart"
        className="flex items-center justify-between gap-3 rounded-2xl bg-primary px-4 py-3 text-primary-foreground shadow-lg animate-in fade-in-0 slide-in-from-bottom-2 active:scale-[0.98]"
      >
        <span className="text-sm">
          <span className="font-semibold">{cart.length} produit{cart.length > 1 ? "s" : ""}</span>
          <span className="opacity-80"> · {formatEuro(cartTotal)} TTC</span>
        </span>
        <span className="flex items-center gap-1 text-sm font-semibold">Voir le panier<ArrowRight className="h-4 w-4" /></span>
      </Link>
    </div>
  );
}

export default function ProLayout({ children }: { children: ReactNode }) {
  const { session, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isPatron = session?.role === "Patron";
  const [patronClientId, setPatronClientId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (isLoading) return;
    if (!session) router.replace("/login");
    else if (session.role !== "Pro" && session.role !== "Patron") router.replace("/");
    try {
      setPatronClientId(localStorage.getItem(PATRON_CLIENT_KEY));
    } catch {
      setPatronClientId(null);
    }
    setReady(true);
  }, [isLoading, session, router]);

  if (isLoading || !ready || !session || (session.role !== "Pro" && session.role !== "Patron")) return <FullPageLoader />;

  const pick = (id: string | null) => {
    setPatronClientId(id);
    try {
      if (id) localStorage.setItem(PATRON_CLIENT_KEY, id);
      else localStorage.removeItem(PATRON_CLIENT_KEY);
    } catch {
      // ignore
    }
  };

  const clientId = isPatron ? patronClientId : session.clientId;
  if (!clientId) return isPatron ? <ClientPicker onPick={pick} /> : <FullPageLoader label="Compte client introuvable." />;

  return (
    <ProProvider key={clientId} clientId={clientId} isPatron={isPatron}>
      <div className="min-h-[100dvh] bg-background">
        <ProHeader onChangeClient={() => pick(null)} />
        <main key={pathname} className="mx-auto max-w-7xl px-3 pb-40 pt-4 animate-in fade-in-0 duration-200 sm:px-6 md:pb-12 md:pt-6">
          {children}
        </main>
        <CartBar />
        <BottomNav />
      </div>
    </ProProvider>
  );
}
