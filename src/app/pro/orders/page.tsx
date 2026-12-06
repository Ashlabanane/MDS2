"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { CalendarDays, Check, ChevronRight, Download, FileText, History, RotateCcw, Trash2 } from "lucide-react";
import { usePro } from "@/components/pro/ProContext";
import { api, fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { withDefaults } from "@/lib/defaults";
import { computeTotals, formatEuro, lineTotalTTC } from "@/lib/pricing";
import type { BillingDocument, Order } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const STEPS = ["Envoyée", "Validée", "Livrée"] as const;
const stepIndex = (o: Order) => (o.status === "Livré" ? 2 : o.status === "Validé" ? 1 : o.status === "En attente" ? 0 : -1);

function StatusTimeline({ order }: { order: Order }) {
  if (order.status === "Refusé") return <Badge variant="destructive">Refusée</Badge>;
  if (order.status === "Panier") return <Badge variant="secondary">Panier enregistré</Badge>;
  const current = stepIndex(order);
  return (
    <ol className="flex items-center gap-1 text-xs" aria-label={`Statut : ${order.status}`}>
      {STEPS.map((label, i) => (
        <li key={label} className="flex items-center gap-1">
          <span className={cn("flex h-5 w-5 items-center justify-center rounded-full border text-[10px]", i <= current ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}>
            {i <= current ? <Check className="h-3 w-3" /> : i + 1}
          </span>
          <span className={cn(i <= current ? "font-semibold" : "text-muted-foreground")}>{label}</span>
          {i < STEPS.length - 1 && <span className={cn("mx-0.5 h-px w-3 bg-border sm:w-5", i < current && "bg-primary")} />}
        </li>
      ))}
    </ol>
  );
}

function Empty({ text, loading }: { text: string; loading: boolean }) {
  return (
    <div className="flex flex-col items-center py-16 text-center">
      <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <History className="h-7 w-7" aria-hidden />
      </span>
      <p className="text-sm text-muted-foreground">{loading ? "Chargement…" : text}</p>
      {!loading && <Button asChild variant="outline" className="mt-4"><Link href="/pro">Voir le catalogue</Link></Button>}
    </div>
  );
}

export default function ProOrdersPage() {
  const router = useRouter();
  const { withClient, products, productsById, addLines, info, orders, ordersLoading, refreshOrders } = usePro();
  const documents = useSWR<BillingDocument[]>(withClient("/api/pro/documents"), fetcher);
  const [detail, setDetail] = useState<Order | null>(null);

  const orderTotal = (o: Order) => {
    const delivered = o.status === "Livré";
    return computeTotals(
      o.items.map((i) => ({
        totalTTC: lineTotalTTC({ ...i, originalQuantity: delivered ? i.deliveredQuantity ?? i.originalQuantity : i.originalQuantity }, productsById.get(i.productId)),
        tva: i.tva,
      })),
    ).totalTTC;
  };

  const reorder = (o: Order) => {
    const added = addLines(o.items.map((i) => ({ productId: i.productId, quantity: i.originalQuantity })));
    void runAction(async () => {
      if (!added) throw new Error("Ces produits ne sont plus disponibles dans votre catalogue.");
      return true;
    }, {}).then((ok) => ok && router.push("/pro/cart"));
  };

  const removeCart = async (o: Order) => {
    const ok = await runAction(() => api.del(withClient(`/api/pro/orders/${o.id}`)), {});
    if (ok) void refreshOrders();
    setDetail(null);
  };

  const downloadQuote = (o: Order) =>
    runAction(async () => {
      const { downloadOrderPdf } = await import("@/lib/pdf/orders");
      if (!info) throw new Error("Informations non chargées.");
      await downloadOrderPdf({ order: o, products, company: info.company, client: info.client, kind: "devis" });
      return true;
    }, { error: "Génération du PDF impossible" });

  const downloadDocument = (d: BillingDocument) =>
    runAction(async () => {
      const { downloadDocumentPdf } = await import("@/lib/pdf/documents");
      await downloadDocumentPdf(d, withDefaults({ company: info?.company, invoice: info?.invoice }));
      return true;
    }, { error: "Génération du PDF impossible" });

  const { current, history } = useMemo(
    () => ({
      current: orders.filter((o) => ["Panier", "En attente", "Validé"].includes(o.status)),
      history: orders.filter((o) => ["Livré", "Refusé"].includes(o.status)),
    }),
    [orders],
  );

  const renderOrders = (items: Order[], empty: string) =>
    items.length === 0 ? (
      <Empty text={empty} loading={ordersLoading} />
    ) : (
      <Card className="divide-y overflow-hidden">
        {items.map((o) => (
          <button key={o.id} type="button" onClick={() => setDetail(o)} className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-accent/50">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="font-semibold">Commande n°{o.number}</p>
                <p className="font-semibold tabular-nums">{formatEuro(orderTotal(o))}</p>
              </div>
              <p className="text-xs text-muted-foreground">
                {o.status === "Livré" && o.deliveredAt
                  ? `Livrée le ${format(new Date(o.deliveredAt), "d MMMM yyyy", { locale: fr })}`
                  : format(new Date(o.date), "d MMMM yyyy", { locale: fr })}{" "}
                · {o.items.length} produit{o.items.length > 1 ? "s" : ""}
                {o.requestedDeliveryDate && (
                  <span className="ml-1 inline-flex items-center gap-1">
                    · <CalendarDays className="h-3 w-3" />livraison le {format(new Date(o.requestedDeliveryDate), "d MMM", { locale: fr })}
                  </span>
                )}
              </p>
              <StatusTimeline order={o} />
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        ))}
      </Card>
    );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold sm:text-3xl">Mes commandes</h1>
      <Tabs defaultValue="current">
        <TabsList className="grid h-11 w-full grid-cols-3">
          <TabsTrigger value="current">En cours{current.length ? ` (${current.length})` : ""}</TabsTrigger>
          <TabsTrigger value="history">Historique</TabsTrigger>
          <TabsTrigger value="documents">Factures</TabsTrigger>
        </TabsList>
        <TabsContent value="current" className="mt-4">{renderOrders(current, "Aucune commande en cours.")}</TabsContent>
        <TabsContent value="history" className="mt-4">{renderOrders(history, "Aucune commande passée pour le moment.")}</TabsContent>
        <TabsContent value="documents" className="mt-4">
          {(documents.data ?? []).length === 0 ? (
            <Empty text="Aucune facture pour le moment." loading={documents.isLoading} />
          ) : (
            <Card className="divide-y overflow-hidden">
              {(documents.data ?? []).map((d) => (
                <div key={d.id} className="flex items-center gap-3 p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                    <FileText className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{d.type} {d.number}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(d.date), "d MMMM yyyy", { locale: fr })} · {formatEuro(d.totals.totalTTC)} TTC
                      {d.dueDate && ` · échéance ${format(new Date(d.dueDate), "d MMM yyyy", { locale: fr })}`}
                    </p>
                  </div>
                  <Button variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => downloadDocument(d)} aria-label={`Télécharger ${d.type} ${d.number ?? ""}`}>
                    <Download className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="flex max-h-[100dvh] max-w-2xl flex-col">
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>Commande n°{detail?.number}</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2">
                {detail && <StatusTimeline order={detail} />}
                {detail && (
                  <p>
                    {detail.status === "Livré" && detail.deliveredAt
                      ? `Livrée le ${format(new Date(detail.deliveredAt), "EEEE d MMMM yyyy", { locale: fr })}`
                      : format(new Date(detail.date), "EEEE d MMMM yyyy", { locale: fr })}
                  </p>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-background text-left text-xs uppercase text-muted-foreground">
                <tr><th className="py-2 pr-2">Produit</th><th className="p-2 text-right">Cdé</th><th className="p-2 text-right">Livré</th><th className="py-2 pl-2 text-right">Total</th></tr>
              </thead>
              <tbody>
                {detail?.items.map((i) => {
                  const delivered = detail.status === "Livré" ? i.deliveredQuantity ?? i.originalQuantity : undefined;
                  return (
                    <tr key={`${i.productId}-${i.orderAsUnits}`} className="border-t">
                      <td className="py-2 pr-2">{i.productName}</td>
                      <td className="p-2 text-right tabular-nums">{i.originalQuantity}</td>
                      <td className={cn("p-2 text-right tabular-nums", delivered !== undefined && delivered < i.originalQuantity && "font-semibold text-orange-600")}>{delivered ?? "—"}</td>
                      <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{formatEuro(lineTotalTTC({ ...i, originalQuantity: delivered ?? i.originalQuantity }, productsById.get(i.productId)))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {detail?.note && <p className="mt-3 rounded-lg bg-muted p-3 text-sm"><strong>Note :</strong> {detail.note}</p>}
          </div>
          {detail && (
            <DialogFooter className="flex-row flex-wrap gap-2 border-t pt-3 sm:justify-between">
              <p className="mr-auto self-center text-lg font-bold tabular-nums">{formatEuro(orderTotal(detail))} <span className="text-xs font-normal text-muted-foreground">TTC</span></p>
              <div className="flex flex-wrap gap-2">
                {detail.status === "Panier" && (
                  <Button variant="ghost" className="text-destructive" onClick={() => removeCart(detail)}><Trash2 className="mr-2 h-4 w-4" />Supprimer</Button>
                )}
                <Button variant="outline" onClick={() => downloadQuote(detail)}><Download className="mr-2 h-4 w-4" />Devis PDF</Button>
                <Button onClick={() => reorder(detail)}><RotateCcw className="mr-2 h-4 w-4" />Recommander</Button>
              </div>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
