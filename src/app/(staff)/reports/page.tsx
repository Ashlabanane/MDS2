"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import { endOfMonth, endOfYear, format, startOfMonth, startOfYear, subMonths, subYears } from "date-fns";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Boxes, ChevronDown, ChevronRight, FileDown, Percent, Receipt, ShoppingBag, TrendingUp, Truck, Wallet } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { fetcher } from "@/lib/api";
import { formatEuro } from "@/lib/pricing";
import { normalizeString, cn } from "@/lib/utils";
import type { PurchasedProduct, ReportSummary, StockValuationLine } from "@/server/services/reports";
import MonthlyColumns from "@/components/reports/MonthlyColumns";
import FullPageLoader from "@/components/layout/FullPageLoader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Preset = "month" | "lastMonth" | "quarter" | "year" | "lastYear" | "custom";

function periodFor(preset: Preset, custom: { from: string; to: string }) {
  const now = new Date();
  switch (preset) {
    case "month": return { from: startOfMonth(now), to: now };
    case "lastMonth": { const d = subMonths(now, 1); return { from: startOfMonth(d), to: endOfMonth(d) }; }
    case "quarter": return { from: startOfMonth(subMonths(now, 2)), to: now };
    case "year": return { from: startOfYear(now), to: now };
    case "lastYear": { const d = subYears(now, 1); return { from: startOfYear(d), to: endOfYear(d) }; }
    default: return { from: new Date(custom.from), to: new Date(`${custom.to}T23:59:59`) };
  }
}

