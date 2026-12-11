

"use client";

import { useState } from 'react';
import type { Location } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PlusCircle, Trash2, Pencil, Users, Barcode, Loader2 } from 'lucide-react';
import { runAction } from '@/lib/action';
import type { LabelLevel } from '@/lib/pdf/location-labels';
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
import { Badge } from '../ui/badge';
import LocationGroupManager from './LocationGroupManager';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";


type LocationListProps = {
  locations: Location[];
  onAdd: (location: Partial<Omit<Location, 'id' | 'groups'>>) => void;
  onUpdate: (id: string, location: Partial<Omit<Location, 'id' | 'groups'>>) => void;
  onDelete: (id: string) => void;
  onUpdateGroups: (locationId: string, groups: string[]) => void;
};

const defaultLocation: Partial<Omit<Location, 'id' | 'groups'>> = { 
  name: '',
  aisleCount: 0,
  rackCount: 0,
  heightCount: 0,
};

export default function LocationList({ locations, onAdd, onUpdate, onDelete, onUpdateGroups }: LocationListProps) {
    const [labelsFor, setLabelsFor] = useState<Location | null>(null);
    const [labelLevel, setLabelLevel] = useState<LabelLevel>('slot');
    const [printing, setPrinting] = useState(false);
    const printLabels = async () => {
        if (!labelsFor) return;
        setPrinting(true);
        const ok = await runAction(async () => {
            const { downloadLocationLabelsPdf } = await import('@/lib/pdf/location-labels');
            await downloadLocationLabelsPdf(labelsFor, labelLevel);
            return true;
        }, { error: 'Génération des étiquettes impossible' });
        setPrinting(false);
        if (ok) setLabelsFor(null);
    };
    const labelCount = (l: Location, level: LabelLevel) => {
        const a = l.aisleCount || 0, r = l.rackCount || 0, h = l.heightCount || 0;
        if (level === 'location' || !a) return 1;
        if (level === 'aisle' || !r) return a;
        if (level === 'rack' || !h) return a * r;
        return a * r * h;
    };

    const [isFormOpen, setIsFormOpen] = useState(false);
    const [locationToEdit, setLocationToEdit] = useState<Location | null>(null);
    const [formData, setFormData] = useState<Partial<Omit<Location, 'id' | 'groups'>>>(defaultLocation);
    const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);
    const [isGroupManagerOpen, setIsGroupManagerOpen] = useState(false);

    const handleOpenForm = (location?: Location) => {
        if (location) {
            setLocationToEdit(location);
            setFormData({ 
              name: location.name,
              aisleCount: location.aisleCount || 0,
              rackCount: location.rackCount || 0,
              heightCount: location.heightCount || 0
            });
        } else {
            setLocationToEdit(null);
            setFormData(defaultLocation);
        }
        setIsFormOpen(true);
    }
    
    const handleFormOpenChange = (open: boolean) => {
        if (!open) {
            const defaultDataForComparison = locationToEdit ? {
              name: locationToEdit.name,
              aisleCount: locationToEdit.aisleCount || 0,
              rackCount: locationToEdit.rackCount || 0,
              heightCount: locationToEdit.heightCount || 0
            } : defaultLocation;
            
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
        if (locationToEdit) {
            onUpdate(locationToEdit.id, formData);
        } else {
            onAdd(formData);
        }
        setIsFormOpen(false);
    }

    return (
    <>
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
            <CardTitle>Gestion des localisations</CardTitle>
            <div className="flex gap-2">
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button variant="outline" size="icon" onClick={() => setIsGroupManagerOpen(true)}>
                                <Users />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Gérer les groupes</p>
                        </TooltipContent>
                    </Tooltip>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button size="icon" onClick={() => handleOpenForm()}>
                                <PlusCircle />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Ajouter une localisation</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
          {locations.length > 0 ? (
            locations.map((location) => (
              <div key={location.id} className="p-3 border rounded-md bg-card flex items-center justify-between">
                <div>
                    <p className="font-semibold">{location.name}</p>
                    <div className="flex gap-1 mt-1 flex-wrap">
                        {(location.groups && location.groups.length > 0) 
                         ? location.groups.map(group => <Badge key={group} variant="secondary">{group}</Badge>)
                         : <Badge variant="outline">Aucun groupe</Badge>
                        }
                    </div>
                </div>
                <div className="flex gap-2">
                    <Button variant="ghost" size="icon" onClick={() => { setLabelsFor(location); setLabelLevel(location.heightCount ? 'slot' : location.rackCount ? 'rack' : location.aisleCount ? 'aisle' : 'location'); }} aria-label={`Étiquettes code-barres de ${location.name}`} title="Étiquettes code-barres">
                        <Barcode className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => handleOpenForm(location)}>
                        <Pencil className="h-4 w-4" />
                    </Button>
                </div>
              </div>
            ))
          ) : (
            <p className="text-center text-muted-foreground py-4">Aucune localisation pour le moment.</p>
          )}
      </CardContent>
      
      <Dialog open={isFormOpen} onOpenChange={handleFormOpenChange}>
        <DialogContent onPointerDownOutside={(e) => e.preventDefault()}>
            <DialogHeader>
                <DialogTitle>{locationToEdit ? "Modifier la localisation" : "Ajouter une localisation"}</DialogTitle>
            </DialogHeader>
            <div className="py-4 space-y-3">
                <div className="space-y-1">
                    <Label htmlFor="name">Nom de la localisation</Label>
                    <Input id="name" value={formData.name || ''} onChange={(e) => setFormData({...formData, name: e.target.value})} />
                </div>
                 <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                        <Label htmlFor="aisleCount">Nb Allées</Label>
                        <Input id="aisleCount" type="number" value={formData.aisleCount || ''} onChange={(e) => setFormData({...formData, aisleCount: Number(e.target.value)})} />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="rackCount">Nb Racks</Label>
                        <Input id="rackCount" type="number" value={formData.rackCount || ''} onChange={(e) => setFormData({...formData, rackCount: Number(e.target.value)})} />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="heightCount">Nb Hauteurs</Label>
                        <Input id="heightCount" type="number" value={formData.heightCount || ''} onChange={(e) => setFormData({...formData, heightCount: Number(e.target.value)})} />
                    </div>
                </div>
            </div>
            <DialogFooter className="justify-between">
                {locationToEdit && (
                     <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button variant="destructive"><Trash2/> Supprimer</Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader><AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription></AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => {
                                    onDelete(locationToEdit.id);
                                    setIsFormOpen(false);
                                }}>Supprimer</AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                )}
                 <div className="flex gap-2 ml-auto">
                    <Button variant="secondary" onClick={() => handleFormOpenChange(false)}>Annuler</Button>
                    <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button>Sauvegarder</Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader><AlertDialogTitle>Confirmer les changements ?</AlertDialogTitle></AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={handleSave}>Confirmer</AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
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
      <Dialog open={!!labelsFor} onOpenChange={(open) => !open && setLabelsFor(null)}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Étiquettes code-barres – {labelsFor?.name}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">À coller sur les racks : on les bipe pour déplacer un produit (Produits → Déplacer).</p>
            <div className="grid gap-2">
                {labelsFor && ([
                    ['location', "L'emplacement seul"],
                    ['aisle', 'Une par allée'],
                    ['rack', 'Une par rack (allée + rack)'],
                    ['slot', 'Une par case (allée + rack + hauteur)'],
                ] as [LabelLevel, string][]).map(([level, text]) => (
                    <Button key={level} type="button" variant={labelLevel === level ? 'default' : 'outline'} className="justify-between" onClick={() => setLabelLevel(level)}>
                        <span>{text}</span>
                        <span className="text-xs opacity-80">{labelCount(labelsFor, level)} étiquette(s)</span>
                    </Button>
                ))}
            </div>
            <DialogFooter>
                <Button variant="secondary" onClick={() => setLabelsFor(null)}>Annuler</Button>
                <Button onClick={() => void printLabels()} disabled={printing}>
                    {printing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Barcode className="mr-2 h-4 w-4" />}Télécharger le PDF
                </Button>
            </DialogFooter>
        </DialogContent>
      </Dialog>
    {isGroupManagerOpen && 
      <LocationGroupManager 
            isOpen={isGroupManagerOpen}
            onOpenChange={setIsGroupManagerOpen}
            locations={locations}
            onUpdateGroups={onUpdateGroups}
        />
    }
    </>
  );
}
