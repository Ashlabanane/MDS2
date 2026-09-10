

"use client";

import { useState, useMemo } from 'react';
import type { Product, Location, Supplier } from '@/lib/types';
import Image from "next/image";
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { FileQuestion, AlertCircle, Pencil } from 'lucide-react';
import ProductForm from '../products/ProductForm';
import { Badge } from '../ui/badge';

type MissingDataProductsProps = {
  products: Product[];
  categories: any[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: any[];
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
};

export default function MissingDataProducts({ 
    products, 
    categories, 
    locations, 
    suppliers, 
    rayons, 
    onUpdateProduct, 
    onDeleteProduct 
}: MissingDataProductsProps) {
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);

  const { missingPrice, missingLogistics } = useMemo(() => {
    const missingPrice: Product[] = [];
    const missingLogistics: Product[] = [];

    products.forEach(p => {
      const hasMissingPrice = !p.purchasePrice || !p.sellingPrice || !p.tva;
      const hasMissingLogistics = !p.weight || !p.itemsPerPallet;

      if (hasMissingPrice) {
        missingPrice.push(p);
      }
      if (hasMissingLogistics) {
        missingLogistics.push(p);
      }
    });

    return { missingPrice, missingLogistics };
  }, [products]);

  const handleEdit = (product: Product) => {
    setProductToEdit(product);
  };
  
  const handleSave = (productData: Omit<Product, 'id' | 'image'>, newImage?: string) => {
    if (productToEdit) {
      onUpdateProduct({ ...productToEdit, ...productData }, newImage);
      setProductToEdit(null);
    }
  };

  const renderProductList = (productList: Product[]) => (
    <div className="space-y-2">
      {productList.length > 0 ? (
        productList.map(product => (
          <div key={product.id} className="flex items-center gap-4 p-2 rounded-md bg-background border">
            <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover aspect-square" />
            <div className="flex-grow">
              <p className="font-semibold">{product.name.toUpperCase()}</p>
              <div className='flex gap-1 mt-1'>
                {!product.purchasePrice && <Badge variant="destructive">Prix Achat</Badge>}
                {!product.sellingPrice && <Badge variant="destructive">Prix Vente</Badge>}
                {!product.tva && <Badge variant="destructive">TVA</Badge>}
                {!product.weight && <Badge variant="destructive">Poids</Badge>}
                {!product.itemsPerPallet && <Badge variant="destructive">Qté/Palette</Badge>}
              </div>
            </div>
            <Button variant="outline" size="icon" onClick={() => handleEdit(product)}>
              <Pencil className="h-4 w-4" />
            </Button>
          </div>
        ))
      ) : (
        <p className="text-muted-foreground text-center py-4">Tous les produits sont complets ici.</p>
      )}
    </div>
  );

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileQuestion />
            Produits à compléter
          </CardTitle>
          <CardDescription>
            Liste des produits avec des informations manquantes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Accordion type="multiple" className="w-full space-y-2">
            <AccordionItem value="missing-price" className="border rounded-md px-4 bg-card">
              <AccordionTrigger className="text-lg font-semibold hover:no-underline">
                Informations de prix manquantes ({missingPrice.length})
              </AccordionTrigger>
              <AccordionContent className="pt-4">
                {renderProductList(missingPrice)}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="missing-logistics" className="border rounded-md px-4 bg-card">
              <AccordionTrigger className="text-lg font-semibold hover:no-underline">
                Informations logistiques manquantes ({missingLogistics.length})
              </AccordionTrigger>
              <AccordionContent className="pt-4">
                {renderProductList(missingLogistics)}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>
      {productToEdit && (
        <ProductForm 
            isOpen={!!productToEdit} 
            setIsOpen={(open) => !open && setProductToEdit(null)}
            productToEdit={productToEdit} 
            onSave={handleSave}
            onDelete={onDeleteProduct}
            categories={categories}
            locations={locations}
            suppliers={suppliers}
            rayons={rayons}
            allProducts={products}
        />
       )}
    </>
  );
}
