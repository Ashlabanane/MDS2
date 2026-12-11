"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import useSWR from "swr";
import { format } from "date-fns";
import { ArrowLeft, Copy, Download, Lock, Plus, Receipt, Save, Send, Tags, Trash2, Truck, UserPlus } from "lucide-react";
import type { BillingDocument, DocumentItem, DocumentType, Product, Tva } from "@/lib/types";
import { useData } from "@/contexts/DataContext";
import { api, fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { calculateMargin, clientUnitPrice, computeTotals, formatEuro, getPriceHT, lineTotalTTC, sellingPriceForMargin } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { DOC_LABELS, ProductPicker, StatusBadge, downloadDocument } from "@/components/billing/shared";
import FullPageLoader from "@/components/layout/FullPageLoader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type Draft = { reference: string; clientId: string; notes: string; items: DocumentItem[] };

function NewClientDialog({ onCreated }: { onCreated: (id: string) => void }) {
  const { refresh } = useData();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", address: "", postalCode: "", city: "", phone: "", email: "", siret: "", tvaIntra: "" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const submit = async () => {
    const client = await runAction(() => api.post<{ id: string }>("/api/clients", form), { error: "Création du client impossible" });
    if (client) {
      await refresh.clients();
      onCreated(client.id);
      setOpen(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="icon" onClick={() => setOpen(true)} aria-label="Nouveau client"><UserPlus className="h-4 w-4" /></Button>
      <DialogContent>
        <DialogHeader><DialogTitle>Nouveau client</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div><Label htmlFor="nc-name">Nom</Label><Input id="nc-name" value={form.name} onChange={set("name")} /></div>
          <div><Label htmlFor="nc-address">Adresse</Label><Input id="nc-address" value={form.address} onChange={set("address")} /></div>
          <div className="grid grid-cols-3 gap-2">
            <div><Label htmlFor="nc-cp">Code postal</Label><Input id="nc-cp" value={form.postalCode} onChange={set("postalCode")} /></div>
            <div className="col-span-2"><Label htmlFor="nc-city">Ville</Label><Input id="nc-city" value={form.city} onChange={set("city")} /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><Label htmlFor="nc-phone">Téléphone</Label><Input id="nc-phone" value={form.phone} onChange={set("phone")} /></div>
            <div><Label htmlFor="nc-email">E-mail</Label><Input id="nc-email" value={form.email} onChange={set("email")} /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><Label htmlFor="nc-siret">SIRET</Label><Input id="nc-siret" value={form.siret} onChange={set("siret")} /></div>
            <div><Label htmlFor="nc-tva">TVA intracom.</Label><Input id="nc-tva" value={form.tvaIntra} onChange={set("tvaIntra")} /></div>
          </div>
        </div>
        <DialogFooter><Button onClick={submit} disabled={!form.name.trim()}>Enregistrer</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ItemRow({
  item,
  product,
  vatRates,
  showPrices,
  onChange,
  onRemove,
  onSaveInvoiceName,
  onSavePurchasePrice,
}: {
  item: DocumentItem;
  product?: Product;
  vatRates: Tva[];
  showPrices: boolean;
  onChange: (patch: Partial<DocumentItem>) => void;
  onRemove: () => void;
  onSaveInvoiceName: () => void;
  onSavePurchasePrice: (purchasePrice: number) => Promise<unknown>;
}) {
  const margin = calculateMargin(item.sellingPrice, product?.purchasePrice, item.tva);
  // Prix d'achat modifiable (ou à compléter) sans quitter la facture : il est enregistré sur la fiche produit.
  const [paDraft, setPaDraft] = useState<string | null>(null);
  const savePa = async () => {
    const value = parseFloat((paDraft ?? "").replace(",", "."));
    if (!(value > 0)) return;
    await onSavePurchasePrice(Math.round(value * 1000) / 1000);
    setPaDraft(null);
  };
  const [marginText, setMarginText] = useState<string | null>(null);
  const total = lineTotalTTC(item, product);
  const isPack = !!product?.isPack && !!product.packQuantity;
  return (
    <div className="grid grid-cols-12 items-center gap-2 border-b py-2 last:border-0">
      <div className="col-span-12 space-y-1 md:col-span-4">
        <Input value={item.productName} onChange={(e) => onChange({ productName: e.target.value })} aria-label="Désignation" className="font-medium" />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {showPrices && product && paDraft === null && (
            <button
              type="button"
              className={cn("underline decoration-dotted underline-offset-2", !product.purchasePrice && "font-medium text-red-600")}
              onClick={() => setPaDraft(product.purchasePrice ? String(product.purchasePrice) : "")}
              title="Modifier le prix d'achat HT (enregistré sur la fiche produit)"
            >
              {product.purchasePrice ? `PA HT ${product.purchasePrice.toFixed(3)} €` : "Prix d'achat manquant – l'ajouter"}
            </button>
          )}
          {showPrices && product && paDraft !== null && (
            <span className="flex items-center gap-1">
              <Input
                type="number"
                step="0.001"
                min={0}
                inputMode="decimal"
                value={paDraft}
                onChange={(e) => setPaDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void savePa();
                  if (e.key === "Escape") setPaDraft(null);
                }}
                className="h-8 w-24"
                aria-label="Prix d'achat HT unitaire"
                autoFocus
              />
              <span>€ HT</span>
              <Button type="button" size="sm" className="h-8" onClick={() => void savePa()} disabled={!(parseFloat((paDraft ?? "").replace(",", ".")) > 0)}>OK</Button>
              <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setPaDraft(null)}>Annuler</Button>
            </span>
          )}
          {product && item.productName !== (product.invoiceName ?? product.name).toUpperCase() && (
            <button type="button" className="text-primary underline" onClick={onSaveInvoiceName}>Mémoriser ce libellé</button>
          )}
        </div>
      </div>
      <div className="col-span-4 md:col-span-2">
        {product?.isPricePerKg ? (
          <div className="relative">
            <Input type="number" step="any" value={item.actualWeight ?? ""} onChange={(e) => onChange({ actualWeight: e.target.value === "" ? undefined : parseFloat(e.target.value) })} aria-label="Poids (kg)" className="pr-8" />
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">kg</span>
          </div>
        ) : (
          <Input type="number" value={item.originalQuantity} onChange={(e) => onChange({ originalQuantity: parseFloat(e.target.value) || 0 })} aria-label="Quantité" />
        )}
        {isPack && (
          <button type="button" className="mt-1 text-xs text-primary underline" onClick={() => onChange({ orderAsUnits: !item.orderAsUnits })}>
            {item.orderAsUnits ? "à l'unité" : `pack(s) de ${product?.packQuantity}`}
          </button>
        )}
      </div>
      {showPrices && (
        <>
          <div className="col-span-4 md:col-span-2">
            <Input type="number" step="0.001" value={item.sellingPrice} onChange={(e) => { setMarginText(null); onChange({ sellingPrice: parseFloat(e.target.value) || 0 }); }} aria-label="Prix unitaire TTC" className={cn(!item.sellingPrice && "border-red-500")} />
            <span className="text-xs text-muted-foreground">PU TTC{product?.isPricePerKg ? " / kg" : ""}</span>
          </div>
          <div className="col-span-4 md:col-span-1">
            <Input
              value={marginText ?? (isNaN(margin) ? "" : margin.toFixed(1))}
              onChange={(e) => {
                setMarginText(e.target.value);
                const m = parseFloat(e.target.value.replace(",", "."));
                if (!isNaN(m) && product?.purchasePrice !== undefined && m < 100) onChange({ sellingPrice: Math.round(sellingPriceForMargin(product.purchasePrice, m, item.tva) * 1000) / 1000 });
              }}
              aria-label="Marge %"
              className={cn(!isNaN(margin) && margin < 5 && "bg-red-50", !isNaN(margin) && margin > 10 && "bg-emerald-50")}
            />
            <span className="text-xs text-muted-foreground">Marge %</span>
          </div>
          <div className="col-span-6 md:col-span-1">
            <Select value={item.tva} onValueChange={(v) => onChange({ tva: v as Tva })}>
              <SelectTrigger aria-label="TVA"><SelectValue /></SelectTrigger>
              <SelectContent>{vatRates.map((r) => <SelectItem key={r} value={r}>{r.replace(".", ",")} %</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="col-span-4 text-right font-semibold tabular-nums md:col-span-1">{formatEuro(total)}</div>
        </>
      )}
      <div className={cn("col-span-2 text-right md:col-span-1", !showPrices && "md:col-span-6")}>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="icon" className="text-destructive" aria-label="Supprimer la ligne"><Trash2 className="h-4 w-4" /></Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer cette ligne ?</AlertDialogTitle>
              <AlertDialogDescription>{item.productName} sera retiré du document.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <AlertDialogAction onClick={onRemove}>Supprimer</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

export default function DocumentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { products, clients, settings, refresh, isLoading: dataLoading } = useData();
  const { data: doc, error, mutate } = useSWR<BillingDocument>(`/api/documents/${id}`, fetcher);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saveClientPrices, setSaveClientPrices] = useState(true);

  useEffect(() => {
    if (doc && !dirty) setDraft({ reference: doc.reference, clientId: doc.clientId ?? "", notes: doc.notes ?? "", items: doc.items });
  }, [doc, dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const client = clients.find((c) => c.id === draft?.clientId);
  const totals = useMemo(
    () => computeTotals((draft?.items ?? []).map((i) => ({ totalTTC: lineTotalTTC(i, productsById.get(i.productId)), tva: i.tva }))),
    [draft?.items, productsById],
  );

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p>Document introuvable.</p>
        <Button asChild><Link href="/billing">Retour à la facturation</Link></Button>
      </div>
    );
  }
  if (!doc || !draft || dataLoading) return <FullPageLoader label="Chargement du document…" />;

  const locked = doc.status === "Finalisé";
  const showPrices = doc.type !== "Bon de livraison";
  const update = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch });
    setDirty(true);
  };
  const updateItem = (index: number, patch: Partial<DocumentItem>) => update({ items: draft.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) });

  // La fenêtre reste ouverte : on enchaîne les ajouts ; un produit déjà présent voit sa quantité augmenter.
  const addProduct = (product: Product) => {
    const existing = draft.items.findIndex((i) => i.productId === product.id && !!i.orderAsUnits === !product.isPack);
    if (existing > -1) {
      updateItem(existing, { originalQuantity: draft.items[existing].originalQuantity + 1 });
      return;
    }
    update({
      items: [
        ...draft.items,
        {
          productId: product.id,
          productName: (product.invoiceName || product.name).toUpperCase(),
          originalQuantity: 1,
          sellingPrice: clientUnitPrice(product, client),
          tva: product.tva ?? settings.defaultVatRate,
          orderAsUnits: !product.isPack,
        },
      ],
    });
  };

  const applyClientPrices = () => {
    if (!client) return;
    update({
      items: draft.items.map((item) => {
        const product = productsById.get(item.productId);
        return product ? { ...item, sellingPrice: clientUnitPrice(product, client) } : item;
      }),
    });
  };

  const save = async () => {
    setSaving(true);
    const saved = await runAction(
      () => api.patch<BillingDocument>(`/api/documents/${doc.id}`, { reference: draft.reference, clientId: draft.clientId || null, notes: draft.notes, items: draft.items }),
      { error: "Enregistrement impossible" },
    );
    setSaving(false);
    if (saved) {
      setDirty(false);
      await mutate(saved, { revalidate: false });
    }
    return saved;
  };

  const finalize = async () => {
    if (dirty && !(await save())) return;
    const finalized = await runAction(() => api.post<BillingDocument>(`/api/documents/${doc.id}/finalize`, { saveCustomPrices: saveClientPrices }), {
      error: "Finalisation impossible",
    });
    if (finalized) {
      await mutate(finalized, { revalidate: false });
      if (saveClientPrices) void refresh.clients();
      void downloadDocument(finalized, settings);
    }
  };

  const derive = async (target: DocumentType) => {
    const created = await runAction(() => api.post<BillingDocument>(`/api/documents/${doc.id}/derive`, { type: target }), { error: "Création impossible" });
    if (created) router.push(`/billing/${created.id}`);
  };

  const saveInvoiceName = async (item: DocumentItem) => {
    const ok = await runAction(() => api.patch(`/api/products/${item.productId}`, { invoiceName: item.productName }), {});
    if (ok) void refresh.products();
  };

  const title = `${doc.type === "Bon de livraison" ? "Bon de livraison" : doc.type} ${doc.number ?? "(brouillon)"}`;

  return (
    <div className="container mx-auto space-y-6 p-4 pb-28 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-center gap-3 border-b pb-4">
        <Button variant="outline" size="icon" asChild aria-label="Retour"><Link href="/billing"><ArrowLeft className="h-4 w-4" /></Link></Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground">
            {locked ? `Émis le ${format(new Date(doc.date), "dd/MM/yyyy")}${doc.dueDate ? ` – échéance ${format(new Date(doc.dueDate), "dd/MM/yyyy")}` : ""}` : "Le numéro est attribué à la finalisation."}
          </p>
        </div>
        <StatusBadge doc={doc} />
        <Button variant="outline" onClick={() => downloadDocument({ ...doc, ...(locked ? {} : { ...draft, clientName: client?.name ?? "", totals }) }, settings)}>
          <Download className="mr-2 h-4 w-4" />PDF
        </Button>
        {locked && (
          <>
            <Button variant="outline" onClick={() => derive(doc.type)}><Copy className="mr-2 h-4 w-4" />Dupliquer</Button>
            {doc.type === "Devis" && <Button variant="outline" onClick={() => derive("Facture")}><Send className="mr-2 h-4 w-4" />Facturer</Button>}
            {(doc.type === "Devis" || doc.type === "Facture") && <Button variant="outline" onClick={() => derive("Bon de livraison")}><Truck className="mr-2 h-4 w-4" />BL</Button>}
            {doc.type === "Facture" && <Button onClick={() => derive("Avoir")}><Receipt className="mr-2 h-4 w-4" />Créer un avoir</Button>}
          </>
        )}
      </header>

      {locked && (
        <p className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <Lock className="h-4 w-4" />
          Document finalisé : il ne peut plus être modifié ni supprimé.{doc.type === "Facture" && " Pour le corriger, créez un avoir."}
        </p>
      )}

      <Card>
        <CardHeader><CardTitle className="text-lg">{DOC_LABELS[doc.type].singular[0].toUpperCase() + DOC_LABELS[doc.type].singular.slice(1)}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="client">Client</Label>
            {locked ? (
              <p className="font-medium">{doc.clientName}</p>
            ) : (
              <div className="flex gap-2">
                <Select value={draft.clientId} onValueChange={(v) => update({ clientId: v })}>
                  <SelectTrigger id="client"><SelectValue placeholder="Choisir un client" /></SelectTrigger>
                  <SelectContent>{clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select>
                <NewClientDialog onCreated={(cid) => update({ clientId: cid })} />
              </div>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="reference">Référence (bon de commande client, chantier…)</Label>
            <Input id="reference" value={draft.reference} onChange={(e) => update({ reference: e.target.value })} disabled={locked} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="notes">Mentions / notes</Label>
            <Textarea id="notes" value={draft.notes} onChange={(e) => update({ notes: e.target.value })} disabled={locked} rows={2} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg">Lignes ({draft.items.length})</CardTitle>
          {!locked && (
            <div className="flex gap-2">
              {showPrices && <Button variant="outline" onClick={applyClientPrices} disabled={!client}><Tags className="mr-2 h-4 w-4" />Prix du client</Button>}
              <Button onClick={() => setPickerOpen(true)}><Plus className="mr-2 h-4 w-4" />Ajouter un produit</Button>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {draft.items.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">Aucune ligne. Ajoutez des produits ou créez le document depuis des commandes.</p>
          ) : locked ? (
            <div className="-mx-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2">Désignation</th><th className="p-2 text-right">Qté</th>{showPrices && <><th className="hidden p-2 text-right sm:table-cell">PU HT</th><th className="hidden p-2 text-right sm:table-cell">TVA</th><th className="p-2 text-right">Total TTC</th></>}</tr>
              </thead>
              <tbody>
                {doc.items.map((i) => (
                  <tr key={`${i.productId}-${i.orderAsUnits}`} className="border-t">
                    <td className="p-2">{i.productName}</td>
                    <td className="p-2 text-right tabular-nums">{i.isPricePerKg && i.actualWeight ? `${i.actualWeight} kg` : i.originalQuantity}{i.packQuantity && !i.orderAsUnits ? ` × ${i.packQuantity}` : ""}</td>
                    {showPrices && (
                      <>
                        <td className="hidden p-2 text-right tabular-nums sm:table-cell">{formatEuro(getPriceHT(i.sellingPrice, i.tva), 3)}</td>
                        <td className="hidden p-2 text-right sm:table-cell">{i.tva.replace(".", ",")} %</td>
                        <td className="whitespace-nowrap p-2 text-right font-semibold tabular-nums">{formatEuro(lineTotalTTC(i))}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            draft.items.map((item, index) => (
              <ItemRow
                key={`${item.productId}-${index}`}
                item={item}
                product={productsById.get(item.productId)}
                vatRates={settings.vatRates}
                showPrices={showPrices}
                onChange={(patch) => updateItem(index, patch)}
                onRemove={() => update({ items: draft.items.filter((_, i) => i !== index) })}
                onSaveInvoiceName={() => saveInvoiceName(item)}
                onSavePurchasePrice={async (purchasePrice) => {
                  const ok = await runAction(() => api.patch(`/api/products/${item.productId}`, { purchasePrice }), { error: "Enregistrement du prix d'achat impossible" });
                  if (ok) await refresh.products();
                }}
              />
            ))
          )}
        </CardContent>
      </Card>

      {showPrices && (
        <div className="flex justify-end">
          <div className="w-full space-y-1 text-right tabular-nums sm:w-72">
            <p>Total HT : <span className="font-semibold">{formatEuro(locked ? doc.totals.totalHT : totals.totalHT)}</span></p>
            {Object.entries(locked ? doc.totals.taxes : totals.taxes).map(([rate, amount]) => (
              <p key={rate} className="text-sm text-muted-foreground">dont TVA {rate.replace(".", ",")} % : {formatEuro(amount)}</p>
            ))}
            <p className="text-lg font-bold">Total TTC : <span className="text-primary">{formatEuro(locked ? doc.totals.totalTTC : totals.totalTTC)}</span></p>
          </div>
        </div>
      )}

      {!locked && (
        <footer className="app-footer z-20 flex flex-wrap items-center justify-end gap-3 border-t bg-background p-3">
          {dirty && <span className="mr-auto text-sm text-amber-700">Modifications non enregistrées</span>}
          <Button variant="outline" onClick={save} disabled={saving || !dirty}><Save className="mr-2 h-4 w-4" />Enregistrer le brouillon</Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button disabled={!draft.clientId || !draft.items.length}><Lock className="mr-2 h-4 w-4" />Finaliser</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Finaliser {DOC_LABELS[doc.type].singular === "avoir" ? "l'avoir" : `le ${DOC_LABELS[doc.type].singular}`} ?</AlertDialogTitle>
                <AlertDialogDescription>
                  Un numéro définitif lui est attribué et il ne pourra plus être modifié ni supprimé. Total : {formatEuro(totals.totalTTC)} TTC pour {client?.name}.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {(doc.type === "Devis" || doc.type === "Facture") && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={saveClientPrices} onCheckedChange={(v) => setSaveClientPrices(!!v)} />
                  Mémoriser ces prix comme prix personnalisés du client
                </label>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction onClick={finalize}>Finaliser et télécharger</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </footer>
      )}

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="flex max-h-[100dvh] max-w-xl flex-col">
          <DialogHeader><DialogTitle>Ajouter des produits</DialogTitle></DialogHeader>
          <ProductPicker
            products={products}
            onSelect={addProduct}
            quantities={new Map(draft.items.map((i) => [i.productId, i.originalQuantity]))}
          />
          <DialogFooter><Button onClick={() => setPickerOpen(false)}>Terminé</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
