"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { format } from "date-fns";
import { Copy, Download, FileDown, FilePlus2, FileText, Import, MoreVertical, Pencil, Receipt, Search, Send, Trash2, Truck } from "lucide-react";
import type { BillingDocument, DocumentType, Order } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { useData } from "@/contexts/DataContext";
import { api, fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { formatEuro } from "@/lib/pricing";
import { normalizeString } from "@/lib/utils";
import { DOC_LABELS, DOC_TYPES, OrderPicker, StatusBadge, downloadDocument } from "@/components/billing/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import FullPageLoader from "@/components/layout/FullPageLoader";

const PAGE = 50;

export default function BillingPage() {
  const router = useRouter();
  const { userRole } = useAuth();
  const { settings } = useData();
  const [type, setType] = useState<DocumentType>("Facture");
  const [status, setStatus] = useState<"all" | "Brouillon" | "Finalisé">("all");
  const [year, setYear] = useState("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [importOpen, setImportOpen] = useState(false);
  const [importType, setImportType] = useState<DocumentType>("Facture");
  const [toDelete, setToDelete] = useState<BillingDocument | null>(null);
  // Liste allégée (sans les lignes) : le détail est chargé à l'ouverture ou au téléchargement.
  const documents = useSWR<BillingDocument[]>(userRole === "Patron" ? "/api/documents" : null, fetcher, { keepPreviousData: true });
  const archivedOrders = useSWR<Order[]>(importOpen ? "/api/orders?archived=1" : null, fetcher);

  // À l'ouverture, se placer sur le premier type qui contient des documents.
  const initialTypeChosen = useRef(false);
  useEffect(() => {
    if (initialTypeChosen.current || !documents.data) return;
    initialTypeChosen.current = true;
    if (!documents.data.some((d) => d.type === type)) {
      const first = DOC_TYPES.find((t) => documents.data!.some((d) => d.type === t));
      if (first) setType(first);
    }
  }, [documents.data, type]);
  useEffect(() => setLimit(PAGE), [type, status, year, search]);

  const counts = useMemo(() => {
    const map = new Map<DocumentType, number>();
    for (const d of documents.data ?? []) map.set(d.type, (map.get(d.type) ?? 0) + 1);
    return map;
  }, [documents.data]);

  const years = useMemo(
    () => [...new Set((documents.data ?? []).map((d) => new Date(d.date).getFullYear()))].sort((a, b) => b - a),
    [documents.data],
  );

  const list = useMemo(() => {
    const term = normalizeString(search.trim());
    return (documents.data ?? []).filter(
      (d) =>
        d.type === type &&
        (status === "all" || d.status === status) &&
        (year === "all" || new Date(d.date).getFullYear() === Number(year)) &&
        (!term || normalizeString(`${d.number ?? ""} ${d.reference} ${d.clientName}`).includes(term)),
    );
  }, [documents.data, type, status, year, search]);

  const summary = useMemo(() => {
    const finalized = list.filter((d) => d.status === "Finalisé");
    return {
      totalTTC: finalized.reduce((n, d) => n + d.totals.totalTTC, 0),
      totalHT: finalized.reduce((n, d) => n + d.totals.totalHT, 0),
      drafts: list.length - finalized.length,
    };
  }, [list]);

  if (userRole !== "Patron") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p>Réservé au profil Patron.</p>
        <Button asChild><Link href="/">Retour</Link></Button>
      </div>
    );
  }
  if (!documents.data && !documents.error) return <FullPageLoader label="Chargement des documents…" />;

  const open = (doc: BillingDocument) => router.push(`/billing/${doc.id}`);
  const download = (doc: BillingDocument) =>
    runAction(async () => {
      const full = await api.get<BillingDocument>(`/api/documents/${doc.id}`);
      await downloadDocument(full, settings);
      return true;
    }, { error: "Téléchargement impossible" });
  const createDraft = async (docType: DocumentType) => {
    const doc = await runAction(() => api.post<BillingDocument>("/api/documents", { type: docType }), { error: "Création impossible" });
    if (doc) open(doc);
  };
  const derive = async (doc: BillingDocument, target: DocumentType) => {
    const created = await runAction(() => api.post<BillingDocument>(`/api/documents/${doc.id}/derive`, { type: target }), {
      success: `Brouillon de ${DOC_LABELS[target].singular} créé.`,
      error: "Création impossible",
    });
    if (created) open(created);
  };
  const importOrders = async (orderIds: string[]) => {
    const created = await runAction(() => api.post<BillingDocument>("/api/documents/from-orders", { orderIds, type: importType }), {
      success: "Brouillon créé à partir des commandes.",
      error: "Import impossible",
    });
    setImportOpen(false);
    if (created) open(created);
  };
  const remove = async (doc: BillingDocument) => {
    const ok = await runAction(() => api.del(`/api/documents/${doc.id}`), { success: "Brouillon supprimé.", error: "Suppression impossible" });
    setToDelete(null);
    if (ok) void documents.mutate();
  };

  const showAmounts = type !== "Bon de livraison";

  return (
    <div className="container mx-auto space-y-4 p-3 sm:space-y-6 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-center gap-2 border-b pb-3 sm:gap-3 sm:pb-4">
        <h1 className="flex-1 text-xl font-bold sm:text-3xl">Facturation</h1>
        <Button variant="outline" asChild className="hidden sm:inline-flex">
          <a href="/api/export/documents" download><FileDown className="mr-2 h-4 w-4" />Export CSV</a>
        </Button>
        <Button variant="outline" onClick={() => setImportOpen(true)} aria-label="Créer depuis des commandes">
          <Import className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">Depuis des commandes</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button><FilePlus2 className="mr-2 h-4 w-4" />Nouveau</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => createDraft("Devis")}><FileText className="mr-2 h-4 w-4" />Devis</DropdownMenuItem>
            <DropdownMenuItem onClick={() => createDraft("Facture")}><Receipt className="mr-2 h-4 w-4" />Facture</DropdownMenuItem>
            <DropdownMenuItem onClick={() => createDraft("Bon de livraison")}><Truck className="mr-2 h-4 w-4" />Bon de livraison</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Un avoir se crée depuis une facture finalisée.</DropdownMenuLabel>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <Tabs value={type} onValueChange={(v) => setType(v as DocumentType)}>
        <TabsList className="grid h-auto w-full grid-cols-4 sm:inline-flex sm:w-auto">
          {DOC_TYPES.map((t) => (
            <TabsTrigger key={t} value={t} className="gap-1 px-1 text-xs sm:px-3 sm:text-sm">
              <span className="truncate">{t === "Bon de livraison" ? "BL" : DOC_LABELS[t].plural}</span>
              {!!counts.get(t) && <span className="rounded-full bg-muted-foreground/15 px-1.5 text-[11px] tabular-nums">{counts.get(t)}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Numéro, référence ou client…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
            <SelectTrigger className="sm:w-40" aria-label="Statut"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les statuts</SelectItem>
              <SelectItem value="Brouillon">Brouillons</SelectItem>
              <SelectItem value="Finalisé">Finalisés</SelectItem>
            </SelectContent>
          </Select>
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="sm:w-36" aria-label="Année"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toutes années</SelectItem>
              {years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Documents</p><p className="text-lg font-semibold tabular-nums">{list.length}</p></CardContent></Card>
        <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Brouillons</p><p className="text-lg font-semibold tabular-nums">{summary.drafts}</p></CardContent></Card>
        {showAmounts && (
          <>
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Total HT finalisé</p><p className="text-lg font-semibold tabular-nums">{formatEuro(summary.totalHT)}</p></CardContent></Card>
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Total TTC finalisé</p><p className="text-lg font-semibold tabular-nums">{formatEuro(summary.totalTTC)}</p></CardContent></Card>
          </>
        )}
      </div>

      {list.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">Aucun document dans cette vue.</p>
      ) : (
        <Card>
          <CardContent className="p-0">
            <table className="w-full table-fixed text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="w-[34%] p-3 sm:w-40">Numéro</th>
                  <th className="p-3">Client</th>
                  <th className="hidden p-3 lg:table-cell">Référence</th>
                  <th className="hidden w-28 p-3 sm:table-cell">Date</th>
                  {showAmounts && <th className="w-28 p-3 text-right sm:w-32">Total TTC</th>}
                  <th className="hidden w-28 p-3 sm:table-cell">Statut</th>
                  <th className="w-12 p-1"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, limit).map((d) => (
                  <tr key={d.id} className="cursor-pointer border-b last:border-0 hover:bg-muted/40" onClick={() => open(d)}>
                    <td className="p-3 align-top">
                      <span className="block truncate font-medium tabular-nums">{d.number ?? "Brouillon"}</span>
                      <span className="block text-xs text-muted-foreground sm:hidden">{format(new Date(d.date), "dd/MM/yy")}</span>
                    </td>
                    <td className="p-3 align-top">
                      <span className="block truncate">{d.clientName || <span className="italic text-muted-foreground">Sans client</span>}</span>
                      <span className="block truncate text-xs text-muted-foreground lg:hidden">{d.reference}</span>
                    </td>
                    <td className="hidden truncate p-3 text-muted-foreground lg:table-cell">{d.reference}</td>
                    <td className="hidden p-3 tabular-nums sm:table-cell">{format(new Date(d.date), "dd/MM/yyyy")}</td>
                    {showAmounts && (
                      <td className="p-3 text-right align-top font-semibold tabular-nums">
                        {formatEuro(d.totals.totalTTC)}
                        {d.status !== "Finalisé" && <span className="block text-xs font-normal text-muted-foreground sm:hidden">brouillon</span>}
                      </td>
                    )}
                    <td className="hidden p-3 sm:table-cell"><StatusBadge doc={d} /></td>
                    <td className="p-1 text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-10 w-10" aria-label="Actions"><MoreVertical className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => open(d)}><Pencil className="mr-2 h-4 w-4" />{d.status === "Finalisé" ? "Consulter" : "Modifier"}</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => download(d)}><Download className="mr-2 h-4 w-4" />Télécharger le PDF</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => derive(d, d.type)}><Copy className="mr-2 h-4 w-4" />Dupliquer</DropdownMenuItem>
                          {d.type === "Devis" && <DropdownMenuItem onClick={() => derive(d, "Facture")}><Send className="mr-2 h-4 w-4" />Transformer en facture</DropdownMenuItem>}
                          {(d.type === "Devis" || d.type === "Facture") && <DropdownMenuItem onClick={() => derive(d, "Bon de livraison")}><Truck className="mr-2 h-4 w-4" />Créer le bon de livraison</DropdownMenuItem>}
                          {d.type === "Facture" && d.status === "Finalisé" && <DropdownMenuItem onClick={() => derive(d, "Avoir")}><Receipt className="mr-2 h-4 w-4" />Créer un avoir</DropdownMenuItem>}
                          {d.status !== "Finalisé" && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="text-destructive" onClick={() => setToDelete(d)}><Trash2 className="mr-2 h-4 w-4" />Supprimer le brouillon</DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length > limit && (
              <Button variant="ghost" className="w-full rounded-t-none border-t" onClick={() => setLimit((n) => n + PAGE * 2)}>
                Afficher plus ({list.length - limit} restant{list.length - limit > 1 ? "s" : ""})
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Créer un document depuis des commandes</DialogTitle>
            <DialogDescription>Les quantités livrées sont reprises pour les commandes livrées ; les lignes identiques sont regroupées.</DialogDescription>
          </DialogHeader>
          <Select value={importType} onValueChange={(v) => setImportType(v as DocumentType)}>
            <SelectTrigger aria-label="Type de document"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Devis">Devis</SelectItem>
              <SelectItem value="Facture">Facture</SelectItem>
              <SelectItem value="Bon de livraison">Bon de livraison</SelectItem>
            </SelectContent>
          </Select>
          {archivedOrders.data ? (
            <OrderPicker orders={archivedOrders.data} onConfirm={importOrders} />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">Chargement des commandes…</p>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce brouillon ?</AlertDialogTitle>
            <AlertDialogDescription>Seuls les brouillons peuvent être supprimés. Les documents finalisés sont conservés.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && remove(toDelete)}>Supprimer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
