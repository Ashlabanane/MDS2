

"use client";

import { useState, useMemo } from 'react';
import type { HistoryEntry, Reception, Product } from '@/lib/types';
import Image from "next/image";
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ArrowLeft, Package, Warehouse, CalendarClock, History, Download, Eye } from 'lucide-react';
import { format } from 'date-fns';
import { ScrollArea } from '../ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import jsPDF from 'jspdf';

type HistoryViewerProps = {
  history: HistoryEntry[];
  receptions: Reception[];
  products: Product[];
  onBack: () => void;
};

export default function HistoryViewer({ history, receptions, products, onBack }: HistoryViewerProps) {
  const [selectedReception, setSelectedReception] = useState<Reception | null>(null);

  const generateReceptionPdf = async (reception: Reception) => {
    const doc = new jsPDF();
    const margin = 10;
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = margin;

    doc.setFontSize(20);
    doc.text(`Bon de Réception #${reception.id.slice(0, 5)}`, margin, y);
    y += 10;

    doc.setFontSize(12);
    doc.text(`Date: ${new Date(reception.date).toLocaleDateString()}`, margin, y);
    doc.text(`Créé par: ${reception.creator}`, pageWidth - margin, y, { align: 'right' });
    y += 15;

    doc.setDrawColor(200);
    doc.line(margin, y - 5, pageWidth - margin, y - 5);
    
    const itemHeight = 12;

    for (const item of reception.items) {
      if (y > 270) {
        doc.addPage();
        y = margin;
      }
      
      const product = products.find(p => p.id === item.productId);
      const line = `${product?.name.toUpperCase() || item.productName.toUpperCase()} - Qté: ${item.quantity}`;
      const splitLines = doc.splitTextToSize(line, pageWidth - margin * 2);
      doc.text(splitLines, margin, y + (itemHeight / 2) - (splitLines.length > 1 ? 2 : 0));
      y += itemHeight;
    }
    
    doc.save(`reception_${reception.id.slice(0, 5)}.pdf`);
  };


  const receptionHistory = useMemo(() => {
    return receptions.filter(r => r.status === 'Validé');
  }, [receptions]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-4">
          <Button variant="outline" size="icon" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <CardTitle>Historique</CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="modifications">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="modifications"><History className="mr-2"/>Modifications</TabsTrigger>
            <TabsTrigger value="receptions"><Package className="mr-2"/>Réceptions</TabsTrigger>
          </TabsList>
          <TabsContent value="modifications" className="mt-4">
             <ScrollArea className="h-96 w-full rounded-md border p-4">
                <div className="space-y-4">
                    {history.length > 0 ? (
                        history.map(entry => (
                            <div key={entry.id} className="p-3 border rounded-md bg-card flex items-start gap-4">
                               <div className="flex-shrink-0 pt-1">
                                    {entry.action === 'location_update' ? <Warehouse className="h-5 w-5 text-muted-foreground"/> : 
                                     entry.action === 'dlc_update' ? <CalendarClock className="h-5 w-5 text-muted-foreground"/> :
                                     <Package className="h-5 w-5 text-muted-foreground"/>}
                               </div>
                               <div className="flex-grow">
                                    <p className="font-semibold text-sm">{entry.details}</p>
                                    <p className="text-xs text-muted-foreground">
                                        Par {entry.user} le {format(new Date(entry.date), 'dd/MM/yyyy HH:mm')}
                                    </p>
                               </div>
                            </div>
                        ))
                    ) : (
                        <p className="text-center text-muted-foreground py-10">Aucune modification enregistrée.</p>
                    )}
                </div>
             </ScrollArea>
          </TabsContent>
          <TabsContent value="receptions" className="mt-4">
             <ScrollArea className="h-96 w-full rounded-md border p-4">
                <div className="space-y-4">
                  {receptionHistory.length > 0 ? (
                    receptionHistory.map(reception => (
                       <div key={reception.id} className="p-3 border rounded-md bg-card flex items-center justify-between">
                         <div>
                            <p className="font-semibold">Réception #{reception.id.slice(0,5)}</p>
                            <p className="text-sm text-muted-foreground">
                                Par {reception.creator} le {format(new Date(reception.date), 'dd/MM/yyyy')} - {reception.items.length} article(s)
                            </p>
                         </div>
                         <div className="flex gap-2">
                            <Button variant="outline" size="icon" onClick={() => setSelectedReception(reception)}><Eye className="h-4 w-4"/></Button>
                            <Button variant="outline" size="icon" onClick={() => generateReceptionPdf(reception)}><Download className="h-4 w-4"/></Button>
                         </div>
                       </div>
                    ))
                  ) : (
                     <p className="text-center text-muted-foreground py-10">Aucune réception validée.</p>
                  )}
                </div>
             </ScrollArea>
          </TabsContent>
        </Tabs>
      </CardContent>

       <Dialog open={!!selectedReception} onOpenChange={() => setSelectedReception(null)}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Détails de la Réception #{selectedReception?.id.slice(0,5)}</DialogTitle>
                <CardDescription>
                    Par {selectedReception?.creator} le {selectedReception ? format(new Date(selectedReception.date), 'dd/MM/yyyy') : ''}
                </CardDescription>
            </DialogHeader>
            <ScrollArea className="h-72 mt-4">
                <div className="p-1 space-y-2">
                {selectedReception?.items.map(item => {
                    const product = products.find(p => p.id === item.productId);
                    return (
                        <div key={item.productId} className="flex items-center gap-4 p-2 border rounded-md">
                            {product && <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover"/>}
                            <div className="flex-grow">
                                <p className="font-semibold">{item.productName.toUpperCase()}</p>
                                <p className="text-sm">Quantité reçue: {item.quantity}</p>
                            </div>
                        </div>
                    )
                })}
                </div>
            </ScrollArea>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
