
"use client";

import { useState } from 'react';
import { db } from '@/lib/firebase';
import { collection, getDocs, writeBatch, doc, DocumentData, FieldValue, deleteField } from 'firebase/firestore';
import type { Product } from '@/lib/types';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { Progress } from '@/components/ui/progress';

type MaintenanceTabProps = {
  allProducts: Product[];
};

export default function MaintenanceTab({ allProducts }: MaintenanceTabProps) {
  const { toast } = useToast();
  const [isMigrating, setIsMigrating] = useState(false);
  const [progress, setProgress] = useState(0);

  const handleBarcodeMigration = async () => {
    setIsMigrating(true);
    setProgress(0);

    try {
      const productsSnapshot = await getDocs(collection(db, 'products'));
      const totalProducts = productsSnapshot.size;
      const batch = writeBatch(db);
      let operations = 0;

      productsSnapshot.forEach((productDoc, index) => {
        const productData = productDoc.data() as Product & { barcode?: string; barcodes?: string[] };
        let needsUpdate = false;
        const updateData: { [key: string]: any } = {};

        // Check if old fields exist
        if ('barcode' in productData || 'barcodes' in productData) {
          needsUpdate = true;
          const oldBarcodes: string[] = [];
          if (productData.barcode) {
            oldBarcodes.push(productData.barcode);
          }
          if (Array.isArray(productData.barcodes)) {
            oldBarcodes.push(...productData.barcodes);
          }

          const uniqueBarcodes = [...new Set(oldBarcodes)].filter(Boolean);

          // Assign to new fields
          if (uniqueBarcodes.length > 0) updateData.barcode1 = uniqueBarcodes[0];
          if (uniqueBarcodes.length > 1) updateData.barcode2 = uniqueBarcodes[1];
          // Assuming carton barcodes are not in old fields, so not touching them.

          // Prepare to delete old fields
          updateData.barcode = deleteField();
          updateData.barcodes = deleteField();
        }

        if (needsUpdate) {
          batch.update(doc(db, 'products', productDoc.id), updateData);
          operations++;
        }
        
        setProgress(((index + 1) / totalProducts) * 100);
      });

      if (operations > 0) {
        await batch.commit();
        toast({
          title: "Migration terminée !",
          description: `${operations} produit(s) ont été mis à jour.`,
        });
      } else {
        toast({
          title: "Aucune action requise",
          description: "Tous les produits sont déjà au nouveau format.",
        });
      }

    } catch (error) {
      console.error("Erreur lors de la migration des codes-barres:", error);
      toast({
        variant: "destructive",
        title: "Erreur de migration",
        description: "Une erreur est survenue. Veuillez consulter la console.",
      });
    } finally {
      setIsMigrating(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Maintenance</CardTitle>
        <CardDescription>
          Outils pour la maintenance et la mise à jour des données de l'application.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Card className="p-4">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="font-semibold">Migration des codes-barres</h3>
              <p className="text-sm text-muted-foreground">
                Met à jour les anciens formats de codes-barres vers la nouvelle structure. À n'exécuter qu'une seule fois.
              </p>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button disabled={isMigrating}>Lancer la migration</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Confirmer la migration ?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Cette action va parcourir tous les produits pour mettre à jour la structure des codes-barres.
                    Cette opération est sûre mais ne doit être exécutée qu'une fois.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                  <AlertDialogAction onClick={handleBarcodeMigration}>Confirmer</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          {isMigrating && (
            <div className="mt-4">
              <Progress value={progress} />
              <p className="text-sm text-muted-foreground text-center mt-2">Migration en cours... {Math.round(progress)}%</p>
            </div>
          )}
        </Card>
      </CardContent>
    </Card>
  );
}
