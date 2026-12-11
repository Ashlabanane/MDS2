

"use client";

import { useEffect, useState, useRef, useMemo } from "react";
import dynamic from 'next/dynamic';
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Product, Category, Location, Supplier, Rayon, SecondarySupplier, ProductInput, Tva } from "@/lib/types";
import { useOptionalData } from "@/contexts/DataContext";
import { DEFAULT_SETTINGS } from "@/lib/defaults";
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
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Camera, AlertCircle, ScanLine, VideoOff, RefreshCw, Trash2, Calculator, Users } from "lucide-react";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { DlcPicker } from "./StockEditDialog";
import {  calculateMargin } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import MultiSupplierDialog from "./MultiSupplierDialog";

const BarcodeScanner = dynamic(() => import('./BarcodeScanner'), { ssr: false });

const formSchema = z.object({
  name: z.string().min(2, { message: "Le nom doit contenir au moins 2 caractères." }),
  invoiceName: z.string().optional(),
  categoryId: z.string().nonempty({ message: "Veuillez sélectionner une catégorie." }),
  subCategoryId: z.string().optional(),
  stock: z.coerce.number().min(0, { message: "Le stock ne peut pas être négatif." }).default(0),
  barcode1: z.string().min(1, { message: "Le code-barres principal est requis." }),
  barcode2: z.string().optional(),
  cartonBarcode1: z.string().optional(),
  cartonBarcode2: z.string().optional(),
  locationId: z.string().optional(),
  aisle: z.string().optional(),
  rack: z.coerce.number().optional(),
  height: z.coerce.number().optional(),
  supplierId: z.string().optional(),
  rayonId: z.string().optional(),
  dlc: z.string().optional(),
  isPack: z.boolean().default(false),
  isPricePerKg: z.boolean().default(false),
  packQuantity: z.coerce.number().int().optional(),
  purchasePrice: z.coerce.number().optional(),
  sellingPrice: z.coerce.number().optional(),
  tva: z.enum(['5.5', '10', '20']).optional(),
  weight: z.coerce.number().optional(),
  fragile: z.boolean().default(false),
  margin: z.coerce.number().optional(),
  itemsPerPallet: z.coerce.number().optional(),
}).refine(data => {
    if (data.isPack) {
        return data.packQuantity && data.packQuantity > 1;
    }
    return true;
}, {
    message: "La quantité du pack doit être supérieure à 1.",
    path: ["packQuantity"],
});

type ProductFormProps = {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  productToEdit?: Partial<Product> | null;
  onSave: (product: ProductInput, newImage?: string) => void;
  onDelete: (productId: string) => void;
  barcode?: string;
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  allProducts: Product[];
};

const defaultValues: Partial<z.infer<typeof formSchema>> = { 
    name: "", 
    invoiceName: "",
    categoryId: "",
    subCategoryId: "",
    stock: 0,
    barcode1: "",
    barcode2: "",
    cartonBarcode1: "",
    cartonBarcode2: "",
    isPack: false,
    isPricePerKg: false, 
    packQuantity: '' as any,
    locationId: "", 
    aisle: "",
    rack: "" as any,
    height: "" as any,
    supplierId: "", 
    rayonId: "", 
    dlc: "", 
    purchasePrice: '' as any,
    sellingPrice: '' as any,
    tva: undefined, 
    weight: '' as any,
    fragile: false,
    margin: '' as any,
    itemsPerPallet: '' as any,
};

