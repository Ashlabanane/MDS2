"use client";

import { useState } from "react";
import Image from "next/image";
import useSWRInfinite from "swr/infinite";
import useSWR from "swr";
import { format } from "date-fns";
import { ArrowDownRight, ArrowUpRight, CalendarClock, Download, Eye, FileDown, History, Loader2, Package, Warehouse } from "lucide-react";
import { MOVEMENT_LABELS, type ActivityEntry, type Product, type Reception, type StockMovement } from "@/lib/types";
import { fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "../ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 100;


/** Liste paginée « charger plus » sur /api/history. */
function usePagedHistory<T extends { createdAt: string }>(kind: "movements" | "activity") {
  return useSWRInfinite<T[]>(
    (index, previous) => {
      if (previous && previous.length < PAGE_SIZE) return null;
      const before = previous?.at(-1)?.createdAt;
      return `/api/history?kind=${kind}&limit=${PAGE_SIZE}${before ? `&before=${encodeURIComponent(before)}` : ""}`;
    },
    fetcher,
    { revalidateFirstPage: true },
  );
}

function LoadMore({ pages, size, setSize, isValidating }: { pages?: unknown[][]; size: number; setSize: (n: number) => void; isValidating: boolean }) {
  const last = pages?.at(-1);
  if (!last || last.length < PAGE_SIZE) return null;
  return (
    <div className="py-3 text-center">
      <Button variant="outline" size="sm" onClick={() => setSize(size + 1)} disabled={isValidating}>
        {isValidating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Charger plus
      </Button>
    </div>
  );
}

export default function HistoryViewer({ receptions, products }: { receptions: Reception[]; products: Product[] }) {
  const [selectedReception, setSelectedReception] = useState<Reception | null>(null);
  const movements = usePagedHistory<StockMovement>("movements");
  const activity = usePagedHistory<ActivityEntry>("activity");
  const allReceptions = useSWR<Reception[]>("/api/receptions?all=1", fetcher);
  const validated = (allReceptions.data ?? receptions).filter((r) => r.status === "Validé");

  const downloadSlip = (reception: Reception) =>
    runAction(async () => {
      const { downloadReceptionSlipPdf } = await import("@/lib/pdf/history");
      await downloadReceptionSlipPdf(reception, products);
      return true;
    }, { error: "Génération du PDF impossible" });

  const movementRows = movements.data?.flat() ?? [];
  const activityRows = activity.data?.flat() ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Historique</CardTitle>
          <CardDescription>Chaque mouvement de stock est tracé : quantité, stock avant et après, auteur et origine.</CardDescription>
        </div>
        <Button variant="outline" asChild>
          <a href="/api/export/stock-movements" download>
            <FileDown className="mr-2 h-4 w-4" /> Exporter les mouvements (CSV)
          </a>
        </Button>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="movements">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="movements"><Package className="mr-2 h-4 w-4" />Mouvements de stock</TabsTrigger>
            <TabsTrigger value="activity"><History className="mr-2 h-4 w-4" />Modifications</TabsTrigger>
            <TabsTrigger value="receptions"><Warehouse className="mr-2 h-4 w-4" />Réceptions</TabsTrigger>
          </TabsList>

          <TabsContent value="movements" className="mt-4">
            <ScrollArea className="h-[60vh] rounded-md border">
              {movements.isLoading ? (
                <p className="py-10 text-center text-muted-foreground">Chargement…</p>
              ) : movementRows.length === 0 ? (
                <p className="py-10 text-center text-muted-foreground">Aucun mouvement enregistré.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="p-2">Date</th>
                      <th className="p-2">Produit</th>
                      <th className="p-2">Type</th>
                      <th className="p-2 text-right">Qté</th>
                      <th className="hidden p-2 text-right sm:table-cell">Avant → après</th>
                      <th className="hidden p-2 md:table-cell">Origine</th>
                      <th className="hidden p-2 md:table-cell">Par</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movementRows.map((m) => (
                      <tr key={m.id} className="border-t">
                        <td className="whitespace-nowrap p-2 tabular-nums">{format(new Date(m.createdAt), "dd/MM/yy HH:mm")}</td>
                        <td className="p-2 font-medium">{m.productName.toUpperCase()}</td>
                        <td className="p-2"><Badge variant="outline">{MOVEMENT_LABELS[m.type] ?? m.type}</Badge></td>
                        <td className={cn("p-2 text-right font-semibold tabular-nums", m.quantity < 0 ? "text-red-600" : "text-emerald-600")}>
                          <span className="inline-flex items-center gap-1">
                            {m.quantity < 0 ? <ArrowDownRight className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                            {m.quantity > 0 ? "+" : ""}
                            {m.quantity}
                          </span>
                        </td>
                        <td className="hidden p-2 text-right tabular-nums sm:table-cell">
                          {m.stockBefore} → <span className={cn(m.stockAfter < 0 && "font-bold text-red-600")}>{m.stockAfter}</span>
                        </td>
                        <td className="hidden p-2 text-muted-foreground md:table-cell">
                          {m.referenceLabel ?? m.note ?? "—"}
                          {m.referenceLabel && m.note && <span className="block text-xs">{m.note}</span>}
                          {!!m.attachments?.length && (
                            <span className="mt-1 flex flex-wrap gap-1">
                              {m.attachments.map((url, i) => (
                                <a key={url} href={url} target="_blank" rel="noreferrer" className="text-xs font-medium text-primary underline">
                                  Photo {i + 1}
                                </a>
                              ))}
                            </span>
                          )}
                        </td>
                        <td className="hidden p-2 text-muted-foreground md:table-cell">{m.userName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <LoadMore pages={movements.data} size={movements.size} setSize={movements.setSize} isValidating={movements.isValidating} />
            </ScrollArea>
          </TabsContent>

          <TabsContent value="activity" className="mt-4">
            <ScrollArea className="h-[60vh] rounded-md border p-3">
              <div className="space-y-2">
                {activityRows.length === 0 && !activity.isLoading && <p className="py-10 text-center text-muted-foreground">Aucune modification enregistrée.</p>}
                {activityRows.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-3 rounded-md border bg-card p-3">
                    <div className="pt-0.5 text-muted-foreground">
                      {entry.type === "location_update" ? <Warehouse className="h-5 w-5" /> : entry.type === "dlc_update" ? <CalendarClock className="h-5 w-5" /> : <Package className="h-5 w-5" />}
                    </div>
                    <div>
                      <p className="text-sm font-medium">{entry.details}</p>
                      <p className="text-xs text-muted-foreground">
                        Par {entry.userName} le {format(new Date(entry.createdAt), "dd/MM/yyyy HH:mm")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <LoadMore pages={activity.data} size={activity.size} setSize={activity.setSize} isValidating={activity.isValidating} />
            </ScrollArea>
          </TabsContent>

          <TabsContent value="receptions" className="mt-4">
            <ScrollArea className="h-[60vh] rounded-md border p-3">
              <div className="space-y-2">
                {validated.length === 0 && <p className="py-10 text-center text-muted-foreground">Aucune réception validée.</p>}
                {validated.map((reception) => (
                  <div key={reception.id} className="flex items-center justify-between rounded-md border bg-card p-3">
                    <div>
                      <p className="font-semibold">{reception.name?.toUpperCase() || `Réception n°${reception.number ?? reception.id.slice(0, 5)}`}</p>
                      <p className="text-sm text-muted-foreground">
                        Par {reception.creator} le {format(new Date(reception.validatedAt ?? reception.date), "dd/MM/yyyy")} – {reception.items.length} article(s)
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="icon" onClick={() => setSelectedReception(reception)} aria-label="Voir le détail">
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button variant="outline" size="icon" onClick={() => downloadSlip(reception)} aria-label="Télécharger le PDF">
                        <Download className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </CardContent>

      <Dialog open={!!selectedReception} onOpenChange={() => setSelectedReception(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedReception?.name ?? `Réception n°${selectedReception?.number ?? ""}`}</DialogTitle>
            <DialogDescription>
              Par {selectedReception?.creator} le {selectedReception ? format(new Date(selectedReception.date), "dd/MM/yyyy") : ""}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="mt-2 h-72">
            <div className="space-y-2 p-1">
              {selectedReception?.items.map((item) => {
                const product = products.find((p) => p.id === item.productId);
                return (
                  <div key={item.productId} className="flex items-center gap-4 rounded-md border p-2">
                    {product && <Image src={product.image} alt="" width={40} height={40} className="rounded-md object-cover" />}
                    <div>
                      <p className="font-semibold">{item.productName.toUpperCase()}</p>
                      <p className="text-sm">
                        Demandé : {item.quantity} – reçu : {item.receivedQuantity ?? item.quantity}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