const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1).replace(".", ",")} %`);
/** Prix unitaire : 3 décimales quand elles comptent (1,825 €). */
const price = (n: number | null | undefined) => (n === null || n === undefined ? "—" : formatEuro(n, Math.round(n * 100) === n * 100 ? 2 : 3));
const evolution = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);

/** Hausse en rouge, baisse en vert (pour les prix d'achat). */
function Trend({ value, children }: { value: number | null; children: ReactNode }) {
  return <span className={cn("tabular-nums", value !== null && value > 0 && "font-semibold text-red-600", value !== null && value < 0 && "text-emerald-700")}>{children}</span>;
}

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Wallet; label: string; value: string; hint?: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

type Column<T> = {
  key: string;
  label: string;
  right?: boolean;
  /** Valeur de tri (et d'affichage si `render` est absent). */
  value: (row: T) => string | number | null;
  render?: (row: T) => ReactNode;
};

/**
 * Tableau triable (clic sur l'en-tête : décroissant puis croissant) avec recherche,
 * et ligne dépliable si `detail` est fourni.
 */
function SortTable<T>({
  columns,
  rows,
  empty,
  initialSort,
  rowKey,
  searchOn,
  detail,
  toolbar,
}: {
  columns: Column<T>[];
  rows: T[];
  empty: string;
  initialSort: { key: string; desc: boolean };
  rowKey: (row: T) => string;
  searchOn?: (row: T) => string;
  detail?: (row: T) => ReactNode;
  toolbar?: ReactNode;
}) {
  const [sort, setSort] = useState(initialSort);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const sorted = useMemo(() => {
    const column = columns.find((c) => c.key === sort.key) ?? columns[0];
    const term = normalizeString(query.trim());
    const list = term && searchOn ? rows.filter((r) => normalizeString(searchOn(r)).includes(term)) : rows;
    return [...list].sort((a, b) => {
      const va = column.value(a);
      const vb = column.value(b);
      // Valeurs absentes toujours en bas.
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "fr");
      return sort.desc ? -cmp : cmp;
    });
  }, [rows, columns, sort, query, searchOn]);

  return (
    <div className="space-y-2">
      {(searchOn || toolbar) && (
        <div className="flex flex-wrap items-center gap-2">
          {searchOn && <Input type="search" placeholder="Filtrer…" value={query} onChange={(e) => setQuery(e.target.value)} className="h-9 max-w-xs" aria-label="Filtrer le tableau" />}
          {toolbar}
          <span className="ml-auto text-xs text-muted-foreground">{sorted.length} ligne{sorted.length > 1 ? "s" : ""}</span>
        </div>
      )}
      {!sorted.length ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="max-h-[32rem] overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-[1] bg-muted text-left text-xs uppercase text-muted-foreground">
              <tr>
                {detail && <th className="w-8 p-2" aria-label="Détail" />}
                {columns.map((c) => {
                  const active = sort.key === c.key;
                  const Icon = active ? (sort.desc ? ArrowDown : ArrowUp) : ArrowUpDown;
                  return (
                    <th key={c.key} className={cn("p-0", c.right && "text-right")} aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}>
                      <button
                        type="button"
                        className={cn("inline-flex w-full items-center gap-1 p-2 uppercase hover:text-foreground", c.right && "justify-end", active && "text-foreground")}
                        onClick={() => setSort({ key: c.key, desc: active ? !sort.desc : true })}
                      >
                        {c.label}
                        <Icon className="h-3 w-3 shrink-0" aria-hidden />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => {
                const key = rowKey(row);
                const isOpen = open === key;
                return (
                  <Fragment key={key}>
                    <tr
                      className={cn("border-t", detail && "cursor-pointer hover:bg-muted/50", isOpen && "bg-muted/40")}
                      onClick={detail ? () => setOpen(isOpen ? null : key) : undefined}
                    >
                      {detail && (
                        <td className="p-2">
                          <button type="button" aria-expanded={isOpen} aria-label="Afficher le détail" className="align-middle">
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        </td>
                      )}
                      {columns.map((c) => (
                        <td key={c.key} className={cn("p-2", c.right && "text-right tabular-nums")}>
                          {c.render ? c.render(row) : (c.value(row) ?? "—")}
                        </td>
                      ))}
                    </tr>
                    {detail && isOpen && (
                      <tr className="border-t bg-muted/20">
                        <td colSpan={columns.length + 1} className="p-3">{detail(row)}</td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Colonnes communes aux articles achetés (détail fournisseur et hausses de prix). */
function purchaseColumns(withSupplier: boolean): Column<PurchasedProduct>[] {
  return [
    { key: "name", label: "Article", value: (p) => p.name },
    ...(withSupplier ? [{ key: "supplier", label: "Fournisseur", value: (p: PurchasedProduct) => p.supplierName }] : []),
    { key: "units", label: "Unités", right: true, value: (p) => p.units },
    { key: "total", label: "Achats HT", right: true, value: (p) => p.totalHT, render: (p) => formatEuro(p.totalHT) },
    { key: "previous", label: "PA avant", right: true, value: (p) => p.previousPrice, render: (p) => price(p.previousPrice) },
    { key: "avg", label: "PA période", right: true, value: (p) => p.avgPrice, render: (p) => price(p.avgPrice) },
    { key: "change", label: "Évolution", right: true, value: (p) => p.changePct, render: (p) => <Trend value={p.changePct}>{pct(p.changePct)}</Trend> },
    {
      key: "impact",
      label: "Impact HT",
      right: true,
      value: (p) => p.priceImpactHT,
      render: (p) => <Trend value={p.priceImpactHT}>{p.priceImpactHT ? `${p.priceImpactHT > 0 ? "+" : ""}${formatEuro(p.priceImpactHT)}` : "—"}</Trend>,
    },
    { key: "pv", label: "PV actuel", right: true, value: (p) => p.sellingPrice, render: (p) => price(p.sellingPrice) },
    { key: "margin", label: "Marge", right: true, value: (p) => p.margin, render: (p) => (p.margin === null ? "—" : `${p.margin.toFixed(1).replace(".", ",")} %`) },
  ];
}

type StockGroup = "product" | "supplier" | "category" | "location";
const STOCK_GROUP_LABELS: Record<StockGroup, string> = { product: "Produit", supplier: "Fournisseur", category: "Catégorie", location: "Emplacement" };
type StockGroupRow = { key: string; label: string; products: StockValuationLine[]; valueHT: number; saleValueHT: number; units: number };

/** Regroupe le détail de la valeur du stock par fournisseur, catégorie ou emplacement. */
function groupValuation(lines: StockValuationLine[], by: StockGroup): StockGroupRow[] {
  if (by === "product") return [];
  const map = new Map<string, StockGroupRow>();
  for (const line of lines) {
    const label = by === "supplier" ? line.supplierName : by === "category" ? line.categoryName : line.locationName;
    const row = map.get(label) ?? { key: label, label, products: [], valueHT: 0, saleValueHT: 0, units: 0 };
    row.products.push(line);
    row.valueHT += line.valueHT;
    row.saleValueHT += line.saleValueHT;
    row.units += line.stockUnits;
    map.set(label, row);
  }
  return [...map.values()];
}

/** Colonnes du détail produit de la valeur du stock. */
function valuationColumns(total: number): Column<StockValuationLine>[] {
  return [
    { key: "name", label: "Produit", value: (l) => l.name },
    { key: "supplier", label: "Fournisseur", value: (l) => l.supplierName },
    { key: "category", label: "Catégorie", value: (l) => l.categoryName },
    { key: "location", label: "Emplacement", value: (l) => l.locationName },
    { key: "stock", label: "Stock", right: true, value: (l) => l.stock, render: (l) => `${l.stock}${l.isPack ? " pack(s)" : ""}` },
    { key: "units", label: "Unités", right: true, value: (l) => l.stockUnits },
    { key: "pa", label: "PA unitaire", right: true, value: (l) => l.purchasePrice, render: (l) => (l.purchasePrice ? price(l.purchasePrice) : <span className="font-semibold text-amber-700">manquant</span>) },
    { key: "value", label: "Valeur HT", right: true, value: (l) => l.valueHT, render: (l) => formatEuro(l.valueHT) },
    { key: "share", label: "Part", right: true, value: (l) => l.valueHT, render: (l) => (total ? `${((l.valueHT / total) * 100).toFixed(1).replace(".", ",")} %` : "—") },
    { key: "sale", label: "Valeur vente HT", right: true, value: (l) => l.saleValueHT, render: (l) => formatEuro(l.saleValueHT) },
  ];
}

function StockGroupSelect({ value, onChange }: { value: StockGroup; onChange: (value: StockGroup) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as StockGroup)}>
      <SelectTrigger className="h-9 w-56" aria-label="Regrouper la valeur du stock"><SelectValue /></SelectTrigger>
      <SelectContent>
        {(Object.keys(STOCK_GROUP_LABELS) as StockGroup[]).map((k) => (
          <SelectItem key={k} value={k}>{k === "product" ? "Détail par produit" : `Par ${STOCK_GROUP_LABELS[k].toLowerCase()}`}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function ReportsPage() {
  const { userRole } = useAuth();
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState({ from: format(startOfMonth(new Date()), "yyyy-MM-dd"), to: format(new Date(), "yyyy-MM-dd") });
  const [priceSupplier, setPriceSupplier] = useState("all");
  const [priceDirection, setPriceDirection] = useState<"up" | "down" | "all">("up");
  const period = useMemo(() => periodFor(preset, custom), [preset, custom]);
  const query = `from=${encodeURIComponent(period.from.toISOString())}&to=${encodeURIComponent(period.to.toISOString())}`;
  const { data: report, isLoading, error } = useSWR<ReportSummary>(userRole === "Patron" ? `/api/reports?${query}` : null, fetcher, { keepPreviousData: true });

  const [stockGroup, setStockGroup] = useState<StockGroup>("product");
  const stockGroups = useMemo(() => groupValuation(report?.stock.valuation ?? [], stockGroup), [report, stockGroup]);

  const priceRows = useMemo(
    () =>
      (report?.purchases.priceChanges ?? []).filter(
        (p) =>
          (priceSupplier === "all" || p.supplierId === priceSupplier) &&
          (priceDirection === "all" || (priceDirection === "up" ? (p.changePct ?? 0) > 0 : (p.changePct ?? 0) < 0)),
      ),
    [report, priceSupplier, priceDirection],
  );

  if (userRole !== "Patron") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p>Réservé au profil Patron.</p>
        <Button asChild><Link href="/">Retour</Link></Button>
      </div>
    );
  }
  if (!report && isLoading) return <FullPageLoader label="Calcul des rapports…" />;

  const purchaseTrend = report ? evolution(report.purchases.totalHT, report.purchases.previousTotalHT) : null;
  const increases = report?.purchases.priceChanges.filter((p) => (p.changePct ?? 0) > 0) ?? [];
  const increaseImpact = increases.reduce((n, p) => n + p.priceImpactHT, 0);

  return (
    <div className="container mx-auto space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-center gap-3 border-b pb-4">
        <h1 className="flex-1 text-2xl font-bold sm:text-3xl">Rapports</h1>
        <div className="flex flex-wrap items-end gap-2">
          <Select value={preset} onValueChange={(v) => setPreset(v as Preset)}>
            <SelectTrigger className="w-48" aria-label="Période"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="month">Ce mois-ci</SelectItem>
              <SelectItem value="lastMonth">Mois dernier</SelectItem>
              <SelectItem value="quarter">3 derniers mois</SelectItem>
              <SelectItem value="year">Cette année</SelectItem>
              <SelectItem value="lastYear">Année dernière</SelectItem>
              <SelectItem value="custom">Personnalisée</SelectItem>
            </SelectContent>
          </Select>
          {preset === "custom" && (
            <>
              <div><Label htmlFor="from" className="sr-only">Du</Label><Input id="from" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></div>
              <div><Label htmlFor="to" className="sr-only">Au</Label><Input id="to" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>
            </>
          )}
        </div>
      </header>

      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-destructive">{error.message}</p>}

      {report && (
        <>
          <p className="text-sm text-muted-foreground">
            Du {format(new Date(report.from), "dd/MM/yyyy")} au {format(new Date(report.to), "dd/MM/yyyy")}. Le chiffre d&apos;affaires provient des factures
            finalisées, avoirs déduits. La marge est estimée avec le prix d&apos;achat actuel des produits. Les commandes comptent à leur date de livraison,
            les réceptions à leur date de validation.
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat icon={Wallet} label="Chiffre d'affaires HT" value={formatEuro(report.sales.totalHT)} hint={`${formatEuro(report.sales.totalTTC)} TTC`} />
            <Stat icon={Percent} label="Marge brute HT" value={formatEuro(report.sales.marginHT)} hint={report.sales.marginRate !== null ? `${report.sales.marginRate.toFixed(1).replace(".", ",")} % du CA` : "—"} />
            <Stat icon={Receipt} label="Factures / avoirs" value={`${report.sales.invoices} / ${report.sales.creditNotes}`} />
            <Stat
              icon={ShoppingBag}
              label="Achats HT (réceptions)"
              value={formatEuro(report.purchases.totalHT)}
              hint={<>Période précédente : {formatEuro(report.purchases.previousTotalHT)} <Trend value={purchaseTrend}>({pct(purchaseTrend)})</Trend></>}
            />
            <Stat
              icon={TrendingUp}
              label="Surcoût des hausses de prix"
              value={formatEuro(increaseImpact)}
              hint={`${increases.length} article${increases.length > 1 ? "s" : ""} plus cher${increases.length > 1 ? "s" : ""} qu'avant`}
            />
            <Stat
              icon={Boxes}
              label="Valeur du stock HT"
              value={formatEuro(report.stock.valueHT)}
              hint={`${report.stock.valuation.length} produits en stock · ${formatEuro(report.stock.saleValueHT)} au prix de vente`}
            />
            <Stat icon={Truck} label="Commandes livrées" value={String(report.deliveries.delivered)} hint={`dont ${report.deliveries.partial} partielle(s) – ${formatEuro(report.deliveries.valueTTC)} TTC`} />
            <Stat icon={AlertTriangle} label="Produits en rupture" value={String(report.stock.outOfStock)} hint="stock ≤ 0" />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Chiffre d&apos;affaires HT par mois</CardTitle>
              <CardDescription>Le détail chiffré figure dans les tableaux ci-dessous et dans l&apos;export CSV.</CardDescription>
            </CardHeader>
            <CardContent><MonthlyColumns data={report.sales.byMonth} /></CardContent>
          </Card>

          <Tabs defaultValue="purchases">
            <TabsList className="flex h-auto flex-wrap">
              <TabsTrigger value="stockValue">Valeur du stock</TabsTrigger>
              <TabsTrigger value="purchases">Achats par fournisseur</TabsTrigger>
              <TabsTrigger value="prices">Hausses de prix</TabsTrigger>
              <TabsTrigger value="clients">Ventes par client</TabsTrigger>
              <TabsTrigger value="products">Ventes par produit</TabsTrigger>
              <TabsTrigger value="salesSuppliers">Ventes par fournisseur</TabsTrigger>
              <TabsTrigger value="rotation">Rotation du stock</TabsTrigger>
              <TabsTrigger value="exports">Exports</TabsTrigger>
            </TabsList>

            <TabsContent value="stockValue" className="mt-4 space-y-2">
              <p className="text-sm text-muted-foreground">
                Stock actuel (à date, indépendant de la période), valorisé au prix d&apos;achat HT : {formatEuro(report.stock.valueHT)} pour{" "}
                {report.stock.valuation.length} produits, {formatEuro(report.stock.saleValueHT)} au prix de vente HT. Les produits en stand-by et les stocks
                négatifs ne sont pas comptés.
                {report.stock.missingPurchasePrice > 0 && (
                  <span className="font-medium text-amber-700">
                    {" "}
                    {report.stock.missingPurchasePrice} produit{report.stock.missingPurchasePrice > 1 ? "s" : ""} en stock sans prix d&apos;achat : valeur comptée à 0 €.
                  </span>
                )}
              </p>
              {stockGroup === "product" ? (
                <SortTable
                  rows={report.stock.valuation}
                  rowKey={(l) => l.productId}
                  searchOn={(l) => `${l.name} ${l.supplierName} ${l.categoryName} ${l.locationName}`}
                  initialSort={{ key: "value", desc: true }}
                  empty="Aucun produit en stock."
                  columns={valuationColumns(report.stock.valueHT)}
                  toolbar={<StockGroupSelect value={stockGroup} onChange={setStockGroup} />}
                />
              ) : (
                <SortTable
                  rows={stockGroups}
                  rowKey={(g) => g.key}
                  searchOn={(g) => g.label}
                  initialSort={{ key: "value", desc: true }}
                  empty="Aucun produit en stock."
                  toolbar={<StockGroupSelect value={stockGroup} onChange={setStockGroup} />}
                  columns={[
                    { key: "label", label: STOCK_GROUP_LABELS[stockGroup], value: (g) => g.label },
                    { key: "products", label: "Produits", right: true, value: (g) => g.products.length },
                    { key: "units", label: "Unités", right: true, value: (g) => Math.round(g.units * 100) / 100 },
                    { key: "value", label: "Valeur HT", right: true, value: (g) => g.valueHT, render: (g) => formatEuro(g.valueHT) },
                    {
                      key: "share",
                      label: "Part",
                      right: true,
                      value: (g) => g.valueHT,
                      render: (g) => (report.stock.valueHT ? `${((g.valueHT / report.stock.valueHT) * 100).toFixed(1).replace(".", ",")} %` : "—"),
                    },
                    { key: "sale", label: "Valeur vente HT", right: true, value: (g) => g.saleValueHT, render: (g) => formatEuro(g.saleValueHT) },
                  ]}
                  detail={(g) => (
                    <SortTable
                      rows={g.products}
                      rowKey={(l) => l.productId}
                      searchOn={(l) => l.name}
                      initialSort={{ key: "value", desc: true }}
                      empty="Aucun produit."
                      columns={valuationColumns(report.stock.valueHT)}
                    />
                  )}
                />
              )}
            </TabsContent>

            <TabsContent value="purchases" className="mt-4 space-y-2">
              <p className="text-sm text-muted-foreground">
                Cliquez sur un fournisseur pour voir ses articles. « Impact HT » chiffre ce que les changements de prix ont coûté (ou fait gagner) sur les
                quantités achetées, par rapport au dernier prix payé avant la période.
              </p>
              <SortTable
                rows={report.purchases.bySupplier}
                rowKey={(s) => s.supplierId}
                searchOn={(s) => s.name}
                initialSort={{ key: "total", desc: true }}
                empty="Aucune réception validée sur la période."
                columns={[
                  { key: "name", label: "Fournisseur", value: (s) => s.name },
                  { key: "receptions", label: "Réceptions", right: true, value: (s) => s.receptions },
                  { key: "products", label: "Articles", right: true, value: (s) => s.products.length },
                  { key: "total", label: "Achats HT", right: true, value: (s) => s.totalHT, render: (s) => formatEuro(s.totalHT) },
                  { key: "previous", label: "Période préc.", right: true, value: (s) => s.previousTotalHT, render: (s) => formatEuro(s.previousTotalHT) },
                  {
                    key: "evolution",
                    label: "Évolution",
                    right: true,
                    value: (s) => evolution(s.totalHT, s.previousTotalHT),
                    render: (s) => <Trend value={evolution(s.totalHT, s.previousTotalHT)}>{pct(evolution(s.totalHT, s.previousTotalHT))}</Trend>,
                  },
                  {
                    key: "impact",
                    label: "Impact prix HT",
                    right: true,
                    value: (s) => s.priceImpactHT,
                    render: (s) => <Trend value={s.priceImpactHT}>{s.priceImpactHT ? `${s.priceImpactHT > 0 ? "+" : ""}${formatEuro(s.priceImpactHT)}` : "—"}</Trend>,
                  },
                ]}
                detail={(s) => (
                  <SortTable
                    rows={s.products}
                    rowKey={(p) => p.productId}
                    searchOn={(p) => p.name}
                    initialSort={{ key: "impact", desc: true }}
                    empty="Aucun article."
                    columns={purchaseColumns(false)}
                  />
                )}
              />
            </TabsContent>

            <TabsContent value="prices" className="mt-4 space-y-2">
              <p className="text-sm text-muted-foreground">
                Articles dont le prix d&apos;achat moyen de la période diffère du dernier prix payé avant. Triés par impact : en haut, ceux qui font le plus monter
                vos coûts. Vérifiez que le prix de vente et la marge ont suivi.
              </p>
              <SortTable
                rows={priceRows}
                rowKey={(p) => p.productId}
                searchOn={(p) => `${p.name} ${p.supplierName}`}
                initialSort={{ key: "impact", desc: true }}
                empty="Aucun changement de prix d'achat sur la période."
                columns={purchaseColumns(true)}
                toolbar={
                  <>
                    <Select value={priceDirection} onValueChange={(v) => setPriceDirection(v as typeof priceDirection)}>
                      <SelectTrigger className="h-9 w-40" aria-label="Sens"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="up">Hausses</SelectItem>
                        <SelectItem value="down">Baisses</SelectItem>
                        <SelectItem value="all">Hausses et baisses</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select value={priceSupplier} onValueChange={setPriceSupplier}>
                      <SelectTrigger className="h-9 w-56" aria-label="Fournisseur"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Tous les fournisseurs</SelectItem>
                        {report.purchases.bySupplier.map((s) => <SelectItem key={s.supplierId} value={s.supplierId}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </>
                }
              />
            </TabsContent>

            <TabsContent value="clients" className="mt-4">
              <SortTable
                rows={report.sales.byClient}
                rowKey={(c) => c.clientId}
                searchOn={(c) => c.clientName}
                initialSort={{ key: "total", desc: true }}
                empty="Aucune vente sur la période."
                columns={[
                  { key: "name", label: "Client", value: (c) => c.clientName },
                  { key: "docs", label: "Documents", right: true, value: (c) => c.documents },
                  { key: "total", label: "CA HT", right: true, value: (c) => c.totalHT, render: (c) => formatEuro(c.totalHT) },
                ]}
              />
            </TabsContent>

            <TabsContent value="products" className="mt-4">
              <SortTable
                rows={report.sales.byProduct}
                rowKey={(p) => p.productId}
                searchOn={(p) => p.name}
                initialSort={{ key: "total", desc: true }}
                empty="Aucune vente sur la période."
                columns={[
                  { key: "name", label: "Produit", value: (p) => p.name },
                  { key: "units", label: "Unités", right: true, value: (p) => p.units },
                  { key: "total", label: "CA HT", right: true, value: (p) => p.totalHT, render: (p) => formatEuro(p.totalHT) },
                  { key: "margin", label: "Marge HT", right: true, value: (p) => p.marginHT, render: (p) => formatEuro(p.marginHT) },
                  { key: "rate", label: "Taux", right: true, value: (p) => (p.totalHT ? (p.marginHT / p.totalHT) * 100 : null), render: (p) => (p.totalHT ? `${((p.marginHT / p.totalHT) * 100).toFixed(1)} %` : "—") },
                ]}
              />
            </TabsContent>

            <TabsContent value="salesSuppliers" className="mt-4">
              <SortTable
                rows={report.sales.bySupplier}
                rowKey={(s) => s.supplierId}
                searchOn={(s) => s.name}
                initialSort={{ key: "total", desc: true }}
                empty="Aucune vente sur la période."
                columns={[
                  { key: "name", label: "Fournisseur", value: (s) => s.name },
                  { key: "products", label: "Produits vendus", right: true, value: (s) => s.products },
                  { key: "units", label: "Unités", right: true, value: (s) => s.units },
                  { key: "total", label: "CA HT", right: true, value: (s) => s.totalHT, render: (s) => formatEuro(s.totalHT) },
                  { key: "margin", label: "Marge HT", right: true, value: (s) => s.marginHT, render: (s) => formatEuro(s.marginHT) },
                  { key: "rate", label: "Taux", right: true, value: (s) => (s.totalHT ? (s.marginHT / s.totalHT) * 100 : null), render: (s) => (s.totalHT ? `${((s.marginHT / s.totalHT) * 100).toFixed(1)} %` : "—") },
                ]}
              />
            </TabsContent>

            <TabsContent value="rotation" className="mt-4 space-y-6">
              <div>
                <h3 className="mb-2 font-semibold">Meilleures rotations</h3>
                <SortTable
                  rows={report.stock.topRotation}
                  rowKey={(r) => r.productId}
                  searchOn={(r) => r.name}
                  initialSort={{ key: "delivered", desc: true }}
                  empty="Aucune livraison sur la période."
                  columns={[
                    { key: "name", label: "Produit", value: (r) => r.name },
                    { key: "delivered", label: "Unités livrées", right: true, value: (r) => r.deliveredUnits },
                    { key: "stock", label: "Stock (unités)", right: true, value: (r) => r.stockUnits },
                    { key: "days", label: "Jours de stock", right: true, value: (r) => r.daysOfStock },
                  ]}
                />
              </div>
              <div>
                <h3 className="mb-2 font-semibold">
                  Stock dormant ({report.stock.dormantCount}) – {formatEuro(report.stock.dormantValueHT)} HT immobilisés
                </h3>
                <SortTable
                  rows={report.stock.dormant}
                  rowKey={(r) => r.productId}
                  searchOn={(r) => r.name}
                  initialSort={{ key: "value", desc: true }}
                  empty="Aucun produit dormant : tout le stock a tourné sur la période."
                  columns={[
                    { key: "name", label: "Produit", value: (r) => r.name },
                    { key: "stock", label: "Stock (unités)", right: true, value: (r) => r.stockUnits },
                    { key: "value", label: "Valeur HT", right: true, value: (r) => r.valueHT, render: (r) => formatEuro(r.valueHT) },
                  ]}
                />
              </div>
            </TabsContent>

            <TabsContent value="exports" className="mt-4">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { href: `/api/export/sales-by-client?${query}`, label: "Ventes par client (période)" },
                  { href: `/api/export/sales-by-product?${query}`, label: "Ventes par produit (période)" },
                  { href: `/api/export/purchase-prices?${query}`, label: "Achats et évolution des prix (période)" },
                  { href: "/api/export/stock-value", label: "Valeur du stock (détail par produit)" },
                  { href: "/api/export/documents", label: "Factures, avoirs, devis, BL" },
                  { href: "/api/export/products", label: "Catalogue produits" },
                  { href: "/api/export/orders", label: "Commandes (archives comprises)" },
                  { href: "/api/export/stock-movements", label: "Mouvements de stock" },
                  { href: "/api/export/clients", label: "Clients" },
                ].map((e) => (
                  <Button key={e.href} variant="outline" className="justify-start" asChild>
                    <a href={e.href} download><FileDown className="mr-2 h-4 w-4" />{e.label}</a>
                  </Button>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Fichiers CSV au format Excel français (séparateur « ; », virgule décimale).</p>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
