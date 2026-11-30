"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2, Percent, Save, Search, Tags, X } from "lucide-react";
import type { Client, Product } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { useData } from "@/contexts/DataContext";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import { calculateMargin, formatEuro } from "@/lib/pricing";
import { cn, normalizeString } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import FullPageLoader from "@/components/layout/FullPageLoader";
import { LimitedList, ProductThumb } from "@/components/shared/picking";

type Filter = "all" | "custom" | "hidden" | "visible";

/** Un prix client se saisit au pack pour les produits vendus en carton (hors prix au kilo). */
const soldByPack = (p: Product) => !!p.isPack && !p.isPricePerKg && !!p.packQuantity && p.packQuantity > 0;
const defaultSalePrice = (p: Product) => (p.sellingPrice ?? 0) * (soldByPack(p) ? p.packQuantity! : 1);
const toNumber = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(",", ".")));

function marginOf(p: Product, salePrice: number) {
  const unit = soldByPack(p) ? salePrice / p.packQuantity! : salePrice;
  return calculateMargin(unit, p.purchasePrice, p.tva);
}

function initialState(client: Client, products: Product[]) {
  const prices: Record<string, string> = {};
  for (const [id, value] of Object.entries(client.customPrices ?? {})) prices[id] = String(value);
  // Aucune restriction enregistrée = tout le catalogue est visible.
  const visible = new Set(client.availableProductIds?.length ? client.availableProductIds : products.map((p) => p.id));
  return { prices, visible };
}

