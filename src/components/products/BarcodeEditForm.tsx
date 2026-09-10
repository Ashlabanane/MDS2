
"use client";

import { useEffect, useState } from "react";
import dynamic from 'next/dynamic';
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Product } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { ScanLine } from "lucide-react";

const BarcodeScanner = dynamic(() => import('./BarcodeScanner'), { ssr: false });

const formSchema = z.object({
  barcode1: z.string().optional(),
  barcode2: z.string().optional(),
  cartonBarcode1: z.string().optional(),
  cartonBarcode2: z.string().optional(),
});

type BarcodeFormProps = {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  productToEdit: Product | null;
  onSave: (product: Omit<Product, 'id' | 'image'>) => void;
};

export default function BarcodeEditForm({
  isOpen,
  setIsOpen,
  productToEdit,
  onSave,
}: BarcodeFormProps) {
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      barcode1: '',
      barcode2: '',
      cartonBarcode1: '',
      cartonBarcode2: '',
    },
  });

  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState(false);
  const [scannerTargetField, setScannerTargetField] = useState<keyof z.infer<typeof formSchema> | null>(null);

  useEffect(() => {
    if (productToEdit) {
      form.reset({
        barcode1: productToEdit.barcode1 || '',
        barcode2: productToEdit.barcode2 || '',
        cartonBarcode1: productToEdit.cartonBarcode1 || '',
        cartonBarcode2: productToEdit.cartonBarcode2 || '',
      });
    }
  }, [productToEdit, form]);

  const onSubmit = (values: z.infer<typeof formSchema>) => {
    if (!productToEdit) return;
    
    // We only update barcodes, so we spread the original product data
    const updatedProductData = {
      ...productToEdit,
      ...values,
    };
    
    onSave(updatedProductData);
    setIsOpen(false);
  };

  const handleBarcodeScan = (scannedCode: string) => {
    if (scannerTargetField) {
      form.setValue(scannerTargetField, scannedCode);
    }
    setIsBarcodeScannerOpen(false);
    setScannerTargetField(null);
  };

  const openScanner = (fieldName: keyof z.infer<typeof formSchema>) => {
    setScannerTargetField(fieldName);
    setIsBarcodeScannerOpen(true);
  };
  
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
    }
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier les codes-barres de "{productToEdit?.name.toUpperCase()}"</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4">
              <div className="space-y-2">
                <FormLabel>Codes-barres Produit</FormLabel>
                <FormField name="barcode1" control={form.control} render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <div className="flex gap-2">
                        <Input placeholder="Code-barres 1" {...field} onKeyDown={handleKeyDown} />
                        <Button type="button" variant="outline" size="icon" onClick={() => openScanner('barcode1')}><ScanLine className="h-4 w-4" /></Button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField name="barcode2" control={form.control} render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <div className="flex gap-2">
                        <Input placeholder="Code-barres 2 (facultatif)" {...field} onKeyDown={handleKeyDown} />
                        <Button type="button" variant="outline" size="icon" onClick={() => openScanner('barcode2')}><ScanLine className="h-4 w-4" /></Button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>

              <div className="space-y-2">
                <FormLabel>Codes-barres Carton</FormLabel>
                <FormField name="cartonBarcode1" control={form.control} render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <div className="flex gap-2">
                        <Input placeholder="Code-barres carton 1 (facultatif)" {...field} onKeyDown={handleKeyDown} />
                        <Button type="button" variant="outline" size="icon" onClick={() => openScanner('cartonBarcode1')}><ScanLine className="h-4 w-4" /></Button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField name="cartonBarcode2" control={form.control} render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <div className="flex gap-2">
                        <Input placeholder="Code-barres carton 2 (facultatif)" {...field} onKeyDown={handleKeyDown} />
                        <Button type="button" variant="outline" size="icon" onClick={() => openScanner('cartonBarcode2')}><ScanLine className="h-4 w-4" /></Button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setIsOpen(false)}>Annuler</Button>
                <Button type="submit">Sauvegarder</Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
      {isBarcodeScannerOpen && (
        <Dialog open={isBarcodeScannerOpen} onOpenChange={setIsBarcodeScannerOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Scanner le code-barres</DialogTitle>
            </DialogHeader>
            <BarcodeScanner onScan={handleBarcodeScan} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