export default function ProductForm({
  isOpen,
  setIsOpen,
  productToEdit,
  onSave,
  onDelete,
  barcode,
  categories,
  locations,
  suppliers,
  rayons,
  allProducts,
}: ProductFormProps) {
  const { userRole } = useAuth();
  const vatRates: Tva[] = useOptionalData()?.settings.vatRates ?? DEFAULT_SETTINGS.vatRates;
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: defaultValues,
  });

  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [newImage, setNewImage] = useState<string | undefined>(undefined);
  const [isBarcodeScannerOpen, setIsBarcodeScannerOpen] = useState(false);
  const [scannerTargetField, setScannerTargetField] = useState<keyof z.infer<typeof formSchema> | null>(null);
  const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);
  const [displayedMargin, setDisplayedMargin] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  // Caméra allumée seulement à la demande (et jamais sur un poste sans caméra).
  const [cameraOn, setCameraOn] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isMultiSupplierOpen, setIsMultiSupplierOpen] = useState(false);
  const [currentSecondarySuppliers, setCurrentSecondarySuppliers] = useState<SecondarySupplier[]>([]);
  const [initialSecondarySuppliers, setInitialSecondarySuppliers] = useState<SecondarySupplier[]>([]);
  
  const mainCategories = categories.filter(c => !c.parentId);
  const selectedCategory = form.watch("categoryId");
  const subCategories = categories.filter(c => c.parentId === selectedCategory);

  const handleMarginCalculation = () => {
    const purchasePrice = form.getValues("purchasePrice");
    const sellingPrice = form.getValues("sellingPrice");
    const tva = form.getValues("tva");
    const margin = calculateMargin(sellingPrice, purchasePrice, tva);
    setDisplayedMargin(isNaN(margin) ? null : margin);
  };
  

  useEffect(() => {
    if (isOpen) {
        const productWithOldBarcode = productToEdit as Product & { barcode?: string; barcodes?: string[] };
        
        const valuesToSet: Partial<z.infer<typeof formSchema>> = { ...defaultValues };

        if (productToEdit) {
            Object.assign(valuesToSet, productToEdit);
            if(productToEdit.id) { // If it's a real product
              // Migration logic
              const oldBarcodes: string[] = [];
              if (productWithOldBarcode.barcode) oldBarcodes.push(productWithOldBarcode.barcode);
              if (Array.isArray(productWithOldBarcode.barcodes)) oldBarcodes.push(...productWithOldBarcode.barcodes);
              
              const uniqueBarcodes = [...new Set(oldBarcodes)].filter(Boolean);
              if(uniqueBarcodes.length > 0 && !productToEdit.barcode1) valuesToSet.barcode1 = uniqueBarcodes[0];
              if(uniqueBarcodes.length > 1 && !productToEdit.barcode2) valuesToSet.barcode2 = uniqueBarcodes[1];
            }
        } else if (barcode) {
            valuesToSet.barcode1 = barcode;
        }

        form.reset(valuesToSet);
        setImagePreview(productToEdit?.image || null);
        setNewImage(undefined);
        setDisplayedMargin(null);
        setCameraOn(false);
        setHasCameraPermission(null);
        
        const initialSuppliers = productToEdit?.secondarySuppliers || [];
        setCurrentSecondarySuppliers(initialSuppliers);
        setInitialSecondarySuppliers(initialSuppliers);
    } else {
        form.reset(defaultValues);
        setImagePreview(null);
        setNewImage(undefined);
        setDisplayedMargin(null);
        setCurrentSecondarySuppliers([]);
        setInitialSecondarySuppliers([]);
    }
  }, [productToEdit, isOpen, barcode, form]);
  
  const isPack = form.watch("isPack");

  useEffect(() => {
    if (selectedCategory && productToEdit?.categoryId !== selectedCategory) {
        form.setValue("subCategoryId", "");
    }
  }, [selectedCategory, productToEdit, form]);

  /** Photo importée (galerie, appareil photo du téléphone ou fichier) : recadrée en carré 400 px comme la capture. */
  const handleImportImage = (file?: File) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (canvas && context) {
        const size = Math.min(img.width, img.height);
        canvas.width = 400;
        canvas.height = 400;
        context.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 400, 400);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        setNewImage(dataUrl);
        setImagePreview(dataUrl);
        setCameraOn(false);
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleCapture = () => {
    if (videoRef.current && canvasRef.current) {
        const context = canvasRef.current.getContext('2d');
        if(context){
            const video = videoRef.current;
            const size = Math.min(video.videoWidth, video.videoHeight);
            const x = (video.videoWidth - size) / 2;
            const y = (video.videoHeight - size) / 2;
            
            canvasRef.current.width = 400;
            canvasRef.current.height = 400;
            context.drawImage(video, x, y, size, size, 0, 0, 400, 400);

            const dataUrl = canvasRef.current.toDataURL('image/jpeg');
            setNewImage(dataUrl);
            setImagePreview(dataUrl);
        }
    }
  };


  useEffect(() => {
    let stream: MediaStream | null = null;
    if (isOpen && cameraOn && !imagePreview) {
      const enableCamera = async () => {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
          setHasCameraPermission(true);
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.onloadedmetadata = () => {
              videoRef.current?.play().catch(e => console.error("Video play failed:", e));
            }
          }
        } catch (err) {
          console.error("Error accessing camera: ", err);
          setHasCameraPermission(false);
        }
      };
      enableCamera();
    }

    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject = null;
      }
    };
  }, [isOpen, cameraOn, imagePreview]);
  
  const handleSuppliersSave = (updatedSuppliers: {
    supplierId?: string;
    purchasePrice?: number;
    secondarySuppliers?: SecondarySupplier[];
  }) => {
    form.setValue('supplierId', updatedSuppliers.supplierId, { shouldDirty: true });
    form.setValue('purchasePrice', updatedSuppliers.purchasePrice, { shouldDirty: true });
    setCurrentSecondarySuppliers(updatedSuppliers.secondarySuppliers || []);
  };


  const onSubmit = (values: z.infer<typeof formSchema>) => {
    const existingProductWithSameName = allProducts.find(p => p.name.toLowerCase() === values.name.toLowerCase());
    if (existingProductWithSameName && existingProductWithSameName.id !== productToEdit?.id) {
        form.setError("name", { type: "manual", message: "Un produit avec ce nom existe déjà." });
        return;
    }
    
    const { stock, ...valuesWithoutStock } = values;
    // Le stock n'est transmis que s'il a été modifié dans le formulaire.
    const stockPart = productToEdit?.id && form.formState.dirtyFields.stock ? { stock: Number(stock) } : {};
    const productData: ProductInput = {
      ...valuesWithoutStock,
      ...stockPart,
      packQuantity: values.isPack && values.packQuantity ? Number(values.packQuantity) : undefined,
      isPricePerKg: values.isPricePerKg,
      purchasePrice: values.purchasePrice ? Number(values.purchasePrice) : undefined,
      sellingPrice: values.sellingPrice ? Number(values.sellingPrice) : undefined,
      weight: values.weight ? Number(values.weight) : undefined,
      tva: values.tva,
      fragile: values.fragile,
      dlc: values.dlc || undefined,
      margin: isNaN(calculateMargin(values.sellingPrice, values.purchasePrice, values.tva)) ? undefined : calculateMargin(values.sellingPrice, values.purchasePrice, values.tva),
      itemsPerPallet: values.itemsPerPallet ? Number(values.itemsPerPallet) : undefined,
      secondarySuppliers: currentSecondarySuppliers,
    };

    onSave(productData, newImage);
    setIsOpen(false);
  };
  
  const handleBarcodeScan = (scannedCode: string) => {
    if(scannerTargetField) {
        form.setValue(scannerTargetField, scannedCode);
    }
    setIsBarcodeScannerOpen(false);
    setScannerTargetField(null);
  }

  const openScanner = (fieldName: keyof z.infer<typeof formSchema>) => {
      setScannerTargetField(fieldName);
      setIsBarcodeScannerOpen(true);
  }
  
  const handleOpenChange = (open: boolean) => {
      const secondarySuppliersChanged = JSON.stringify(initialSecondarySuppliers) !== JSON.stringify(currentSecondarySuppliers);
      if (!open && (form.formState.isDirty || secondarySuppliersChanged)) {
          setIsConfirmCloseOpen(true);
      } else {
          setIsOpen(open);
      }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
    }
  };

  const dlcValue = form.watch("dlc");
  const dlcDate = dlcValue ? new Date(dlcValue) : undefined;
  const currentTva = form.watch("tva");

  const selectedLocationId = form.watch("locationId");
  const selectedLocation = locations.find(l => l.id === selectedLocationId);

  const aisles = useMemo(() => {
    if (!selectedLocation?.aisleCount) return [];
    return Array.from({ length: selectedLocation.aisleCount }, (_, i) => String.fromCharCode(65 + i));
  }, [selectedLocation]);

  const racks = useMemo(() => {
      if (!selectedLocation?.rackCount) return [];
      return Array.from({ length: selectedLocation.rackCount }, (_, i) => i + 1);
  }, [selectedLocation]);

  const heights = useMemo(() => {
      if (!selectedLocation?.heightCount) return [];
      return Array.from({ length: selectedLocation.heightCount }, (_, i) => i + 1);
  }, [selectedLocation]);

  return (
    <>
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{productToEdit?.id ? 'Modifier le produit' : 'Ajouter un produit'}</DialogTitle>
        </DialogHeader>
        {barcode && !productToEdit?.id && (
            <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Nouveau produit pré-rempli</AlertTitle>
                <AlertDescription>
                   Code-barres: {barcode}
                </AlertDescription>
            </Alert>
        )}
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4 max-h-[70vh] overflow-y-auto pr-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nom du produit</FormLabel>
                  <FormControl>
                  <Input
                    placeholder="Ex: Tomates"
                    {...field}
                    value={field.value ?? ""}
                  />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="invoiceName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nom de facturation (optionnel)</FormLabel>
                  <FormControl>
                  <Input
                    placeholder="Ex: Tomates en grappe"
                    {...field}
                    value={field.value ?? ""}
                  />
                  </FormControl>
                  <FormDescription>
                    Ce nom sera utilisé sur les devis et factures.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
             <FormField
              control={form.control}
              name="categoryId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catégorie</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? ""}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner une catégorie" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {mainCategories.map((category) => (
                            <SelectItem key={category.id} value={category.id}>
                              {category.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
             <FormField
              control={form.control}
              name="subCategoryId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Sous-catégorie</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    value={field.value ?? ""}
                    disabled={!selectedCategory}
                  >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner une sous-catégorie" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {subCategories.map((category) => (
                            <SelectItem key={category.id} value={category.id}>
                              {category.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="stock"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Stock</FormLabel>
                  <FormControl>
                  <Input
                    type="number"
                    step="any"
                    placeholder="0"
                    {...field}
                    value={field.value ?? ""}
                    disabled={!productToEdit?.id}
                  />
                  </FormControl>
                   {!productToEdit && <FormDescription>Le stock initial sera défini lors de la première réception.</FormDescription>}
                  <FormMessage />
                </FormItem>
              )}
            />
             <div className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="purchasePrice" render={({ field }) => (
                    <FormItem>
                        <FormLabel>Prix d'achat HT (€)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="any"
                            placeholder="Ex: 1.50"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )} />
                <FormField
                  control={form.control}
                  name="sellingPrice"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Prix de vente TTC (€)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          step="any"
                          placeholder="Ex: 2.00"
                          {...field}
                          value={field.value ?? ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
            </div>
             <FormField control={form.control} name="tva" render={({ field }) => (
                 <FormItem>
                     <FormLabel>TVA</FormLabel>
                      <div className="flex items-center gap-2">
                        {/* TVA 10 % retirée : elle ne reste affichée que pour un produit qui l'a déjà. */}
                        {vatRates.filter(rate => rate !== '10' || currentTva === '10').map(rate => (
                          <Button key={rate} type="button" variant={currentTva === rate ? 'default' : 'outline'} onClick={() => field.onChange(currentTva === rate ? undefined : rate)}>{rate.replace('.', ',')} %</Button>
                        ))}
                        <Button type="button" variant="outline" size="icon" onClick={handleMarginCalculation}><Calculator className="h-4 w-4" /></Button>
                         {displayedMargin !== null && <span className="text-sm text-muted-foreground">Marge: <span className="font-bold">{displayedMargin.toFixed(2)}%</span></span>}
                      </div>
                     <FormMessage />
                 </FormItem>
             )} />
            <FormField
              control={form.control}
              name="locationId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Localisation</FormLabel>
                  <Select onValueChange={(val) => {
                      field.onChange(val)
                      form.setValue('aisle', '')
                      form.setValue('rack', undefined)
                      form.setValue('height', undefined)
                    }} value={field.value ?? ""}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner une localisation" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {locations.map((loc) => (
                            <SelectItem key={loc.id} value={loc.id}>
                              {loc.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {selectedLocationId && (
                <div className="grid grid-cols-3 gap-2">
                    <FormField control={form.control} name="aisle" render={({ field }) => (
                        <FormItem><FormLabel>Allée</FormLabel><Select onValueChange={field.onChange} value={field.value ?? ""}><FormControl><SelectTrigger><SelectValue placeholder="-" /></SelectTrigger></FormControl><SelectContent>{aisles.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>
                    )} />
                    <FormField control={form.control} name="rack" render={({ field }) => (
                        <FormItem><FormLabel>Rack</FormLabel><Select onValueChange={(v) => field.onChange(parseInt(v))} value={field.value?.toString() ?? ""}><FormControl><SelectTrigger><SelectValue placeholder="-" /></SelectTrigger></FormControl><SelectContent>{racks.map(r => <SelectItem key={r} value={r.toString()}>{r}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>
                    )} />
                    <FormField control={form.control} name="height" render={({ field }) => (
                        <FormItem><FormLabel>Hauteur</FormLabel><Select onValueChange={(v) => field.onChange(parseInt(v))} value={field.value?.toString() ?? ""}><FormControl><SelectTrigger><SelectValue placeholder="-" /></SelectTrigger></FormControl><SelectContent>{heights.map(h => <SelectItem key={h} value={h.toString()}>{h < 10 ? '0' + h : h}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>
                    )} />
                </div>
            )}
             <FormField
              control={form.control}
              name="supplierId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fournisseur Principal</FormLabel>
                  <div className="flex items-center gap-2">
                    <Select onValueChange={field.onChange} value={field.value ?? ""}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner un fournisseur" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {suppliers.map((sup) => (
                            <SelectItem key={sup.id} value={sup.id}>{sup.name}</SelectItem>
                          ))}
                        </SelectContent>
                    </Select>
                    {userRole === 'Patron' && productToEdit?.id && (
                        <Button type="button" variant="outline" size="icon" onClick={() => setIsMultiSupplierOpen(true)}>
                            <Users className="h-4 w-4" />
                        </Button>
                    )}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
             <FormField
              control={form.control}
              name="rayonId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Rayon</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? ""}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner un rayon" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {rayons.map((rayon) => (
                            <SelectItem key={rayon.id} value={rayon.id}>
                              {rayon.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
             <FormField
              control={form.control}
              name="dlc"
              render={({ field }) => (
                <FormItem className="flex flex-col">
                  <FormLabel>Date Limite de Consommation (DLC)</FormLabel>
                    <DlcPicker
                      value={dlcDate}
                      onChange={(date) => form.setValue("dlc", date ? date.toISOString() : "")}
                      disabled={false}
                    />
                  <FormMessage />
                </FormItem>
              )}
            />
            
            <div className="space-y-2 border p-4 rounded-md">
                <FormLabel>Codes-barres Produit</FormLabel>
                 <FormField name="barcode1" control={form.control} render={({ field }) => (
                    <FormItem>
                        <FormControl>
                            <div className="flex gap-2">
                                <Input placeholder="Code-barres 1 (obligatoire)" {...field} value={field.value || ''} onKeyDown={handleKeyDown} />
                                <Button type="button" variant="outline" size="icon" onClick={() => openScanner('barcode1')}><ScanLine className="h-4 w-4" /></Button>
                            </div>
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}/>
                <FormField name="barcode2" control={form.control} render={({ field }) => (
                    <FormItem>
                        <FormControl>
                            <div className="flex gap-2">
                                <Input placeholder="Code-barres 2 (facultatif)" {...field} value={field.value || ''} onKeyDown={handleKeyDown} />
                                <Button type="button" variant="outline" size="icon" onClick={() => openScanner('barcode2')}><ScanLine className="h-4 w-4" /></Button>
                            </div>
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}/>
            </div>

            <div className="space-y-2 border p-4 rounded-md">
                <FormLabel>Codes-barres Carton (facultatif)</FormLabel>
                <FormField name="cartonBarcode1" control={form.control} render={({ field }) => (
                    <FormItem>
                        <FormControl>
                            <div className="flex gap-2">
                                <Input placeholder="Code-barres carton 1" {...field} value={field.value || ''} onKeyDown={handleKeyDown} />
                                <Button type="button" variant="outline" size="icon" onClick={() => openScanner('cartonBarcode1')}><ScanLine className="h-4 w-4" /></Button>
                            </div>
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}/>
                <FormField name="cartonBarcode2" control={form.control} render={({ field }) => (
                    <FormItem>
                        <FormControl>
                            <div className="flex gap-2">
                                <Input placeholder="Code-barres carton 2" {...field} value={field.value || ''} onKeyDown={handleKeyDown} />
                                <Button type="button" variant="outline" size="icon" onClick={() => openScanner('cartonBarcode2')}><ScanLine className="h-4 w-4" /></Button>
                            </div>
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}/>
            </div>

             <FormField control={form.control} name="weight" render={({ field }) => (
                <FormItem>
                    <FormLabel>Poids (en g)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="any"
                        placeholder="Ex: 500"
                        {...field}
                        value={field.value ?? ""}
                      />
                    </FormControl>
                    <FormMessage />
                </FormItem>
            )} />
             <FormField control={form.control} name="itemsPerPallet" render={({ field }) => (
                <FormItem>
                    <FormLabel>Nombre pour une palette</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        placeholder="Ex: 100"
                        {...field}
                        value={field.value ?? ""}
                      />
                    </FormControl>
                    <FormDescription>Nombre de cartons pour remplir une palette.</FormDescription>
                    <FormMessage />
                </FormItem>
            )} />
            <FormField control={form.control} name="fragile" render={({ field }) => (
                <FormItem className="flex flex-row items-center space-x-2 space-y-0">
                    <FormControl>
                      <Checkbox
                        checked={!!field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <FormLabel>Produit fragile</FormLabel>
                </FormItem>
             )} />
            <FormItem>
                <FormLabel>Photo du produit</FormLabel>
                <div className="flex flex-col gap-2 items-center">
                    <div className="relative flex aspect-square w-full max-w-xs items-center justify-center overflow-hidden rounded-md bg-muted">
                       {imagePreview ? (
                          <img src={imagePreview} alt="Aperçu" className="h-full w-full object-cover"/>
                       ) : cameraOn ? (
                          <video ref={videoRef} autoPlay muted playsInline className="h-full w-full bg-black object-cover"></video>
                       ) : (
                          <p className="px-6 text-center text-sm text-muted-foreground">Aucune photo</p>
                       )}
                       {cameraOn && hasCameraPermission === false && !imagePreview && (
                         <div className="absolute flex flex-col items-center px-4 text-center text-white">
                           <VideoOff className="mb-2 h-10 w-10"/>
                           <p>Caméra indisponible : importez plutôt une image.</p>
                         </div>
                       )}
                    </div>
                    <canvas ref={canvasRef} className="hidden"></canvas>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleImportImage(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <div className="grid w-full max-w-xs grid-cols-2 gap-2">
                        {cameraOn && !imagePreview ? (
                          <Button type="button" onClick={handleCapture} className="w-full" disabled={hasCameraPermission === false}>
                              <Camera className="mr-2 h-4 w-4" />
                              Déclencher
                          </Button>
                        ) : (
                          <Button type="button" onClick={() => { setImagePreview(null); setCameraOn(true); }} variant="outline" className="w-full">
                              <Camera className="mr-2 h-4 w-4" />
                              {imagePreview ? "Reprendre" : "Caméra"}
                          </Button>
                        )}
                        <Button type="button" onClick={() => fileInputRef.current?.click()} variant="outline" className="w-full">
                            <RefreshCw className="mr-2 h-4 w-4" />
                            Importer
                        </Button>
                    </div>
                </div>
            </FormItem>
            <FormField
              control={form.control}
              name="isPack"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4">
                  <FormControl>
                    <Checkbox
                      checked={!!field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                  <div className="space-y-1 leading-none">
                    <FormLabel>
                      Produit en pack
                    </FormLabel>
                    <FormDescription>
                      Cochez cette case si le produit est vendu en pack (ex: pack de 6 bières).
                    </FormDescription>
                  </div>
                </FormItem>
              )}
            />
            {isPack && (
                <FormField
                    control={form.control}
                    name="packQuantity"
                    render={({ field }) => (
                    <FormItem>
                        <FormLabel>Quantité dans le pack</FormLabel>
                        <FormControl>
                        <Input
                          type="number"
                          placeholder="Ex: 6"
                          {...field}
                          value={field.value ?? ""}
                        />
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                    )}
                />
            )}
            <FormField
              control={form.control}
              name="isPricePerKg"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4">
                  <FormControl>
                    <Checkbox
                      checked={!!field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                  <div className="space-y-1 leading-none">
                    <FormLabel>
                      Prix au KG
                    </FormLabel>
                    <FormDescription>
                      Si coché, le prix de vente est considéré au kilogramme.
                    </FormDescription>
                  </div>
                </FormItem>
              )}
            />
            <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-between pt-4">
              {productToEdit?.id && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive"><Trash2 /> Supprimer</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Cette action est irréversible et supprimera définitivement le produit.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Annuler</AlertDialogCancel>
                      <AlertDialogAction onClick={() => {
                        if(productToEdit.id) {
                            onDelete(productToEdit.id);
                        }
                        setIsOpen(false);
                      }}>Supprimer</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)}>Annuler</Button>
                <Button type="submit">Sauvegarder</Button>
              </div>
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
     <AlertDialog open={isConfirmCloseOpen} onOpenChange={setIsConfirmCloseOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Êtes-vous sûr?</AlertDialogTitle>
                <AlertDialogDescription>
                    Vous avez des modifications non sauvegardées. Si vous fermez, elles seront perdues.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Rester</AlertDialogCancel>
                <AlertDialogAction onClick={() => {
                    setIsConfirmCloseOpen(false);
                    setIsOpen(false);
                }}>Fermer quand même</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
     {productToEdit && (
        <MultiSupplierDialog
          isOpen={isMultiSupplierOpen}
          onOpenChange={setIsMultiSupplierOpen}
          product={{
            ...productToEdit,
            supplierId: form.watch('supplierId'),
            purchasePrice: form.watch('purchasePrice'),
            secondarySuppliers: currentSecondarySuppliers
           }}
          allSuppliers={suppliers}
          onSave={handleSuppliersSave}
        />
      )}
    </>
  );
}
