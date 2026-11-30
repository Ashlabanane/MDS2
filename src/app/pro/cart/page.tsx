"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { ArrowLeft, Loader2, Minus, Plus, Save, Send, ShoppingBag, Trash2 } from "lucide-react";
import { proLineTotal, usePro } from "@/components/pro/ProContext";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import { computeTotals, formatEuro } from "@/lib/pricing";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export default function ProCartPage() {
  const router = useRouter();
  const { cart, productsById, catalogLoading, setQuantity, clearCart, withClient, refreshOrders } = usePro();
  // Sélecteur de date natif : léger et adapté au téléphone.
  const [deliveryDate, setDeliveryDate] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const today = format(new Date(), "yyyy-MM-dd");

  const lines = useMemo(
    () =>
      cart
        .map((line) => ({ line, product: productsById.get(line.productId) }))
        .filter((x): x is { line: typeof x.line; product: NonNullable<typeof x.product> } => !!x.product)
        .map(({ line, product }) => ({ line, product, total: proLineTotal(product, line.quantity) })),
    [cart, productsById],
  );
  const totals = computeTotals(lines.map((l) => ({ totalTTC: l.total, tva: l.product.tva })));

  const submit = async (status: "En attente" | "Panier") => {
    setSending(true);
    const ok = await runAction(
      () =>
        api.post(withClient("/api/pro/orders"), {
          items: cart,
          status,
          note: note || undefined,
          requestedDeliveryDate: deliveryDate ? new Date(`${deliveryDate}T12:00:00`).toISOString() : undefined,
        }),
      {
        success: status === "En attente" ? "Commande envoyée ! Vous serez prévenu dès sa validation." : "Panier enregistré dans vos commandes.",
        error: "Envoi impossible",
      },
    );
    setSending(false);
    if (ok) {
      clearCart();
      void refreshOrders();
      router.push("/pro/orders");
    }
  };

  if (catalogLoading) return <p className="py-20 text-center text-muted-foreground">Chargement…</p>;

  if (!lines.length) {
    return (
      <div className="flex flex-col items-center py-20 text-center">
        <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <ShoppingBag className="h-8 w-8" aria-hidden />
        </span>
        <h1 className="text-xl font-bold">Votre panier est vide</h1>
        <p className="mb-6 text-sm text-muted-foreground">Ajoutez des produits depuis le catalogue.</p>
        <Button asChild><Link href="/pro">Parcourir le catalogue</Link></Button>
      </div>
    );
  }

  const sendButton = (
    <Button className="h-12 w-full text-base" onClick={() => submit("En attente")} disabled={sending}>
      {sending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Send className="mr-2 h-5 w-5" />}Envoyer la commande
    </Button>
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_380px]">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">Panier <span className="text-base font-normal text-muted-foreground">({lines.length} produit{lines.length > 1 ? "s" : ""})</span></h1>
          <Button variant="ghost" size="sm" asChild><Link href="/pro"><ArrowLeft className="mr-1 h-4 w-4" />Continuer</Link></Button>
        </div>
        <Card className="divide-y overflow-hidden">
          {lines.map(({ line, product, total }) => (
            <div key={product.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border bg-white">
                <Image src={product.image} alt="" fill sizes="64px" className="object-contain p-1" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-semibold leading-tight">{product.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatEuro(product.salePrice)} {product.isPack && product.packQuantity ? `le carton de ${product.packQuantity}` : product.isPricePerKg ? "/ kg" : "l'unité"}
                </p>
              </div>
              <div className="ml-auto flex items-center gap-3">
                <div className="flex items-center">
                  <Button size="icon" variant="outline" className="h-10 w-10 rounded-r-none" onClick={() => setQuantity(product.id, line.quantity - 1)} aria-label="Retirer un"><Minus className="h-4 w-4" /></Button>
                  <Input type="number" inputMode="numeric" value={line.quantity} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setQuantity(product.id, Math.max(0, parseInt(e.target.value) || 0))} className="h-10 w-14 rounded-none border-x-0 px-1 text-center font-semibold tabular-nums" aria-label="Quantité" />
                  <Button size="icon" variant="outline" className="h-10 w-10 rounded-l-none" onClick={() => setQuantity(product.id, line.quantity + 1)} aria-label="Ajouter un"><Plus className="h-4 w-4" /></Button>
                </div>
                <p className="w-20 text-right font-semibold tabular-nums">{formatEuro(total)}</p>
                <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-destructive" onClick={() => setQuantity(product.id, 0)} aria-label="Retirer du panier"><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
          ))}
        </Card>
      </section>

      <aside className="space-y-4 lg:sticky lg:top-24">
        <Card>
          <CardContent className="space-y-4 p-4">
            <div className="space-y-1 text-sm tabular-nums">
              <p className="flex justify-between"><span className="text-muted-foreground">Total HT</span><span className="font-medium">{formatEuro(totals.totalHT)}</span></p>
              {Object.entries(totals.taxes).map(([rate, amount]) => (
                <p key={rate} className="flex justify-between text-muted-foreground"><span>TVA {rate.replace(".", ",")} %</span><span>{formatEuro(amount)}</span></p>
              ))}
              <p className="flex justify-between border-t pt-2 text-lg font-bold"><span>Total TTC</span><span className="text-primary">{formatEuro(totals.totalTTC)}</span></p>
              <p className="text-xs text-muted-foreground">Montant indicatif : la facture reprend les quantités réellement livrées.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="delivery">Livraison souhaitée (facultatif)</Label>
              <Input id="delivery" type="date" min={today} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="note">Note</Label>
              <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Horaires, accès, précisions…" rows={3} />
            </div>
            <div className="hidden space-y-2 lg:block">
              {sendButton}
              <Button className="w-full" variant="ghost" onClick={() => submit("Panier")} disabled={sending}><Save className="mr-2 h-4 w-4" />Enregistrer pour plus tard</Button>
            </div>
            <Button className="w-full lg:hidden" variant="ghost" onClick={() => submit("Panier")} disabled={sending}><Save className="mr-2 h-4 w-4" />Enregistrer pour plus tard</Button>
          </CardContent>
        </Card>
      </aside>

      {/* Total et envoi toujours accessibles sur téléphone, au-dessus de la navigation. */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-3 backdrop-blur md:bottom-0 lg:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="shrink-0">
            <p className="text-xs text-muted-foreground">Total TTC</p>
            <p className="text-lg font-bold tabular-nums">{formatEuro(totals.totalTTC)}</p>
          </div>
          <div className="flex-1">{sendButton}</div>
        </div>
      </div>
    </div>
  );
}
