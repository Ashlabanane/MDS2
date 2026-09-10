"use client";

import { useState } from 'react';
import type { Category } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PlusCircle, Trash2, Pencil, Save, X, ToggleRight, ChevronDown } from 'lucide-react';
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

type CategoryListProps = {
  categories: Category[];
  onAdd: (name: string, parentId?: string) => void;
  onDelete: (id: string) => void;
  onUpdate: (id: string, name: string) => void;
  deleteMode: boolean;
  setDeleteMode: (mode: boolean) => void;
};

export default function CategoryList({ categories, onAdd, onDelete, onUpdate, deleteMode, setDeleteMode }: CategoryListProps) {
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newSubCategoryName, setNewSubCategoryName] = useState('');
  const [selectedParent, setSelectedParent] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');

  const mainCategories = categories.filter(c => !c.parentId);
  const subCategories = (parentId: string) => categories.filter(c => c.parentId === parentId);

  const handleAddCategory = () => {
    if (newCategoryName.trim()) {
      onAdd(newCategoryName.trim());
      setNewCategoryName('');
    }
  };

  const handleAddSubCategory = (parentId: string) => {
    if (newSubCategoryName.trim()) {
      onAdd(newSubCategoryName.trim(), parentId);
      setNewSubCategoryName('');
      setSelectedParent('');
    }
  };

  const startEditing = (category: Category) => {
    setEditingCategoryId(category.id);
    setEditingCategoryName(category.name);
  };
  
  const cancelEditing = () => {
    setEditingCategoryId(null);
    setEditingCategoryName('');
  };

  const handleUpdate = () => {
    if (editingCategoryId && editingCategoryName.trim()) {
      onUpdate(editingCategoryId, editingCategoryName.trim());
      cancelEditing();
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <CardTitle>Gestion des catégories</CardTitle>
          <Button variant="outline" onClick={() => setDeleteMode(!deleteMode)}>
            <ToggleRight className="mr-2 h-4 w-4" /> Mode Suppression
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex gap-2">
          <Input
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="Nom de la catégorie principale"
            onKeyDown={(e) => {
                if (e.key === 'Enter') {
                    handleAddCategory();
                }
            }}
          />
          <Button onClick={handleAddCategory}>
            <PlusCircle className="mr-2 h-4 w-4" /> Ajouter
          </Button>
        </div>
        <div className="space-y-4">
          {mainCategories.length > 0 ? (
            mainCategories.map((category) => (
              <Collapsible key={category.id} className="p-3 border rounded-md bg-card space-y-3">
                <div className="flex items-center justify-between">
                  {editingCategoryId === category.id ? (
                    <div className="flex-grow flex items-center gap-2">
                        <Input value={editingCategoryName} onChange={(e) => setEditingCategoryName(e.target.value)} />
                        <Button size="icon" onClick={handleUpdate}><Save className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={cancelEditing}><X className="h-4 w-4" /></Button>
                    </div>
                  ) : (
                    <>
                        <div className="flex items-center gap-2">
                             <CollapsibleTrigger asChild>
                                <Button variant="ghost" size="icon">
                                    <ChevronDown className="h-4 w-4 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                                </Button>
                            </CollapsibleTrigger>
                            <span className="font-semibold">{category.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Button variant="ghost" size="icon" onClick={() => startEditing(category)}>
                                <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => setSelectedParent(selectedParent === category.id ? '' : category.id)}>
                            <PlusCircle className=" h-4 w-4" />
                            </Button>
                            {deleteMode && (
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="destructive" size="icon"><Trash2 className="h-4 w-4" /></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader><AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible et supprimera toutes les sous-catégories associées.</AlertDialogDescription></AlertDialogHeader>
                                        <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => onDelete(category.id)}>Supprimer</AlertDialogAction></AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            )}
                        </div>
                    </>
                  )}
                </div>
                <CollapsibleContent>
                  <div className="space-y-2">
                    {subCategories(category.id).map(sub => (
                       <div key={sub.id} className="flex items-center justify-between p-2 border rounded-md ml-4">
                         {editingCategoryId === sub.id ? (
                             <div className="flex-grow flex items-center gap-2">
                                <Input value={editingCategoryName} onChange={(e) => setEditingCategoryName(e.target.value)} />
                                <Button size="icon" onClick={handleUpdate}><Save className="h-4 w-4" /></Button>
                                <Button size="icon" variant="ghost" onClick={cancelEditing}><X className="h-4 w-4" /></Button>
                            </div>
                         ) : (
                             <>
                                <span>{sub.name}</span>
                                <div className="flex items-center gap-2">
                                   <Button variant="ghost" size="icon" onClick={() => startEditing(sub)}>
                                        <Pencil className="h-4 w-4" />
                                    </Button>
                                    {deleteMode && (
                                         <AlertDialog>
                                            <AlertDialogTrigger asChild>
                                                <Button variant="destructive" size="icon"><Trash2 className="h-4 w-4" /></Button>
                                            </AlertDialogTrigger>
                                            <AlertDialogContent>
                                                <AlertDialogHeader><AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription></AlertDialogHeader>
                                                <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => onDelete(sub.id)}>Supprimer</AlertDialogAction></AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                    )}
                                </div>
                             </>
                         )}
                      </div>
                    ))}
                    
                    {selectedParent === category.id && (
                      <div className="flex gap-2 ml-4 pt-2 border-t">
                        <Input
                          value={newSubCategoryName}
                          onChange={(e) => setNewSubCategoryName(e.target.value)}
                          placeholder={`Nouvelle sous-catégorie pour ${category.name}`}
                          onKeyDown={(e) => e.key === 'Enter' && handleAddSubCategory(category.id)}
                        />
                        <Button onClick={() => handleAddSubCategory(category.id)}>Ajouter</Button>
                      </div>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            ))
          ) : (
            <p className="text-center text-muted-foreground py-4">Aucune catégorie pour le moment.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
