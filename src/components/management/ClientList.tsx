

"use client";

import { useState } from 'react';
import type { Client } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PlusCircle, Trash2, Pencil, KeySquare, Copy, Check, DollarSign } from 'lucide-react';
import Link from 'next/link';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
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
import { Label } from '../ui/label';
import { useToast } from '@/hooks/use-toast';

type ClientListProps = {
  clients: Client[];
  onAdd: (client: Omit<Client, 'id'>) => void;
  onUpdate: (id: string, client: Omit<Client, 'id'>) => void;
  onDelete: (id: string) => void;
};

const defaultClient: Omit<Client, 'id'> = { 
  name: '', 
  address: '', 
  postalCode: '', 
  city: '', 
  phone: '',
  email: '',
  siret: '',
  tvaIntra: '',
  proAccessCode: '',
};

export default function ClientList({ clients, onAdd, onUpdate, onDelete }: ClientListProps) {
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [clientToEdit, setClientToEdit] = useState<Client | null>(null);
    const [formData, setFormData] = useState<Omit<Client, 'id'>>(defaultClient);
    const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);
    const [copiedCode, setCopiedCode] = useState<string | null>(null);
    const { toast } = useToast();

    const handleOpenForm = (client?: Client) => {
        if (client) {
            setClientToEdit(client);
            setFormData({
              name: client.name,
              address: client.address,
              postalCode: client.postalCode,
              city: client.city,
              phone: client.phone,
              email: client.email ?? '',
              siret: client.siret ?? '',
              tvaIntra: client.tvaIntra ?? '',
              proAccessCode: client.proAccessCode?.replace(/^MDS-/i, '') || '',
              availableProductIds: client.availableProductIds || []
            });
        } else {
            setClientToEdit(null);
            setFormData(defaultClient);
        }
        setIsFormOpen(true);
    }
    
    const handleFormOpenChange = (open: boolean) => {
        if (!open) {
             const defaultDataForComparison = clientToEdit ? {
              name: clientToEdit.name,
              address: clientToEdit.address,
              postalCode: clientToEdit.postalCode,
              city: clientToEdit.city,
              phone: clientToEdit.phone,
              email: clientToEdit.email ?? '',
              siret: clientToEdit.siret ?? '',
              tvaIntra: clientToEdit.tvaIntra ?? '',
              proAccessCode: clientToEdit.proAccessCode?.replace(/^MDS-/i, '') || '',
              availableProductIds: clientToEdit.availableProductIds || []
            } : defaultClient;

            const isDirty = JSON.stringify(formData) !== JSON.stringify(defaultDataForComparison);

            if (isDirty) {
                setIsConfirmCloseOpen(true);
            } else {
                setIsFormOpen(false);
            }
        } else {
            setIsFormOpen(true);
        }
    }

    const confirmClose = () => {
        setIsFormOpen(false);
        setIsConfirmCloseOpen(false);
    }

    const handleSave = () => {
        let finalCode = '';
        if (formData.proAccessCode && formData.proAccessCode.trim()) {
            const codePart = formData.proAccessCode.trim().toUpperCase();
            finalCode = `MDS-${codePart}`;
        }
        
        const { customPrices: _prices, ...rest } = formData;
        const dataToSave = { ...rest, proAccessCode: finalCode };

        if (clientToEdit) {
            onUpdate(clientToEdit.id, dataToSave);
        } else {
            onAdd(dataToSave);
        }
        setIsFormOpen(false);
    }

    const copyToClipboard = (code: string | undefined) => {
        if (!code) return;
        navigator.clipboard.writeText(code);
        setCopiedCode(code);
        toast({ title: 'Code copié !' });
        setTimeout(() => setCopiedCode(null), 2000);
    }

    return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center flex-wrap gap-2">
            <CardTitle>Gestion des clients</CardTitle>
            <div className="flex gap-2">
                <Button asChild variant="outline">
                    <Link href="/pricing">
                        <DollarSign className="mr-2 h-4 w-4"/> Prix & Catalogue
                    </Link>
                </Button>
                <Button onClick={() => handleOpenForm()}>
                    <PlusCircle className="mr-2"/> Ajouter un client
                </Button>
            </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
          {clients.length > 0 ? (
            clients.map((client) => (
              <div key={client.id} className="p-3 border rounded-md bg-card flex items-center justify-between">
                <div>
                    <p className="font-semibold">{client.name}</p>
                    <p className="text-sm text-muted-foreground">{client.address}, {client.postalCode} {client.city}</p>
                    {client.proAccessCode && (
                       <div className="flex items-center gap-2 mt-1">
                            <p className="text-xs text-primary font-mono flex items-center gap-1"><KeySquare className="h-3 w-3"/>{client.proAccessCode}</p>
                            <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => copyToClipboard(client.proAccessCode)}>
                                {copiedCode === client.proAccessCode ? <Check className="h-3 w-3 text-green-500"/> : <Copy className="h-3 w-3"/>}
                            </Button>
                       </div>
                    )}
                </div>
                <div className="flex gap-2">
                    <Button variant="ghost" size="icon" onClick={() => handleOpenForm(client)}>
                        <Pencil className="h-4 w-4" />
                    </Button>
                </div>
              </div>
            ))
          ) : (
            <p className="text-center text-muted-foreground py-4">Aucun client pour le moment.</p>
          )}
      </CardContent>
      
      <Dialog open={isFormOpen} onOpenChange={handleFormOpenChange}>
        <DialogContent onPointerDownOutside={(e) => e.preventDefault()}>
            <DialogHeader>
                <DialogTitle>{clientToEdit ? "Modifier le client" : "Ajouter un client"}</DialogTitle>
            </DialogHeader>
            <div className="py-4 space-y-3 max-h-[60vh] overflow-y-auto pr-2">
                <div className="space-y-1">
                    <Label htmlFor="name">Nom du client</Label>
                    <Input id="name" value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} />
                </div>
                 <div className="space-y-1">
                    <Label htmlFor="address">Adresse</Label>
                    <Input id="address" value={formData.address} onChange={(e) => setFormData({...formData, address: e.target.value})} />
                </div>
                 <div className="flex gap-2">
                     <div className="space-y-1 w-1/3">
                        <Label htmlFor="postalCode">Code Postal</Label>
                        <Input id="postalCode" value={formData.postalCode} onChange={(e) => setFormData({...formData, postalCode: e.target.value})} />
                    </div>
                     <div className="space-y-1 w-2/3">
                        <Label htmlFor="city">Ville</Label>
                        <Input id="city" value={formData.city} onChange={(e) => setFormData({...formData, city: e.target.value})} />
                    </div>
                 </div>
                 <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                        <Label htmlFor="phone">Téléphone</Label>
                        <Input id="phone" value={formData.phone} onChange={(e) => setFormData({...formData, phone: e.target.value})} />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="email">E-mail (notifications)</Label>
                        <Input id="email" type="email" value={formData.email ?? ''} onChange={(e) => setFormData({...formData, email: e.target.value})} />
                    </div>
                </div>
                 <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                        <Label htmlFor="siret">SIRET</Label>
                        <Input id="siret" value={formData.siret ?? ''} onChange={(e) => setFormData({...formData, siret: e.target.value})} />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="tvaIntra">TVA intracom.</Label>
                        <Input id="tvaIntra" value={formData.tvaIntra ?? ''} onChange={(e) => setFormData({...formData, tvaIntra: e.target.value})} />
                    </div>
                </div>
                <div className="space-y-1 pt-4 border-t">
                    <Label htmlFor="proAccessCode">Code d'Accès Professionnel</Label>
                     <div className="flex items-center gap-2">
                        <span className="text-muted-foreground font-semibold">MDS-</span>
                        <Input id="proAccessCode" value={formData.proAccessCode || ''} onChange={(e) => setFormData({...formData, proAccessCode: e.target.value.toUpperCase()})} placeholder="EX: JOHN-DOE"/>
                    </div>
                </div>
            </div>
            <DialogFooter className="justify-between">
                {clientToEdit && (
                     <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button variant="destructive"><Trash2/> Supprimer</Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader><AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription></AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => {
                                    onDelete(clientToEdit.id);
                                    setIsFormOpen(false);
                                }}>Supprimer</AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                )}
                 <div className="flex gap-2 ml-auto">
                    <Button variant="secondary" onClick={() => handleFormOpenChange(false)}>Annuler</Button>
                    <Button onClick={handleSave}>Sauvegarder</Button>
                 </div>
            </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={isConfirmCloseOpen} onOpenChange={setIsConfirmCloseOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                <AlertDialogDescription>
                    Vous avez des modifications non sauvegardées qui seront perdues.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Rester</AlertDialogCancel>
                <AlertDialogAction onClick={confirmClose}>Fermer quand même</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
