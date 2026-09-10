
"use client";

import { useState, useEffect, useMemo } from 'react';
import type { Location } from '@/lib/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ScrollArea } from '@/components/ui/scroll-area';
import { PlusCircle, Trash2, Pencil, Save, X, ChevronDown } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '../ui/alert-dialog';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';


type LocationGroupManagerProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  locations: Location[];
  onUpdateGroups: (locationId: string, groups: string[]) => void;
};

type GroupUpdate = {
    locationId: string;
    groups: string[];
}

export default function LocationGroupManager({ isOpen, onOpenChange, locations, onUpdateGroups }: LocationGroupManagerProps) {
  const [allGroups, setAllGroups] = useState<Set<string>>(new Set());
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupName, setEditingGroupName] = useState<string | null>(null);
  const [tempEditedName, setTempEditedName] = useState('');
  const [groupUpdates, setGroupUpdates] = useState<GroupUpdate[]>([]);

  useEffect(() => {
    const groups = new Set<string>();
    locations.forEach(loc => {
      loc.groups?.forEach(group => groups.add(group));
    });
    setAllGroups(groups);
  }, [locations]);

  const handleAddGroup = () => {
    if (newGroupName && !allGroups.has(newGroupName)) {
      setAllGroups(new Set(allGroups).add(newGroupName));
      setNewGroupName('');
    }
  };

  const handleStartEdit = (groupName: string) => {
    setEditingGroupName(groupName);
    setTempEditedName(groupName);
  };
  
  const handleConfirmEdit = () => {
      if (!editingGroupName || !tempEditedName || editingGroupName === tempEditedName) {
          setEditingGroupName(null);
          return;
      }

      // Update group name in allGroups
      const newAllGroups = new Set(allGroups);
      newAllGroups.delete(editingGroupName);
      newAllGroups.add(tempEditedName);
      setAllGroups(newAllGroups);

      // Update group name for all locations that have it
      const updatedLocations: GroupUpdate[] = locations
        .filter(loc => loc.groups?.includes(editingGroupName))
        .map(loc => {
            const newGroups = loc.groups!.map(g => g === editingGroupName ? tempEditedName : g);
            return { locationId: loc.id, groups: newGroups };
        });

      // Merge with existing updates
      setGroupUpdates(currentUpdates => {
          const updatesMap = new Map(currentUpdates.map(u => [u.locationId, u.groups]));
          updatedLocations.forEach(u => updatesMap.set(u.locationId, u.groups));
          return Array.from(updatesMap, ([locationId, groups]) => ({ locationId, groups }));
      });
      
      setEditingGroupName(null);
      setTempEditedName('');
  };


  const handleDeleteGroup = (groupName: string) => {
    // Remove from allGroups
    const newAllGroups = new Set(allGroups);
    newAllGroups.delete(groupName);
    setAllGroups(newAllGroups);
    
    // Stage updates to remove this group from all locations
     const updatedLocations: GroupUpdate[] = locations
        .filter(loc => loc.groups?.includes(groupName))
        .map(loc => {
            const newGroups = loc.groups!.filter(g => g !== groupName);
            return { locationId: loc.id, groups: newGroups };
        });
     
      setGroupUpdates(currentUpdates => {
          const updatesMap = new Map(currentUpdates.map(u => [u.locationId, u.groups]));
          updatedLocations.forEach(u => updatesMap.set(u.locationId, u.groups));
          return Array.from(updatesMap, ([locationId, groups]) => ({ locationId, groups }));
      });
  };

  const handleToggleLocationInGroup = (locationId: string, groupName: string, checked: boolean) => {
    const loc = locations.find(l => l.id === locationId);
    if (!loc) return;

    let currentGroups = loc.groups || [];
    const updateForThisLoc = groupUpdates.find(u => u.locationId === locationId);
    if(updateForThisLoc) {
        currentGroups = updateForThisLoc.groups;
    }
    
    const newGroups = checked
      ? [...currentGroups, groupName]
      : currentGroups.filter(g => g !== groupName);
    
    setGroupUpdates(currentUpdates => {
        const existingUpdateIndex = currentUpdates.findIndex(u => u.locationId === locationId);
        if (existingUpdateIndex > -1) {
            const newUpdates = [...currentUpdates];
            newUpdates[existingUpdateIndex] = { locationId, groups: newGroups };
            return newUpdates;
        }
        return [...currentUpdates, { locationId, groups: newGroups }];
    });
  };

  const handleSaveChanges = () => {
    groupUpdates.forEach(update => {
        onUpdateGroups(update.locationId, update.groups);
    });
    setGroupUpdates([]);
    onOpenChange(false);
  };

  const getGroupsForLocation = (locationId: string) => {
    const update = groupUpdates.find(u => u.locationId === locationId);
    if (update) {
        return update.groups;
    }
    return locations.find(l => l.id === locationId)?.groups || [];
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Gérer les groupes de compatibilité</DialogTitle>
          <DialogDescription>
            Créez des groupes et assignez-y des localisations. Les localisations dans le même groupe sont compatibles.
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          <div className="flex gap-2">
            <Input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Nom du nouveau groupe"
              onKeyDown={(e) => e.key === 'Enter' && handleAddGroup()}
            />
            <Button onClick={handleAddGroup}><PlusCircle className="mr-2" /> Ajouter</Button>
          </div>
          
          <ScrollArea className="h-72 border rounded-md p-4">
            <div className="space-y-2">
                {Array.from(allGroups).map(group => (
                    <Collapsible key={group} className="space-y-2 border-b last:border-b-0 pb-2 group/collapsible">
                        <div className="flex items-center justify-between">
                            <CollapsibleTrigger asChild>
                                <div className="flex items-center gap-2 cursor-pointer flex-grow">
                                    <h3 className="font-semibold">{group}</h3>
                                     <ChevronDown className="h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-180" />
                                </div>
                            </CollapsibleTrigger>
                             <div className="flex gap-2 items-center">
                                {editingGroupName === group ? (
                                    <div className="flex gap-2 items-center">
                                        <Input value={tempEditedName} onChange={e => setTempEditedName(e.target.value)} className="h-8"/>
                                        <Button size="icon" className="h-8 w-8" onClick={handleConfirmEdit}><Save /></Button>
                                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditingGroupName(null)}><X /></Button>
                                    </div>
                                ) : (
                                     <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleStartEdit(group)}><Pencil /></Button>
                                )}
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="destructive" size="icon" className="h-8 w-8"><Trash2 /></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Supprimer le groupe "{group}" ?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                Cette action est irréversible et retirera ce groupe de toutes les localisations.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDeleteGroup(group)}>Supprimer</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        </div>
                        <CollapsibleContent>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-2 pl-2 pt-2">
                                {locations.map(loc => {
                                    const locationGroups = getGroupsForLocation(loc.id);
                                    return (
                                        <div key={loc.id} className="flex items-center justify-between">
                                            <Label htmlFor={`switch-${group}-${loc.id}`}>{loc.name}</Label>
                                            <Switch
                                                id={`switch-${group}-${loc.id}`}
                                                checked={locationGroups.includes(group)}
                                                onCheckedChange={(checked) => handleToggleLocationInGroup(loc.id, group, checked)}
                                            />
                                        </div>
                                    )
                                })}
                            </div>
                        </CollapsibleContent>
                    </Collapsible>
                ))}
                {allGroups.size === 0 && <p className="text-center text-muted-foreground py-10">Aucun groupe créé.</p>}
            </div>
          </ScrollArea>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fermer</Button>
          <Button onClick={handleSaveChanges} disabled={groupUpdates.length === 0}>Sauvegarder les changements</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
