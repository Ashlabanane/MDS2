
"use client";

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PlusCircle, Trash2, Pencil, Save, X, ToggleRight } from 'lucide-react';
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

type GenericItem = {
    id: string;
    name: string;
}

type GenericManagementListProps = {
  title: string;
  items: GenericItem[];
  onAdd: (name: string) => void;
  onDelete: (id: string) => void;
  onUpdate: (id: string, name: string) => void;
  deleteMode: boolean;
  setDeleteMode: (mode: boolean) => void;
  placeholder: string;
};

export default function GenericManagementList({ title, items, onAdd, onDelete, onUpdate, deleteMode, setDeleteMode, placeholder }: GenericManagementListProps) {
  const [newItemName, setNewItemName] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingItemName, setEditingItemName] = useState('');
  
  const handleAddItem = () => {
    if (newItemName.trim()) {
      onAdd(newItemName.trim());
      setNewItemName('');
    }
  };

  const startEditing = (item: GenericItem) => {
    setEditingItemId(item.id);
    setEditingItemName(item.name);
  };
  
  const cancelEditing = () => {
    setEditingItemId(null);
    setEditingItemName('');
  };

  const handleUpdate = () => {
    if (editingItemId && editingItemName.trim()) {
      onUpdate(editingItemId, editingItemName.trim());
      cancelEditing();
    }
  };


  return (
    <Card>
      <CardHeader>
         <div className="flex justify-between items-center">
            <CardTitle>{title}</CardTitle>
            <Button variant="outline" onClick={() => setDeleteMode(!deleteMode)}>
              <ToggleRight className="mr-2 h-4 w-4" /> Mode Suppression
            </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex gap-2">
          <Input
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            placeholder={placeholder}
            onKeyDown={(e) => e.key === 'Enter' && handleAddItem()}
          />
          <Button onClick={handleAddItem}>
            <PlusCircle className="mr-2 h-4 w-4" /> Ajouter
          </Button>
        </div>
        <div className="space-y-4">
          {items.length > 0 ? (
            items.map((item) => (
              <div key={item.id} className="p-3 border rounded-md bg-card flex items-center justify-between">
                 {editingItemId === item.id ? (
                    <div className="flex-grow flex items-center gap-2">
                        <Input value={editingItemName} onChange={(e) => setEditingItemName(e.target.value)} />
                        <Button size="icon" onClick={handleUpdate}><Save className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={cancelEditing}><X className="h-4 w-4" /></Button>
                    </div>
                  ) : (
                    <>
                      <span className="font-semibold">{item.name}</span>
                      <div className="flex items-center gap-2">
                          <Button variant="ghost" size="icon" onClick={() => startEditing(item)}>
                              <Pencil className="h-4 w-4" />
                          </Button>
                          {deleteMode && (
                              <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                      <Button variant="destructive" size="icon"><Trash2 className="h-4 w-4" /></Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent>
                                      <AlertDialogHeader><AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible et déliera cet élément de tous les produits associés.</AlertDialogDescription></AlertDialogHeader>
                                      <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => onDelete(item.id)}>Supprimer</AlertDialogAction></AlertDialogFooter>
                                  </AlertDialogContent>
                              </AlertDialog>
                          )}
                      </div>
                    </>
                  )}
              </div>
            ))
          ) : (
            <p className="text-center text-muted-foreground py-4">Aucun élément pour le moment.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
