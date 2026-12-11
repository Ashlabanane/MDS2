

"use client";

import React, { useEffect, useState } from "react";
import type { Order, OrderStatus, Product, Client, OrderItem, AppSettings } from "@/lib/types";
import { runAction } from "@/lib/action";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { useAuth } from "@/hooks/useAuth";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check,  X, Eye, Pencil, Undo, Trash2, StickyNote, Save, Download, FileSignature,  MoreVertical, AlertTriangle } from "lucide-react";
import OrderDetailsDialog from "./OrderDetailsDialog";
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
import { Textarea } from "../ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Label } from "../ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { clientUnitPrice } from "@/lib/pricing";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../ui/dropdown-menu";
import Link from "next/link";


type OrderCardProps = {
  order: Order;
  products: Product[];
  clients: Client[];
  settings: AppSettings;
  onStatusChange: (orderId: string, status: OrderStatus) => void;
  onEditOrder: (order: Order) => void;
  onUpdateOrderNote: (orderId: string, newNote: string) => void;
  onUpdateOrderName: (orderId: string, newName: string) => void;
  onAcknowledgePartial: (orderId: string) => void;
  onDeleteOrder: (orderId: string) => void;
  onAddClient: (client: Omit<Client, 'id' | 'customPrices'>) => void;
  onSaveClientCustomPrices: (clientId: string, customPrices: { [productId: string]: number }) => void;
};

const statusColors: { [key in OrderStatus]: "default" | "secondary" | "destructive" | "outline" } = {
  "Panier": "default",
  "En attente": "default",
  "Validé": "secondary",
  "Refusé": "destructive",
  "Livré": "outline",
};

const statusBgColors: { [key in OrderStatus]: string } = {
  "Panier": "bg-blue-500",
  "En attente": "bg-yellow-500",
  "Validé": "bg-green-500",
  "Refusé": "bg-red-500",
  "Livré": "bg-gray-500",
};

const CLIENT_TYPE_OPTIONS: { value: 'none' | 'new' | 'existing'; label: string }[] = [
  { value: 'none', label: 'Aucun client' },
  { value: 'new', label: 'Nouveau client' },
  { value: 'existing', label: 'Client existant' },
];


