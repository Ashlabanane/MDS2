

"use client";

import { useState, useMemo, useEffect } from 'react';
import type { Product, Location, Supplier, Category, Rayon, ProductInput } from '@/lib/types';
import Image from "next/image";
import { runAction } from "@/lib/action";
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Dialog, DialogContent, DialogHeader, DialogTitle,  DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Archive, Check, Download, ClipboardCheck, ZoomIn } from 'lucide-react';
import { DlcPicker } from '../products/StockEditDialog';
import { parseISO } from 'date-fns';
import { Badge } from '../ui/badge';
import ProductDetailDialog from '../products/ProductDetailDialog';
import ProductForm from '../products/ProductForm';


type InventoryProps = {
  products: Product[];
  locations: Location[];
  suppliers: Supplier[];
  onUpdateProductDetails: (productId: string, updates: Partial<Product> & { movementType?: "adjustment" | "inventory" }) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  categories: Category[];
  rayons: Rayon[];
};

export default function Inventory({ products, locations, suppliers, onUpdateProductDetails, onUpdateProduct, onDeleteProduct, categories, rayons }: InventoryProps) {
  // Les produits déjà comptés sont conservés sur l'appareil (reprise possible après rechargement).
  const [inventoriedItems, setInventoriedItems] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem("mds-inventory-done") ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("mds-inventory-done", JSON.stringify([...inventoriedItems]));
    } catch {
      // stockage indisponible
    }
  }, [inventoriedItems]);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [editData, setEditData] = useState<{ location: string, stock: number | string, dlc?: Date }>({ location: "", stock: "" });
  const [zoomedProduct, setZoomedProduct] = useState<Product | null>(null);
  const [productToEditInForm, setProductToEditInForm] = useState<Product | null>(null);

  const groupedProducts = useMemo(() => {
    const groups: { [key: string]: Product[] } = {};
    products.forEach(p => {
      const locationName = locations.find(l => l.id === p.locationId)?.name || "Non classé";
      if (!groups[locationName]) {
        groups[locationName] = [];
      }
      groups[locationName].push(p);
    });
    return Object.keys(groups).sort().reduce((acc, key) => {
        acc[key] = groups[key];
        return acc;
    }, {} as { [key: string]: Product[] });
  }, [products, locations]);

  const handleToggleInventoried = (productId: string) => {
    setInventoriedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(productId)) {
        newSet.delete(productId);
      } else {
        newSet.add(productId);
      }
      return newSet;
    });
  };

  const handleEdit = (product: Product) => {
    setEditProduct(product);
    setEditData({
      location: product.locationId || "",
      stock: product.stock,
      dlc: product.dlc ? parseISO(product.dlc) : undefined,
    });
  };
  
  const handleOpenEditForm = (product: Product) => {
    setZoomedProduct(null);
    setProductToEditInForm(product);
  };
  
  const handleSaveProduct = (productData: ProductInput, newImage?: string) => {
    if (productToEditInForm) {
      onUpdateProduct({ ...productToEditInForm, ...productData } as Product, newImage);
      setProductToEditInForm(null);
    }
  };
  
  const handleDeleteProductFromForm = (productId: string) => {
    onDeleteProduct(productId);
    setProductToEditInForm(null);
  };

  const handleSaveEdit = () => {
    if (editProduct) {
      const newStock = Number(editData.stock);
      onUpdateProductDetails(editProduct.id, {
        locationId: editData.location || undefined,
        ...(newStock !== editProduct.stock && !isNaN(newStock) ? { stock: newStock, movementType: "inventory" as const } : {}),
        dlc: editData.dlc ? editData.dlc.toISOString() : undefined,
      });
      setEditProduct(null);
    }
  };
  

  const generatePdf = async () => {
    const productsToInclude = products.filter(p => inventoriedItems.has(p.id) && p.stock > 0);
    if (productsToInclude.length === 0) {
      await runAction(async () => { throw new Error("Aucun produit compté avec du stock : cochez les produits inventoriés."); });
      return;
    }
    const ok = await runAction(async () => {
      const { downloadInventoryPdf } = await import("@/lib/pdf/inventory");
      await downloadInventoryPdf(productsToInclude, suppliers);
      return true;
    }, { success: "Inventaire généré.", error: "Génération du PDF impossible" });
    if (ok) setInventoriedItems(new Set());
  };

  return (
    <>
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <CardTitle className="flex items-center gap-2"><ClipboardCheck/> Inventaire <span className="text-sm font-normal text-muted-foreground">({inventoriedItems.size} / {products.length} comptés)</span></CardTitle>
           <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button><Download className="mr-2"/> Générer le PDF</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Générer le PDF d'inventaire ?</AlertDialogTitle>
                  <AlertDialogDescription>Le document sera créé avec les données de stock des produits marqués comme "faits".</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction onClick={generatePdf}>Générer</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
           </AlertDialog>
        </div>
        <CardDescription>
            Passez en revue chaque produit, mettez à jour si nécessaire, et marquez-le comme "fait".
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Accordion type="multiple" className="w-full space-y-2">
            {Object.entries(groupedProducts).map(([locationName, productsInLocation]) => (
                <AccordionItem value={locationName} key={locationName} className="border rounded-md px-4 bg-card">
                    <AccordionTrigger className="text-lg font-semibold hover:no-underline">{locationName}</AccordionTrigger>
                    <AccordionContent className="pt-4 space-y-2">
                       {productsInLocation.map(product => {
                           const isDone = inventoriedItems.has(product.id);
                           const stockValue = product.isPack ? product.stock.toFixed(2) : product.stock;
                           return (
                             <div key={product.id} className={`flex items-center gap-4 p-2 rounded-md transition-colors ${isDone ? 'bg-green-100 dark:bg-green-900/50' : 'bg-background'}`}>
                                <div className="relative group cursor-pointer" onClick={() => setZoomedProduct(product)}>
                                    <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover"/>
                                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                                        <ZoomIn className="h-5 w-5 text-white"/>
                                    </div>
                                </div>
                                <div className="flex-grow">
                                    <p className="font-semibold">{product.name.toUpperCase()}</p>
                                    <Badge variant={product.stock > 0 ? "secondary" : "destructive"}>
                                        Stock: {stockValue} {product.isPack ? 'packs' : ''}
                                    </Badge>
                                </div>
                                <div className="flex gap-2">
                                    <Button variant="outline" size="icon" onClick={() => handleEdit(product)}>
                                        <Archive className="h-4 w-4"/>
                                    </Button>
                                    <Button variant={isDone ? "secondary" : "default"} size="icon" onClick={() => handleToggleInventoried(product.id)}>
                                        <Check className="h-4 w-4"/>
                                    </Button>
                                </div>
                             </div>
                           )
                       })}
                    </AccordionContent>
                </AccordionItem>
            ))}
        </Accordion>
      </CardContent>
    </Card>
      <Dialog open={!!editProduct} onOpenChange={(open) => !open && setEditProduct(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mettre à jour: {editProduct?.name.toUpperCase()}</DialogTitle>
          </DialogHeader>
           <div className="py-4 space-y-4">
                 <div>
                    <Label>Localisation</Label>
                    <Select onValueChange={(value) => setEditData(d => ({...d, location: value}))} value={editData.location}>
                        <SelectTrigger>
                            <SelectValue placeholder="Choisir une nouvelle localisation" />
                        </SelectTrigger>
                        <SelectContent>
                            {locations.map((loc) => (
                                <SelectItem key={loc.id} value={loc.id}>
                                    {loc.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                 </div>
                 <div>
                    <Label>Stock</Label>
                    <Input type="number" step="any" value={editData.stock} onChange={(e) => setEditData(d => ({...d, stock: e.target.value}))}/>
                 </div>
                 <div>
                    <Label>DLC</Label>
                    <DlcPicker value={editData.dlc} onChange={(date) => setEditData(d => ({...d, dlc: date}))} disabled={false} />
                 </div>
            </div>
            <DialogFooter>
                <Button variant="ghost" onClick={() => setEditProduct(null)}>Annuler</Button>
                <Button onClick={handleSaveEdit}>Sauvegarder</Button>
            </DialogFooter>
        </DialogContent>
      </Dialog>
       <ProductDetailDialog
        product={zoomedProduct}
        locations={locations}
        suppliers={suppliers}
        onOpenChange={() => setZoomedProduct(null)}
        onEdit={handleOpenEditForm}
      />
       {productToEditInForm && (
        <ProductForm 
            isOpen={!!productToEditInForm} 
            setIsOpen={(open) => !open && setProductToEditInForm(null)}
            productToEdit={productToEditInForm} 
            onSave={handleSaveProduct}
            onDelete={handleDeleteProductFromForm}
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

    




      

