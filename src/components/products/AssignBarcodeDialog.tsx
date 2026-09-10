
"use client";

import { useState, useMemo } from 'react';
import type { Product } from '@/lib/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search } from 'lucide-react';
import Image from 'next/image';
import { useDebounce } from '@/hooks/use-debounce';
import { normalizeString } from '@/lib/utils';

type AssignBarcodeDialogProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  unmatchedBarcode: string;
  onAssign: (product: Product, barcode: string) => void;
};

export default function AssignBarcodeDialog({
  isOpen,
  onOpenChange,
  products,
  unmatchedBarcode,
  onAssign,
}: AssignBarcodeDialogProps) {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);

  const filteredProducts = useMemo(() => {
    if (debouncedSearch.length < 3) return [];
    const normalizedSearch = normalizeString(debouncedSearch);
    return products.filter(p => normalizeString(p.name).includes(normalizedSearch));
  }, [debouncedSearch, products]);

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl h-[70vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Assigner le code-barres</DialogTitle>
          <DialogDescription>
            Le code-barres <span className="font-mono bg-muted px-1 rounded-sm">{unmatchedBarcode}</span> n'a pas été trouvé.
            Veuillez le lier à un produit existant.
          </DialogDescription>
        </DialogHeader>
        <div className="relative mt-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
          <Input
            placeholder="Rechercher un produit..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <ScrollArea className="flex-grow border rounded-md mt-2">
          <div className="p-2 space-y-1">
            {filteredProducts.map(product => (
              <div key={product.id} className="flex items-center p-2 rounded-md hover:bg-muted">
                <Image src={product.image} alt={product.name} width={32} height={32} className="rounded object-cover" />
                <span className="flex-grow ml-2">{product.name.toUpperCase()}</span>
                <Button size="sm" onClick={() => onAssign(product, unmatchedBarcode)}>
                  Assigner
                </Button>
              </div>
            ))}
            {debouncedSearch.length >= 3 && filteredProducts.length === 0 && (
                <p className="text-center text-muted-foreground p-4">Aucun produit trouvé.</p>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
