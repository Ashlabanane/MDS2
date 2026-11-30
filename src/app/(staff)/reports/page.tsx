"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { endOfMonth, endOfYear, format, startOfMonth, startOfYear, subMonths, subYears } from "date-fns";
import { AlertTriangle, Boxes, FileDown, Percent, Receipt, ShoppingBag, Truck, Wallet } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { fetcher } from "@/lib/api";
import { formatEuro } from "@/lib/pricing";
import type { ReportSummary } from "@/server/services/reports";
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

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Wallet; label: string; value: string; hint?: string }) {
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

function Table({ head, rows, empty }: { head: { label: string; right?: boolean }[]; rows: (string | number)[][]; empty: string }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="max-h-[28rem] overflow-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
          <tr>{head.map((h) => <th key={h.label} className={`p-2 ${h.right ? "text-right" : ""}`}>{h.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t">
              {row.map((cell, j) => <td key={j} className={`p-2 ${head[j]?.right ? "text-right tabular-nums" : ""}`}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ReportsPage() {
  const { userRole } = useAuth();
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState({ from: format(startOfMonth(new Date()), "yyyy-MM-dd"), to: format(new Date(), "yyyy-MM-dd") });
  const period = useMemo(() => periodFor(preset, custom), [preset, custom]);
  const query = `from=${encodeURIComponent(period.from.toISOString())}&to=${encodeURIComponent(period.to.toISOString())}`;
  const { data: report, isLoading, error } = useSWR<ReportSummary>(userRole === "Patron" ? `/api/reports?${query}` : null, fetcher, { keepPreviousData: true });

  if (userRole !== "Patron") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p>Réservé au profil Patron.</p>
        <Button asChild><Link href="/">Retour</Link></Button>
      </div>
    );
  }
  if (!report && isLoading) return <FullPageLoader label="Calcul des rapports…" />;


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
            finalisées, avoirs déduits. La marge est estimée avec le prix d&apos;achat actuel des produits.
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat icon={Wallet} label="Chiffre d'affaires HT" value={formatEuro(report.sales.totalHT)} hint={`${formatEuro(report.sales.totalTTC)} TTC`} />
            <Stat icon={Percent} label="Marge brute HT" value={formatEuro(report.sales.marginHT)} hint={report.sales.marginRate !== null ? `${report.sales.marginRate.toFixed(1).replace(".", ",")} % du CA` : "—"} />
            <Stat icon={Receipt} label="Factures / avoirs" value={`${report.sales.invoices} / ${report.sales.creditNotes}`} />
            <Stat icon={ShoppingBag} label="Achats HT (réceptions)" value={formatEuro(report.purchases.totalHT)} />
            <Stat icon={Boxes} label="Valeur du stock HT" value={formatEuro(report.stock.valueHT)} hint={`${report.stock.products} produits`} />
            <Stat icon={Truck} label="Commandes livrées" value={String(report.deliveries.delivered)} hint={`dont ${report.deliveries.partial} partielle(s) – ${formatEuro(report.deliveries.valueTTC)} TTC`} />
            <Stat icon={AlertTriangle} label="Produits en rupture" value={String(report.stock.outOfStock)} hint="stock ≤ 0" />
            <Stat icon={Boxes} label="Stock dormant HT" value={formatEuro(report.stock.dormantValueHT)} hint={`${report.stock.dormantCount} produit(s) sans sortie`} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Chiffre d&apos;affaires HT par mois</CardTitle>
              <CardDescription>Le détail chiffré figure dans les tableaux ci-dessous et dans l&apos;export CSV.</CardDescription>
            </CardHeader>
            <CardContent><MonthlyColumns data={report.sales.byMonth} /></CardContent>
          </Card>

          <Tabs defaultValue="clients">
            <TabsList className="flex h-auto flex-wrap">
              <TabsTrigger value="clients">Par client</TabsTrigger>
              <TabsTrigger value="products">Par produit</TabsTrigger>
              <TabsTrigger value="suppliers">Achats par fournisseur</TabsTrigger>
              <TabsTrigger value="rotation">Rotation du stock</TabsTrigger>
              <TabsTrigger value="exports">Exports</TabsTrigger>
            </TabsList>
            <TabsContent value="clients" className="mt-4">
              <Table
                head={[{ label: "Client" }, { label: "Documents", right: true }, { label: "CA HT", right: true }]}
                rows={report.sales.byClient.map((c) => [c.clientName, c.documents, formatEuro(c.totalHT)])}
                empty="Aucune vente sur la période."
              />
            </TabsContent>
            <TabsContent value="products" className="mt-4">
              <Table
                head={[{ label: "Produit" }, { label: "Unités", right: true }, { label: "CA HT", right: true }, { label: "Marge HT", right: true }, { label: "Taux", right: true }]}
                rows={report.sales.byProduct.map((p) => [p.name, p.units, formatEuro(p.totalHT), formatEuro(p.marginHT), p.totalHT ? `${((p.marginHT / p.totalHT) * 100).toFixed(1)} %` : "—"])}
                empty="Aucune vente sur la période."
              />
            </TabsContent>
            <TabsContent value="suppliers" className="mt-4">
              <Table
                head={[{ label: "Fournisseur" }, { label: "Réceptions", right: true }, { label: "Achats HT", right: true }]}
                rows={report.purchases.bySupplier.map((s) => [s.name, s.receptions, formatEuro(s.totalHT)])}
                empty="Aucune réception validée sur la période."
              />
            </TabsContent>
            <TabsContent value="rotation" className="mt-4 space-y-6">
              <div>
                <h3 className="mb-2 font-semibold">Meilleures rotations</h3>
                <Table
                  head={[{ label: "Produit" }, { label: "Unités livrées", right: true }, { label: "Stock (unités)", right: true }, { label: "Jours de stock", right: true }]}
                  rows={report.stock.topRotation.map((r) => [r.name, r.deliveredUnits, r.stockUnits, r.daysOfStock ?? "—"])}
                  empty="Aucune livraison sur la période."
                />
              </div>
              <div>
                <h3 className="mb-2 font-semibold">
                  Stock dormant ({report.stock.dormantCount}) – {formatEuro(report.stock.dormantValueHT)} HT immobilisés
                </h3>
                <Table
                  head={[{ label: "Produit" }, { label: "Stock (unités)", right: true }, { label: "Valeur HT", right: true }]}
                  rows={report.stock.dormant.map((r) => [r.name, r.stockUnits, formatEuro(r.valueHT)])}
                  empty="Aucun produit dormant : tout le stock a tourné sur la période."
                />
              </div>
            </TabsContent>
            <TabsContent value="exports" className="mt-4">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { href: `/api/export/sales-by-client?${query}`, label: "Ventes par client (période)" },
                  { href: `/api/export/sales-by-product?${query}`, label: "Ventes par produit (période)" },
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

