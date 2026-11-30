"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Minus, Plus, RotateCcw, Search, Star, X } from "lucide-react";
import { usePro } from "@/components/pro/ProContext";
import { formatEuro } from "@/lib/pricing";
import { cn, normalizeString } from "@/lib/utils";
import { runAction } from "@/lib/action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProProduct } from "@/server/services/pro";

const PAGE = 36;
type Sort = "name" | "price-asc" | "price-desc";

function packLabel(p: ProProduct) {
  if (p.isPricePerKg) return "Prix au kilo";
  if (p.isPack && p.packQuantity) return `Carton de ${p.packQuantity}`;
  return "À l'unité";
}

const ProductCard = memo(function ProductCard({ product, quantity, usual }: { product: ProProduct; quantity: number; usual: boolean }) {
  const { setQuantity } = usePro();
  return (
    <article className={cn("group flex flex-col overflow-hidden rounded-2xl border bg-card transition-shadow hover:shadow-md", quantity > 0 && "border-primary/50 ring-1 ring-primary/30")}>
      <div className="relative aspect-square bg-white">
        <Image
          src={product.image}
          alt=""
          fill
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
          className="object-contain p-3 transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {usual && (
            <span className="flex items-center gap-1 rounded-full bg-highlight/90 px-2 py-0.5 text-[11px] font-semibold text-highlight-foreground">
              <Star className="h-3 w-3" aria-hidden />Habituel
            </span>
          )}
          {!product.available && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Sur commande</span>}
        </div>
        {quantity > 0 && (
          <span className="absolute right-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-sm font-bold tabular-nums text-primary-foreground shadow">
            {quantity}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 pb-2">
        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-tight">{product.name}</h3>
        <p className="text-xs text-muted-foreground">{packLabel(product)}</p>
        <div className="mt-auto pt-1">
          {product.salePrice ? (
            <>
              <p className="text-lg font-bold tabular-nums text-primary">
                {formatEuro(product.salePrice)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">TTC{product.isPricePerKg ? " / kg" : ""}</span>
              </p>
              {product.isPack && !product.isPricePerKg && product.packQuantity ? (
                <p className="text-[11px] text-muted-foreground">soit {formatEuro(product.unitPrice)} l&apos;unité</p>
              ) : null}
            </>
          ) : (
            <p className="text-sm font-semibold text-muted-foreground">Prix sur devis</p>
          )}
        </div>
      </div>
      <div className="p-3 pt-1">
        {quantity > 0 ? (
          <div className="flex items-center gap-1">
            <Button size="icon" variant="outline" className="h-10 w-10 shrink-0" onClick={() => setQuantity(product.id, quantity - 1)} aria-label={`Retirer un ${product.name}`}>
              <Minus className="h-4 w-4" />
            </Button>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              value={quantity}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setQuantity(product.id, Math.max(0, parseInt(e.target.value) || 0))}
              className="h-10 min-w-0 flex-1 px-1 text-center font-semibold tabular-nums"
              aria-label={`Quantité de ${product.name}`}
            />
            <Button size="icon" variant="outline" className="h-10 w-10 shrink-0" onClick={() => setQuantity(product.id, quantity + 1)} aria-label={`Ajouter un ${product.name}`}>
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <Button className="h-10 w-full" onClick={() => setQuantity(product.id, 1)}>
            <Plus className="mr-1.5 h-4 w-4" />Ajouter
          </Button>
        )}
      </div>
    </article>
  );
});

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-hidden>
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-2xl border bg-card">
          <div className="aspect-square animate-pulse bg-muted" />
          <div className="space-y-2 p-3">
            <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-6 w-2/5 animate-pulse rounded bg-muted" />
            <div className="h-10 animate-pulse rounded-lg bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ProCatalogPage() {
  const router = useRouter();
  const { info, products, categories, catalogLoading, cart, usualIds, lastOrder, addLines } = usePro();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string | null>(null); // null = tout, "usual" = habituels, sinon id de catégorie
  const [sort, setSort] = useState<Sort>("name");
  const [limit, setLimit] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);
  const deferredSearch = useDeferredValue(search);

  const quantities = useMemo(() => new Map(cart.map((l) => [l.productId, l.quantity])), [cart]);
  const usualSet = useMemo(() => new Set(usualIds), [usualIds]);

  // Noms normalisés et tri alphabétique calculés une seule fois.
  const index = useMemo(
    () => products.map((p) => ({ p, name: normalizeString(p.name) })).sort((a, b) => a.name.localeCompare(b.name)),
    [products],
  );
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
    return counts;
  }, [products]);
  const mainCategories = useMemo(
    () => categories.filter((c) => !c.parentId && categoryCounts.has(c.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [categories, categoryCounts],
  );

  const visible = useMemo(() => {
    const tokens = normalizeString(deferredSearch.trim()).split(/\s+/).filter(Boolean);
    let list = index
      .filter(({ p, name }) => {
        if (filter === "usual" && !usualSet.has(p.id)) return false;
        if (filter && filter !== "usual" && p.categoryId !== filter) return false;
        return tokens.every((t) => name.includes(t));
      })
      .map(({ p }) => p);
    if (filter === "usual" && sort === "name") list = usualIds.map((id) => list.find((p) => p.id === id)).filter((p): p is ProProduct => !!p);
    if (sort === "price-asc") list = [...list].sort((a, b) => (a.salePrice || Infinity) - (b.salePrice || Infinity));
    if (sort === "price-desc") list = [...list].sort((a, b) => b.salePrice - a.salePrice);
    return list;
  }, [index, deferredSearch, filter, sort, usualSet, usualIds]);

  useEffect(() => setLimit(PAGE), [deferredSearch, filter, sort]);

  // Chargement progressif : la suite s'affiche à l'approche du bas de la liste.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + PAGE);
    }, { rootMargin: "600px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible.length, limit]);

  const reorderLast = () => {
    if (!lastOrder) return;
    const added = addLines(lastOrder.items.map((i) => ({ productId: i.productId, quantity: i.originalQuantity })));
    void runAction(async () => {
      if (!added) throw new Error("Ces produits ne sont plus disponibles dans votre catalogue.");
      return true;
    }, { success: `${added} produit(s) ajouté(s) au panier.` }).then((ok) => ok && router.push("/pro/cart"));
  };

  const chips: { id: string | null; label: string; count?: number; icon?: typeof Star }[] = [
    { id: null, label: "Tout", count: products.length },
    ...(usualIds.length ? [{ id: "usual", label: "Mes habituels", count: usualIds.length, icon: Star }] : []),
    ...mainCategories.map((c) => ({ id: c.id, label: c.name, count: categoryCounts.get(c.id) })),
  ];

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Bonjour{info?.client.name ? `, ${info.client.name}` : ""}</h1>
          <p className="text-sm text-muted-foreground">
            {catalogLoading ? "Chargement du catalogue…" : `${products.length} produits à vos conditions, prix TTC.`}
          </p>
        </div>
        {lastOrder && (
          <Button variant="outline" onClick={reorderLast} className="h-10">
            <RotateCcw className="mr-2 h-4 w-4" />Recommander ma dernière commande
          </Button>
        )}
      </section>

      <div className="sticky top-16 z-20 -mx-3 space-y-2 border-b bg-background/95 px-3 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Rechercher un produit…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 bg-card pl-10 pr-10 text-base [&::-webkit-search-cancel-button]:hidden"
            />
            {search && (
              <Button variant="ghost" size="icon" className="absolute right-0.5 top-1/2 h-10 w-10 -translate-y-1/2" onClick={() => setSearch("")} aria-label="Effacer">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            aria-label="Trier"
            className="h-11 w-[7.5rem] shrink-0 rounded-lg border border-input bg-card px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-44"
          >
            <option value="name">Nom</option>
            <option value="price-asc">Prix croissant</option>
            <option value="price-desc">Prix décroissant</option>
          </select>
        </div>
        <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 sm:-mx-6 sm:px-6" role="group" aria-label="Rayons">
          {chips.map(({ id, label, count, icon: Icon }) => {
            const active = filter === id;
            return (
              <button
                key={id ?? "all"}
                type="button"
                onClick={() => setFilter(id)}
                aria-pressed={active}
                className={cn(
                  "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors active:scale-[0.97]",
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:border-primary/40",
                )}
              >
                {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
                {label}
                {count !== undefined && <span className={cn("text-xs tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>{count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {catalogLoading ? (
        <SkeletonGrid />
      ) : visible.length === 0 ? (
        <div className="py-20 text-center">
          <p className="font-medium">Aucun produit ne correspond.</p>
          <p className="text-sm text-muted-foreground">Essayez un autre mot ou un autre rayon.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {visible.slice(0, limit).map((p) => (
              <ProductCard key={p.id} product={p} quantity={quantities.get(p.id) ?? 0} usual={usualSet.has(p.id)} />
            ))}
          </div>
          {visible.length > limit && (
            <div ref={sentinel} className="flex justify-center py-4">
              <Button variant="ghost" onClick={() => setLimit((n) => n + PAGE)}>Afficher la suite ({visible.length - limit})</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