function OrderCardComponent({
    order,
    products,
    clients,
    settings,
    onStatusChange,
    onEditOrder,
    onUpdateOrderNote,
    onUpdateOrderName,
    onAcknowledgePartial,
    onDeleteOrder,
    onAddClient,
    onSaveClientCustomPrices,
}: OrderCardProps) {
  const { userRole } = useAuth();
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [noteText, setNoteText] = useState(order.note || '');
  const [isNotePopoverOpen, setIsNotePopoverOpen] = useState(false);
  const [nameText, setNameText] = useState(order.name || '');
  const [isNamePopoverOpen, setIsNamePopoverOpen] = useState(false);
  
  const [isPdfDialogOpen, setIsPdfDialogOpen] = useState(false);
  const [isPdfDialogConfirmCloseOpen, setIsPdfDialogConfirmCloseOpen] = useState(false);
  const [pdfType, setPdfType] = useState<'commande' | 'livraison' | null>(null);
  const [clientType, setClientType] = useState<'none' | 'new' | 'existing'>('none');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [newClient, setNewClient] = useState({ name: '', address: '', postalCode: '', city: '', phone: ''});
  const [saveNewClient, setSaveNewClient] = useState(false);
  const [isPdfPreviewOpen, setIsPdfPreviewOpen] = useState(false);
  const [isEditingPdfItems, setIsEditingPdfItems] = useState(false);
  const [pdfItems, setPdfItems] = useState<OrderItem[]>([]);
  const [clientIdForPdf, setClientIdForPdf] = useState<string | null>(null);

  // Garde les champs à jour quand la commande change côté serveur.
  useEffect(() => setNoteText(order.note || ''), [order.note]);
  useEffect(() => setNameText(order.name || ''), [order.name]);


  const handleNoteSave = () => {
    onUpdateOrderNote(order.id, noteText);
    setIsNotePopoverOpen(false);
  }

  const handleNameSave = () => {
    onUpdateOrderName(order.id, nameText);
    setIsNamePopoverOpen(false);
  }

  const resetPdfGenerator = () => {
    setIsPdfDialogOpen(false);
    setIsPdfPreviewOpen(false);
    setIsEditingPdfItems(false);
    setPdfType(null);
    setClientType('none');
    setSelectedClientId(null);
    setClientIdForPdf(null);
    setNewClient({ name: '', address: '', postalCode: '', city: '', phone: '' });
    setSaveNewClient(false);
    setPdfItems([]);
  }

  const handlePdfDialogClose = () => {
    resetPdfGenerator();
  }

  const handlePdfDialogOpenChange = (open: boolean) => {
    if(!open) {
        setIsPdfDialogConfirmCloseOpen(true);
    } else {
        setIsPdfDialogOpen(true);
    }
  }

  const handleOpenPdfPreview = () => {
    const client = clientType === 'existing' && selectedClientId ? clients.find(c => c.id === selectedClientId) : (order.clientId ? clients.find(c => c.id === order.clientId) : null);

    if (client) {
      setClientIdForPdf(client.id);
    }
    
    const itemsWithPrice = order.items.map(item => {
        const product = products.find(p => p.id === item.productId);
        // Prix client personnalisé (enregistré au pack) ramené à l'unité, sinon prix de la commande.
        const customPrice = client?.customPrices?.[item.productId];
        
        return {
            ...item,
            sellingPrice: customPrice !== undefined && product ? clientUnitPrice(product, client) : (item.sellingPrice || product?.sellingPrice || 0),
            tva: item.tva || product?.tva,
        };
    });
    setPdfItems(itemsWithPrice);
    setIsPdfDialogOpen(false);
    setIsPdfPreviewOpen(true);
  };


  const generatePdf = async () => {
    const existingClient = clientIdForPdf ? clients.find(c => c.id === clientIdForPdf) : null;
    const client = existingClient ?? (pdfType === 'livraison' && clientType === 'new' && newClient.name ? newClient : null);
    const ok = await runAction(async () => {
      const { downloadOrderPdf } = await import('@/lib/pdf/orders');
      await downloadOrderPdf({ order, items: pdfItems, products, company: settings.company, client, kind: pdfType === 'livraison' ? 'livraison' : 'commande' });
      return true;
    }, { error: 'Génération du PDF impossible' });
    if (!ok) return;

    // Mémorise les prix appliqués pour ce client (prix du pack pour les produits en pack).
    if (clientIdForPdf) {
      const prices: { [productId: string]: number } = {};
      for (const item of pdfItems) {
        if (item.sellingPrice === undefined) continue;
        const product = products.find(p => p.id === item.productId);
        prices[item.productId] = product?.isPack && product.packQuantity && !product.isPricePerKg ? item.sellingPrice * product.packQuantity : item.sellingPrice;
      }
      if (Object.keys(prices).length > 0) onSaveClientCustomPrices(clientIdForPdf, prices);
    }
    const shouldSaveClient = pdfType === 'livraison' && clientType === 'new' && saveNewClient;
    resetPdfGenerator();
    if (shouldSaveClient) onAddClient(newClient);
  };


  /**
   * Compte Caucri : bon de livraison direct, sans écran de prix, au nom du client choisi dans
   * Paramètres (sinon le client dont le nom contient « Caucri », ex. « CAUCRI EXOTIQUE »).
   */
  const downloadCaucriPdf = async () => {
    const caucri =
      (settings.caucriClientId ? clients.find((c) => c.id === settings.caucriClientId) : undefined) ??
      clients.find((c) => c.name?.trim().toUpperCase().includes('CAUCRI')) ??
      null;
    const items = order.items.map((item) => {
      const product = products.find((p) => p.id === item.productId);
      const customPrice = caucri?.customPrices?.[item.productId];
      return {
        ...item,
        sellingPrice: customPrice !== undefined && product ? clientUnitPrice(product, caucri) : (item.sellingPrice || product?.sellingPrice || 0),
        tva: item.tva || product?.tva,
      };
    });
    await runAction(async () => {
      const { downloadOrderPdf } = await import('@/lib/pdf/orders');
      await downloadOrderPdf({ order, items, products, company: settings.company, client: caucri ?? { name: 'CAUCRI' }, kind: 'livraison' });
      return true;
    }, { error: 'Génération du PDF impossible' });
  };

  const getBadgeVariant = (): "default" | "secondary" | "destructive" | "outline" => {
    if (order.status === 'Livré' && order.isPartial && !order.isAcknowledged) {
        return "destructive"; // Orange-like
    }
    return statusColors[order.status];
  }

  const getBadgeBgColor = () => {
    if (order.status === 'Livré' && order.isPartial && !order.isAcknowledged) {
        return "bg-orange-500";
    }
    return statusBgColors[order.status];
  }
  
  const isCaucriOrder = order.requesterRole === 'Caucri' || order.requester === 'Caucri' || !!order.name?.startsWith('Caucri -');
  const canEdit = userRole === 'Patron' || userRole === 'Magasin' || (userRole === 'Caucri' && isCaucriOrder);
  const canValidate = userRole === 'Patron' || userRole === 'Magasin';


  return (
    <>
      <Card className="flex flex-col">
        <CardHeader className="space-y-1 p-4 pb-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <CardTitle className="break-words text-lg leading-tight">{order.name?.toUpperCase() || `Commande n°${order.number ?? order.id.slice(0, 5)}`}</CardTitle>
              {order.archivedAt && <Badge variant="outline">Archivée</Badge>}
            </div>
            <Badge variant={getBadgeVariant()} className="shrink-0">
              <span className={`mr-2 h-2 w-2 rounded-full ${getBadgeBgColor()}`}></span>
              {order.status}
            </Badge>
          </div>
          <CardDescription>
            {order.requester} · {order.status === 'Livré' && order.deliveredAt
              ? `livrée le ${new Date(order.deliveredAt).toLocaleDateString('fr-FR')}`
              : new Date(order.date).toLocaleDateString('fr-FR')} · {order.items.length} ligne{order.items.length > 1 ? 's' : ''}
            {order.requestedDeliveryDate && (
              <span className="block font-medium text-foreground">
                Livraison souhaitée : {format(new Date(order.requestedDeliveryDate), 'EEEE d MMMM', { locale: fr })}
              </span>
            )}
          </CardDescription>
          {order.note && <p className="line-clamp-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{order.note}</p>}
        </CardHeader>
        <CardContent className="flex-1 px-4 pb-3">
          <ul className="space-y-0.5 text-sm text-muted-foreground">
            {order.items.slice(0, 3).map((item, index) => {
               const product = products.find(p => p.id === item.productId);
               const isPack = product?.isPack;
               const orderedAsUnits = item.orderAsUnits;
               return(
                <li key={`${item.productId}-${index}`} className="flex justify-between gap-3">
                  <span className="truncate">{item.productName.toUpperCase()}</span>
                  <span className="shrink-0 font-medium tabular-nums text-foreground">× {item.originalQuantity}{isPack ? (orderedAsUnits ? ' u.' : ` pack${item.originalQuantity > 1 ? 's' : ''}`) : ''}</span>
                </li>
              )
            })}
            {order.items.length > 3 && <li className="text-xs">+ {order.items.length - 3} autre{order.items.length - 3 > 1 ? 's' : ''}</li>}
          </ul>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-end gap-1 border-t p-2 pl-3">
          <div className="mr-auto flex items-center">
                {(canEdit) && (
                    <Popover open={isNamePopoverOpen} onOpenChange={setIsNamePopoverOpen}>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-10 w-10" aria-label="Renommer la commande">
                                <FileSignature className={`h-4 w-4 ${order.name ? 'text-primary' : ''}`} />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80">
                            <div className="grid gap-4">
                                <div className="space-y-2">
                                    <h4 className="font-medium leading-none">Renommer la commande</h4>
                                    <p className="text-sm text-muted-foreground">
                                       Donnez un nom à cette commande pour la retrouver plus facilement.
                                    </p>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="name">Nom</Label>
                                    <Input id="name" value={nameText} onChange={(e) => setNameText(e.target.value.toUpperCase())} />
                                </div>
                                <Button onClick={handleNameSave}><Save className="mr-2"/> Sauvegarder</Button>
                            </div>
                        </PopoverContent>
                    </Popover>
                )}
                {(order.note || canEdit) && (
                    <Popover open={isNotePopoverOpen} onOpenChange={setIsNotePopoverOpen}>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-10 w-10" aria-label="Note de commande">
                                <StickyNote className={`h-4 w-4 ${order.note ? 'text-primary' : ''}`} />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80">
                            <div className="grid gap-4">
                                <div className="space-y-2">
                                    <h4 className="font-medium leading-none">Note de commande</h4>
                                    <p className="text-sm text-muted-foreground">
                                        {canEdit ? "Ajoutez ou modifiez une note pour cette commande." : "Note de la commande."}
                                    </p>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="note">Note</Label>
                                    <Textarea id="note" value={noteText} onChange={(e) => setNoteText(e.target.value)} readOnly={!canEdit} />
                                </div>
                                {canEdit && <Button onClick={handleNoteSave}><Save className="mr-2"/> Sauvegarder</Button>}
                            </div>
                        </PopoverContent>
                    </Popover>
                )}
          </div>
          {canEdit && (order.status === "Panier" || order.status === "En attente") && (
            <AlertDialog>
                <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:text-destructive" aria-label="Supprimer la commande"><Trash2 className="h-4 w-4" /></Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer la commande ?</AlertDialogTitle>
                        <AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction onClick={() => onDeleteOrder(order.id)}>Supprimer</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
          )}

          {(order.status === "Panier" || order.status === "En attente") && canEdit && (
            <Button variant={order.status === "Panier" ? "default" : "outline"} className="h-10" onClick={() => onEditOrder(order)}>
              <Pencil className="mr-2 h-4 w-4" /> Modifier
            </Button>
          )}
          
          {order.status === "Validé" && (
             <Button asChild className="h-10">
                <Link href={`/orders/${order.id}/prepare`}>
                  <Eye className="mr-2 h-4 w-4" /> Préparer
                </Link>
             </Button>
          )}

          {order.status === "Livré" && (
             <Button variant="outline" className="h-10" onClick={() => setIsDetailsOpen(true)}>
                <Eye className="mr-2 h-4 w-4" /> Voir détails
            </Button>
          )}
          
          {userRole === "Caucri" && isCaucriOrder && order.status === "Livré" && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="h-10"><Download className="mr-2 h-4 w-4"/> PDF</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Télécharger le bon de livraison ?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {order.name?.toUpperCase() || `Commande n°${order.number ?? order.id.slice(0, 5)}`}, au nom de CAUCRI.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                  <AlertDialogAction onClick={downloadCaucriPdf}>Télécharger</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {userRole === "Patron" && (order.status === "Validé" || order.status === "Livré" || order.status === "Refusé") && (
            <Dialog open={isPdfDialogOpen} onOpenChange={handlePdfDialogOpenChange}>
                <DialogTrigger asChild>
                    <Button variant="ghost" className="h-10"><Download className="mr-2 h-4 w-4"/> PDF</Button>
                </DialogTrigger>
                <DialogContent>
                    {!pdfType ? (
                        <>
                            <DialogHeader>
                                <DialogTitle>Type d'export</DialogTitle>
                                <DialogDescription>
                                    Quel type de document souhaitez-vous générer ?
                                </DialogDescription>
                            </DialogHeader>
                            <div className="flex gap-4 py-4">
                                <Button className="w-full" onClick={() => { setPdfType('commande'); handleOpenPdfPreview(); }}>Bon de Commande</Button>
                                <Button className="w-full" onClick={() => setPdfType('livraison')}>Bon de Livraison</Button>
                            </div>
                        </>
                    ) : (
                         <>
                            <DialogHeader>
                                <DialogTitle>Exporter le Bon de Livraison</DialogTitle>
                                <DialogDescription>
                                    Vous pouvez ajouter un client au bon de livraison. Cette étape est optionnelle.
                                </DialogDescription>
                            </DialogHeader>
                            <RadioGroup value={clientType} onValueChange={(value) => setClientType(value as any)} className="my-4 grid gap-3 sm:grid-cols-3">
                                {CLIENT_TYPE_OPTIONS.map((option) => (
                                  <Label
                                    key={option.value}
                                    htmlFor={`client-${option.value}`}
                                    className={cn(
                                      "flex cursor-pointer items-center justify-center rounded-xl border px-4 py-3 text-sm font-medium transition",
                                      clientType === option.value ? "border-primary bg-primary/10 text-primary" : "border-muted text-muted-foreground"
                                    )}
                                  >
                                    <RadioGroupItem value={option.value} id={`client-${option.value}`} className="sr-only" />
                                    {option.label}
                                  </Label>
                                ))}
                            </RadioGroup>
                            
                            {clientType === 'new' && (
                                <div className="space-y-2 border p-4 rounded-md">
                                    <Input placeholder="Nom du client" value={newClient.name} onChange={(e) => setNewClient({...newClient, name: e.target.value.toUpperCase()})} />
                                    <Input placeholder="Adresse" value={newClient.address} onChange={(e) => setNewClient({...newClient, address: e.target.value.toUpperCase()})} />
                                    <div className="flex gap-2">
                                        <Input placeholder="Code Postal" value={newClient.postalCode} onChange={(e) => setNewClient({...newClient, postalCode: e.target.value})} />
                                        <Input placeholder="Ville" value={newClient.city} onChange={(e) => setNewClient({...newClient, city: e.target.value.toUpperCase()})} />
                                    </div>
                                    <Input placeholder="Numéro de téléphone" value={newClient.phone} onChange={(e) => setNewClient({...newClient, phone: e.target.value})} />
                                    <div className="flex items-center space-x-2 pt-2">
                                        <Checkbox id="save-client" checked={saveNewClient} onCheckedChange={(checked) => setSaveNewClient(!!checked)} />
                                        <Label htmlFor="save-client">Sauvegarder ce client</Label>
                                    </div>
                                </div>
                            )}

                            {clientType === 'existing' && (
                                <Select onValueChange={setSelectedClientId}>
                                    <SelectTrigger className="h-11 text-base">
                                        <SelectValue placeholder="Sélectionner un client existant" />
                                    </SelectTrigger>
                                    <SelectContent className="max-h-60 overflow-y-auto">
                                        {clients.map(client => (
                                            <SelectItem key={client.id} value={client.id} className="py-3 text-base">
                                                {client.name.toUpperCase()}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                            
                            <DialogFooter>
                                <Button variant="secondary" onClick={() => setPdfType(null)}>Retour</Button>
                                <Button onClick={handleOpenPdfPreview}>Suivant</Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
          )}

           {order.status === "En attente" && canValidate && (
             <>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button className="h-10">
                      <Check className="mr-2 h-4 w-4" /> Valider
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Confirmer la validation ?</AlertDialogTitle>
                      <AlertDialogDescription>
                        La commande sera marquée comme validée et prête pour la préparation.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Annuler</AlertDialogCancel>
                      <AlertDialogAction onClick={() => onStatusChange(order.id, "Validé")}>Confirmer</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {userRole === "Patron" && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-10 w-10" aria-label="Autres actions">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <AlertDialog>
                          <AlertDialogTrigger asChild>
                              <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                                <X className="mr-2 h-4 w-4" /> Refuser
                              </DropdownMenuItem>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Confirmer le refus</AlertDialogTitle>
                                <AlertDialogDescription>Êtes-vous sûr de vouloir refuser cette commande ?</AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => onStatusChange(order.id, "Refusé")}>Confirmer</AlertDialogAction>
                              </AlertDialogFooter>
                          </AlertDialogContent>
                      </AlertDialog>
                      <DropdownMenuSeparator />
                       <AlertDialog>
                          <AlertDialogTrigger asChild>
                              <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="text-amber-600 focus:bg-amber-100 focus:text-amber-700">
                                <AlertTriangle className="mr-2 h-4 w-4" /> Forcer la validation
                              </DropdownMenuItem>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Forcer la validation ?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  La commande passera au statut "Validé" sans aucune vérification.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => onStatusChange(order.id, "Validé")}>Forcer</AlertDialogAction>
                              </AlertDialogFooter>
                          </AlertDialogContent>
                      </AlertDialog>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
             </>
           )}

           {order.status === "Refusé" && userRole === "Patron" && (
                <>
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button variant="outline" className="h-10"><Undo className="mr-2 h-4 w-4" /> Récupérer</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Récupérer la commande ?</AlertDialogTitle>
                            <AlertDialogDescription>La commande retournera dans "En attente".</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction onClick={() => onStatusChange(order.id, "En attente")}>Récupérer</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:text-destructive" aria-label="Supprimer la commande"><Trash2 className="h-4 w-4" /></Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Supprimer définitivement ?</AlertDialogTitle>
                            <AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction onClick={() => onDeleteOrder(order.id)}>Supprimer</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                </>
            )}

        </CardFooter>
      </Card>
      
       {isDetailsOpen && (
        <OrderDetailsDialog 
            isOpen={isDetailsOpen}
            setIsOpen={setIsDetailsOpen}
            order={order}
            products={products}
            onAcknowledgePartial={onAcknowledgePartial}
        />
       )}
        <AlertDialog open={isPdfDialogConfirmCloseOpen} onOpenChange={setIsPdfDialogConfirmCloseOpen}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Vos modifications ne seront pas sauvegardées.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Rester</AlertDialogCancel>
                    <AlertDialogAction onClick={() => {
                        setIsPdfDialogConfirmCloseOpen(false);
                        handlePdfDialogClose();
                    }}>Quitter</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>

        <Dialog open={isPdfPreviewOpen} onOpenChange={(open) => !open && resetPdfGenerator()}>
             <DialogContent className="max-w-4xl h-[90vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Aperçu du Bon de Livraison</DialogTitle>
                     <DialogDescription>
                        Vérifiez ou modifiez les prix avant de générer le document final.
                     </DialogDescription>
                </DialogHeader>
                <div className="flex-grow overflow-y-auto -mx-6 px-6">
                    <div className="space-y-2">
                        {pdfItems.map(item => {
                            const product = products.find(p => p.id === item.productId);
                            if (!product) return null;
                            const price = item.sellingPrice || 0;
                            const purchasePrice = product.purchasePrice || 0;
                            const tva = item.tva || product.tva || '0';
                            
                            const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
                                const newPrice = parseFloat(e.target.value) || 0;
                                setPdfItems(pdfItems.map(i => i.productId === item.productId ? {...i, sellingPrice: newPrice} : i));
                            };


                            return (
                                <div key={item.productId} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 p-2 border rounded-md">
                                    <div className="flex items-center gap-4 flex-grow">
                                        <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md" />
                                        <div className="flex-grow">
                                            <p className="font-semibold">{item.productName.toUpperCase()}</p>
                                            <p className="text-sm text-muted-foreground">Qté: {item.originalQuantity}</p>
                                        </div>
                                    </div>
                                    <div className="w-full sm:w-auto">
                                        {isEditingPdfItems ? (
                                            <div className="space-y-2 rounded-md bg-muted/50 p-2">
                                                {userRole === 'Patron' && (
                                                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                                        <span>PA: {purchasePrice.toFixed(2)}€</span>
                                                        <span>TVA: {tva}%</span>
                                                        <span>Marge : {purchasePrice && price ? `${(((price / (1 + parseFloat(tva) / 100)) - purchasePrice) / (price / (1 + parseFloat(tva) / 100)) * 100).toFixed(1)} %` : '—'}</span>
                                                    </div>
                                                )}
                                                <div className="flex items-center gap-2">
                                                  <Label htmlFor={`price-${item.productId}`} className="text-sm">PV</Label>
                                                  <Input 
                                                      id={`price-${item.productId}`}
                                                      type="number" 
                                                      value={price} 
                                                      onChange={handlePriceChange}
                                                      className="h-8"
                                                  />
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="font-semibold text-right sm:text-left">{price.toFixed(3)} €</div>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </div>
                <DialogFooter className="pt-4 border-t flex-col sm:flex-row sm:justify-between">
                    {userRole === 'Patron' && (
                        <Button variant="outline" onClick={() => setIsEditingPdfItems(!isEditingPdfItems)}>
                           {isEditingPdfItems ? "Verrouiller les prix" : "Modifier les prix"}
                        </Button>
                    )}
                    <div className="flex-grow flex justify-end gap-2">
                      <Button variant="secondary" onClick={() => { setIsPdfPreviewOpen(false); setIsPdfDialogOpen(true); }}>Retour</Button>
                      <AlertDialog>
                          <AlertDialogTrigger asChild>
                              <Button>Générer le PDF</Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                              <AlertDialogHeader>
                                  <AlertDialogTitle>Confirmer la génération ?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                      Le document PDF sera créé avec les informations actuelles. Les prix modifiés pour ce client seront sauvegardés.
                                  </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                                  <AlertDialogAction onClick={generatePdf}>Générer</AlertDialogAction>
                              </AlertDialogFooter>
                          </AlertDialogContent>
                      </AlertDialog>
                    </div>
                </DialogFooter>
             </DialogContent>
        </Dialog>
    </>
  );
}

const OrderCard = React.memo(OrderCardComponent);
export default OrderCard;
    


    

    

    