"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import type { Product } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Camera, RefreshCw, Trash2, X, FileDown, VideoOff } from "lucide-react";
import Image from "next/image";
import jsPDF from "jspdf";
import JsBarcode from "jsbarcode";
import { useToast } from "@/hooks/use-toast";
import { useDebounce } from "@/hooks/use-debounce";

type Vignette = {
  id: string;
  productName: string;
  description: string;
  price: string;
  barcode: string;
  photo: string | null;
  productId?: string;
};

type PriceTagGeneratorProps = {
  products: Product[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export default function PriceTagGenerator({ products, isOpen, onOpenChange }: PriceTagGeneratorProps) {
  const [vignettes, setVignettes] = useState<Vignette[]>([]);
  const [currentVignette, setCurrentVignette] = useState<Partial<Vignette>>({});
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { toast } = useToast();
  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);

  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const debouncedSearch = useDebounce(search, 300);

  const searchResults = useMemo(() => {
    if (debouncedSearch.length < 3) return [];
    return products.filter(p => p.name.toLowerCase().includes(debouncedSearch.toLowerCase()));
  }, [debouncedSearch, products]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    if (isOpen && !currentVignette.photo) {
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
  }, [isOpen, currentVignette.photo]);


  const handleProductSelect = (productId: string) => {
    const product = products.find(p => p.id === productId);
    if (product) {
      setCurrentVignette({
        ...currentVignette,
        productId: product.id,
        productName: product.name.toUpperCase(),
        price: product.sellingPrice?.toFixed(2) || "",
        barcode: product.barcode1 || "",
        photo: product.image,
      });
      setSearch(product.name.toUpperCase());
    } else {
        const { productId: _, ...rest } = currentVignette;
        setCurrentVignette(rest);
        setSearch('');
    }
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
            setCurrentVignette({...currentVignette, photo: dataUrl });
        }
    }
  };

  const addVignette = () => {
    if (!currentVignette.productName || !currentVignette.price) {
      toast({
        variant: "destructive",
        title: "Champs requis manquants",
        description: "Le nom du produit et le prix sont obligatoires.",
      });
      return;
    }
    setVignettes([...vignettes, { id: Date.now().toString(), ...currentVignette } as Vignette]);
    setCurrentVignette({});
    setSearch("");
  };
  
  const removeVignette = (id: string) => {
    setVignettes(vignettes.filter(v => v.id !== id));
  };
  
  const generatePdf = async () => {
    if(vignettes.length === 0) {
      toast({
        variant: "destructive",
        title: "Aucune vignette",
        description: "Veuillez ajouter au moins une vignette avant de générer le PDF.",
      });
      return;
    }

    const doc = new jsPDF();
    const pageHeight = doc.internal.pageSize.getHeight();
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 10;
    const vignetteHeight = pageHeight / 3;

    for (let i = 0; i < vignettes.length; i++) {
      const vignette = vignettes[i];
      const vignetteIndexOnPage = i % 3;

      if (i > 0 && vignetteIndexOnPage === 0) {
        doc.addPage();
      }
      
      const y = (vignetteIndexOnPage * vignetteHeight);

      const hasVisuals = vignette.photo || vignette.barcode;

      if (hasVisuals) {
        const visualX = margin + 5;
        const textX = margin + 75;

        if (vignette.photo) {
           try {
            const imgData = await new Promise<string>((resolve, reject) => {
                const img = new window.Image();
                img.crossOrigin = 'Anonymous';
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.naturalWidth;
                    canvas.height = img.naturalHeight;
                    const ctx = canvas.getContext('2d');
                    if(ctx){
                      ctx.drawImage(img, 0, 0);
                      resolve(canvas.toDataURL('image/jpeg'));
                    } else {
                      reject(new Error('Could not get canvas context'));
                    }
                };
                img.onerror = reject;
                img.src = vignette.photo;
              });
            
            const imgHeight = 40;
            const imgWidth = 60; 
            doc.addImage(imgData, 'JPEG', visualX, y + (vignetteHeight / 2) - 25, imgWidth, imgHeight);
           } catch(e) {
            console.error("Error loading image for PDF:", e);
           }
        }
        
        if (vignette.barcode) {
          const canvas = document.createElement('canvas');
          try {
            JsBarcode(canvas, vignette.barcode, {
              format: "CODE128",
              height: 40,
              width: 1,
              displayValue: true,
              fontSize: 10,
              margin: 0
            });
            const barcodeDataUrl = canvas.toDataURL("image/png");
            doc.addImage(barcodeDataUrl, 'PNG', visualX, y + vignetteHeight - 30, 60, 20);
          } catch (e) {
             console.error('Barcode generation error:', e);
          }
        }

        doc.setFontSize(22);
        doc.setFont('helvetica', 'normal');
        doc.text(vignette.productName, textX, y + (vignetteHeight * 0.3), {align: 'left', maxWidth: pageWidth - textX - margin });
        
        if (vignette.description) {
            doc.setFontSize(14);
            doc.text(vignette.description, textX, y + (vignetteHeight * 0.45), {align: 'left', maxWidth: pageWidth - textX - margin});
        }
        
        doc.setFontSize(48);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(255, 0, 0);
        const rightColCenter = textX + (pageWidth - textX - margin) / 2;
        doc.text(`${vignette.price} €`, rightColCenter, y + (vignetteHeight * 0.7), {align: 'center'});
        doc.setTextColor(0, 0, 0);

      } else {
        // Centered layout
        doc.setFontSize(28);
        doc.setFont('helvetica', 'normal');
        doc.text(vignette.productName, pageWidth / 2, y + (vignetteHeight * 0.3), { align: 'center' });

        if (vignette.description) {
          doc.setFontSize(16);
          doc.text(vignette.description, pageWidth / 2, y + (vignetteHeight * 0.45), { align: 'center' });
        }

        doc.setFontSize(48);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(255, 0, 0);
        doc.text(`${vignette.price} €`, pageWidth / 2, y + (vignetteHeight * 0.7), { align: 'center' });
        doc.setTextColor(0, 0, 0);
      }
    }
    
    doc.save('vignettes_prix.pdf');
    toast({ title: 'PDF généré avec succès !' });
  };


  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Générateur de Vignettes de Prix</DialogTitle>
          <DialogDescription>
            Créez des vignettes de prix personnalisées pour vos produits.
          </DialogDescription>
        </DialogHeader>
        <div className="grid md:grid-cols-2 gap-6 flex-grow min-h-0">
          {/* Form Side */}
          <div className="flex flex-col gap-4 overflow-y-auto pr-4">
             <h3 className="font-semibold text-lg">Nouvelle Vignette</h3>
            
            <div className="relative">
              <Input
                  placeholder="Rechercher un produit existant (3+ caractères)"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
              />
              {searchOpen && debouncedSearch.length >= 3 && (
                <div className="absolute top-full left-0 right-0 z-10 mt-1 border bg-background rounded-md shadow-lg">
                  <ScrollArea className="h-72">
                      {searchResults.length > 0 ? (
                          <div className="p-2">
                              {searchResults.map(p => (
                                  <button
                                      key={p.id}
                                      onMouseDown={() => {
                                          handleProductSelect(p.id);
                                          setSearchOpen(false);
                                      }}
                                      className="w-full text-left p-2 rounded-md hover:bg-accent"
                                  >
                                      {p.name.toUpperCase()}
                                  </button>
                              ))}
                          </div>
                      ) : (
                          <p className="p-4 text-sm text-muted-foreground">Aucun produit trouvé.</p>
                      )}
                  </ScrollArea>
                </div>
              )}
            </div>

             <Input placeholder="Nom du produit" value={currentVignette.productName || ""} onChange={e => setCurrentVignette({...currentVignette, productName: e.target.value.toUpperCase()})} />
             <Input placeholder="Description (ex: Origine France)" value={currentVignette.description || ""} onChange={e => setCurrentVignette({...currentVignette, description: e.target.value})} />
             <Input placeholder="Prix" value={currentVignette.price || ""} onChange={e => setCurrentVignette({...currentVignette, price: e.target.value})} />
             <Input placeholder="Code-barres" value={currentVignette.barcode || ""} onChange={e => setCurrentVignette({...currentVignette, barcode: e.target.value})} />
            
            <div className="flex flex-col gap-2">
                <Label>Photo</Label>
                <div className="w-full aspect-square bg-muted rounded-md overflow-hidden flex items-center justify-center relative">
                    {currentVignette.photo ? <Image src={currentVignette.photo} alt="Aperçu" layout="fill" objectFit="cover" /> : <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover"></video>}
                    {hasCameraPermission === false && !currentVignette.photo && (
                        <div className="absolute flex flex-col items-center text-white">
                        <VideoOff className="h-10 w-10 mb-2"/>
                        <p>Caméra non disponible</p>
                        </div>
                    )}
                </div>
                <canvas ref={canvasRef} className="hidden"></canvas>
                <div className="flex gap-2">
                    <Button onClick={handleCapture} variant="outline" className="w-full" disabled={hasCameraPermission === false || !!currentVignette.photo}><Camera className="mr-2"/> Capturer</Button>
                    <Button onClick={() => setCurrentVignette({...currentVignette, photo: null})} variant="outline" className="w-full" disabled={!currentVignette.photo}><RefreshCw className="mr-2"/> Refaire</Button>
                </div>
            </div>
             <Button onClick={addVignette}>Ajouter la vignette</Button>
          </div>
          {/* List Side */}
          <div className="flex flex-col gap-4">
             <div className="flex justify-between items-center">
                 <h3 className="font-semibold text-lg">Vignettes à Imprimer ({vignettes.length})</h3>
                 <Button variant="outline" size="sm" onClick={generatePdf} disabled={vignettes.length === 0}><FileDown className="mr-2"/>Générer PDF</Button>
             </div>
             <ScrollArea className="border rounded-md h-full">
                <div className="p-4 space-y-2">
                    {vignettes.length === 0 ? <p className="text-center text-muted-foreground py-10">Aucune vignette ajoutée.</p> :
                     vignettes.map(v => (
                        <div key={v.id} className="flex items-center gap-4 p-2 border rounded-md">
                           {v.photo && <Image src={v.photo} alt={v.productName} width={40} height={40} className="rounded-md object-cover" />}
                           <div className="flex-grow">
                                <p className="font-semibold">{v.productName}</p>
                                <p className="text-sm font-bold text-red-600">{v.price} €</p>
                           </div>
                           <Button variant="ghost" size="icon" onClick={() => removeVignette(v.id)}><Trash2 className="h-4 w-4 text-destructive"/></Button>
                        </div>
                     ))
                    }
                </div>
             </ScrollArea>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