export default function PricingPage() {
  const { userRole } = useAuth();
  const { clients, products, categories, refresh, isLoading } = useData();
  const [clientId, setClientId] = useState("");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [visible, setVisible] = useState<Set<string>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [categoryId, setCategoryId] = useState("all");
  const [discount, setDiscount] = useState("");

  const sortedClients = useMemo(() => [...clients].sort((a, b) => a.name.localeCompare(b.name)), [clients]);
  const client = clients.find((c) => c.id === clientId);
  const mainCategories = useMemo(() => categories.filter((c) => !c.parentId).sort((a, b) => a.name.localeCompare(b.name)), [categories]);
  const index = useMemo(() => products.map((p) => ({ p, name: normalizeString(p.name) })).sort((a, b) => a.name.localeCompare(b.name)), [products]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const selectClient = (id: string) => {
    if (dirty && !window.confirm("Des modifications ne sont pas enregistrées. Changer de client quand même ?")) return;
    const next = clients.find((c) => c.id === id);
    if (!next) return;
    const state = initialState(next, products);
    setClientId(id);
    setPrices(state.prices);
    setVisible(state.visible);
    setDirty(false);
  };

  const deferredSearch = useDeferredValue(search);
  const shown = useMemo(() => {
    const tokens = normalizeString(deferredSearch.trim()).split(/\s+/).filter(Boolean);
    return index
      .filter(({ p, name }) => {
        if (categoryId !== "all" && p.categoryId !== categoryId) return false;
        if (filter === "custom" && !(prices[p.id] ?? "").trim()) return false;
        if (filter === "hidden" && visible.has(p.id)) return false;
        if (filter === "visible" && !visible.has(p.id)) return false;
        return tokens.every((t) => name.includes(t));
      })
      .map(({ p }) => p);
  }, [index, deferredSearch, categoryId, filter, prices, visible]);

  const customCount = Object.values(prices).filter((v) => v.trim()).length;
  const hiddenCount = products.length - products.filter((p) => visible.has(p.id)).length;

  const setPrice = (id: string, value: string) => {
    setPrices((prev) => ({ ...prev, [id]: value }));
    setDirty(true);
  };
  const toggleVisible = (id: string) => {
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setDirty(true);
  };
  const setShownVisible = (value: boolean) => {
    setVisible((prev) => {
      const next = new Set(prev);
      for (const p of shown) if (value) next.add(p.id);
      else next.delete(p.id);
      return next;
    });
    setDirty(true);
  };
  const applyDiscount = () => {
    const rate = toNumber(discount);
    if (isNaN(rate) || rate <= -100 || rate >= 100) return;
    setPrices((prev) => {
      const next = { ...prev };
      for (const p of shown) if (p.sellingPrice) next[p.id] = (defaultSalePrice(p) * (1 - rate / 100)).toFixed(2);
      return next;
    });
    setDirty(true);
  };

  const reset = () => client && selectClient(client.id);

  const save = async () => {
    if (!client) return;
    setSaving(true);
    const customPrices: Record<string, number> = {};
    for (const [id, value] of Object.entries(prices)) {
      const n = toNumber(value);
      if (!isNaN(n) && n >= 0) customPrices[id] = n;
    }
    // Tout coché : aucune liste enregistrée, les nouveaux produits seront visibles aussi.
    const allVisible = products.every((p) => visible.has(p.id));
    const ok = await runAction(
      () => api.patch(`/api/clients/${client.id}`, { customPrices, availableProductIds: allVisible ? null : [...visible] }),
      { success: `Prix et catalogue de ${client.name} enregistrés.`, error: "Enregistrement impossible" },
    );
    setSaving(false);
    if (ok) {
      setDirty(false);
      await refresh.clients();
    }
  };

  if (userRole !== "Patron") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p>Réservé au profil Patron.</p>
        <Button asChild><Link href="/">Retour</Link></Button>
      </div>
    );
  }
  if (isLoading) return <FullPageLoader label="Chargement du catalogue…" />;

  const renderRow = (p: Product) => {
    const raw = prices[p.id] ?? "";
    const custom = toNumber(raw);
    const effective = isNaN(custom) ? defaultSalePrice(p) : custom;
    const margin = marginOf(p, effective);
    const isVisible = visible.has(p.id);
    return (
      <div key={p.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 border-b p-2 last:border-b-0 sm:flex-nowrap", !isVisible && "bg-muted/50")}>
        <Checkbox checked={isVisible} onCheckedChange={() => toggleVisible(p.id)} aria-label={isVisible ? "Masquer pour ce client" : "Rendre visible"} className="h-5 w-5" />
        <ProductThumb product={p} size={40} />
        <div className="min-w-0 flex-1 basis-40">
          <p className={cn("truncate text-sm font-semibold", !isVisible && "text-muted-foreground line-through")}>{p.name.trim().toUpperCase()}</p>
          <p className="text-xs text-muted-foreground">
            Tarif : {formatEuro(defaultSalePrice(p))} {soldByPack(p) ? `le pack de ${p.packQuantity}` : p.isPricePerKg ? "/ kg" : "l'unité"}
            {p.isStandby && <span className="ml-2 font-semibold text-amber-700">Stand-by</span>}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span
            className={cn(
              "w-16 text-right text-xs font-semibold tabular-nums",
              isNaN(margin) ? "text-muted-foreground" : margin < 0 ? "text-destructive" : margin < 10 ? "text-amber-600" : "text-emerald-700",
            )}
            title="Marge sur le prix appliqué"
          >
            {isNaN(margin) ? "—" : `${margin.toFixed(1)} %`}
          </span>
          <div className="relative w-28">
            <Input
              inputMode="decimal"
              value={raw}
              onChange={(e) => setPrice(p.id, e.target.value)}
              placeholder={defaultSalePrice(p).toFixed(2)}
              className={cn("h-10 pr-7 text-right tabular-nums", raw.trim() && "border-amber-500 font-semibold")}
              aria-label={`Prix client de ${p.name}`}
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">€</span>
          </div>
          <Button variant="ghost" size="icon" className={cn("h-10 w-10", !raw.trim() && "invisible")} onClick={() => setPrice(p.id, "")} aria-label="Revenir au tarif">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="container mx-auto space-y-4 p-3 pb-28 sm:space-y-6 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-center gap-2 border-b pb-3 sm:gap-3 sm:pb-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold sm:text-3xl">Prix &amp; catalogues clients</h1>
          <p className="text-sm text-muted-foreground">Prix TTC négociés et produits visibles sur le portail pro de chaque client.</p>
        </div>
      </header>

      <Select value={clientId} onValueChange={selectClient}>
        <SelectTrigger className="h-12 text-base sm:max-w-md" aria-label="Client"><SelectValue placeholder="Choisir un client…" /></SelectTrigger>
        <SelectContent className="max-h-[60dvh]">
          {sortedClients.map((c) => (
            <SelectItem key={c.id} value={c.id} className="py-2">
              {c.name}
              {!!Object.keys(c.customPrices ?? {}).length && <span className="ml-2 text-xs text-muted-foreground">({Object.keys(c.customPrices ?? {}).length} prix)</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {!client ? (
        <p className="py-16 text-center text-muted-foreground">Choisissez un client pour régler ses prix et son catalogue.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Prix personnalisés</p><p className="text-lg font-semibold tabular-nums">{customCount}</p></CardContent></Card>
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Visibles</p><p className="text-lg font-semibold tabular-nums">{products.length - hiddenCount}</p></CardContent></Card>
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Masqués</p><p className="text-lg font-semibold tabular-nums">{hiddenCount}</p></CardContent></Card>
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-10 pl-9" placeholder="Rechercher un produit…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
              <SelectTrigger className="h-10 sm:w-48" aria-label="Filtre"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les produits</SelectItem>
                <SelectItem value="custom">Prix personnalisés</SelectItem>
                <SelectItem value="visible">Visibles</SelectItem>
                <SelectItem value="hidden">Masqués</SelectItem>
              </SelectContent>
            </Select>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger className="h-10 sm:w-48" aria-label="Catégorie"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-[60dvh]">
                <SelectItem value="all">Toutes catégories</SelectItem>
                {mainCategories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2 text-sm">
            <span className="font-medium">{shown.length} produit{shown.length > 1 ? "s" : ""} affiché{shown.length > 1 ? "s" : ""} :</span>
            <Button variant="outline" size="sm" onClick={() => setShownVisible(true)}><Eye className="mr-2 h-4 w-4" />Tout afficher</Button>
            <Button variant="outline" size="sm" onClick={() => setShownVisible(false)}><EyeOff className="mr-2 h-4 w-4" />Tout masquer</Button>
            <div className="flex items-center gap-1 sm:ml-auto">
              <div className="relative w-24">
                <Input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="Remise" className="h-9 pr-7" aria-label="Remise en pourcentage" />
                <Percent className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              </div>
              <Button size="sm" variant="outline" onClick={applyDiscount} disabled={isNaN(toNumber(discount))}>
                <Tags className="mr-2 h-4 w-4" />Appliquer
              </Button>
            </div>
          </div>

          <Card>
            <CardContent className="p-0">
              {shown.length ? (
                <LimitedList items={shown} render={renderRow} resetKey={`${clientId}|${search}|${filter}|${categoryId}`} pageSize={50} />
              ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">Aucun produit dans cette vue.</p>
              )}
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">
            Prix TTC. Pour un produit vendu en pack, saisissez le prix du pack. La remise s&apos;applique au tarif des produits affichés ; un champ vide reprend le tarif.
          </p>
        </>
      )}

      {client && (
        <footer className={cn("app-footer z-20 flex items-center justify-end gap-2 border-t bg-background p-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] transition-transform duration-200", !dirty && "pointer-events-none translate-y-[calc(100%+4rem)]")}>
          <span className="mr-auto text-sm text-amber-700">Modifications non enregistrées</span>
          <Button variant="outline" onClick={reset} disabled={saving}>Annuler</Button>
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Enregistrer
          </Button>
        </footer>
      )}
    </div>
  );
}
