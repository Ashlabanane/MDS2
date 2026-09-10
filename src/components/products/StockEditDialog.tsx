 "use client";

import { useState, useEffect } from "react";
import type { Product } from "@/lib/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { parseISO } from "date-fns";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type StockEditDialogProps = {
    product: Product | null;
    products?: Product[];
    onUpdateStock: (productId: string, newStock: number, dlc?: string) => void;
    onClose: () => void;
};

export function DlcPicker({ value, onChange, disabled }: { value?: Date, onChange: (date?: Date) => void, disabled: boolean }) {
    const [day, setDay] = useState<number | undefined>(value?.getDate());
    const [month, setMonth] = useState<number | undefined>(value ? value.getMonth() + 1 : undefined);
    const [year, setYear] = useState<number | undefined>(value?.getFullYear());

    useEffect(() => {
        if (value) {
            setDay(value.getDate());
            setMonth(value.getMonth() + 1);
            setYear(value.getFullYear());
        } else {
            setDay(undefined);
            setMonth(undefined);
            setYear(undefined);
        }
    }, [value]);

    const handleDateChange = (newDay?: number, newMonth?: number, newYear?: number) => {
        const d = newDay ?? day;
        const m = newMonth ?? month;
        const y = newYear ?? year;
        
        if (d && m && y) {
            const newDate = new Date(y, m - 1, d);
            onChange(newDate);
        } else {
            onChange(undefined);
        }
    };

    const years = Array.from({ length: 16 }, (_, i) => new Date().getFullYear() - 5 + i);
    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    const daysInMonth = (year && month) ? new Date(year, month, 0).getDate() : 31;
    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

    return (
        <div className="flex gap-2">
            <Select value={day?.toString()} onValueChange={(val) => { const d = parseInt(val); setDay(d); handleDateChange(d, month, year); }} disabled={disabled}>
                <SelectTrigger><SelectValue placeholder="Jour" /></SelectTrigger>
                <SelectContent>
                    {days.map(d => <SelectItem key={d} value={d.toString()}>{d}</SelectItem>)}
                </SelectContent>
            </Select>
            <Select value={month?.toString()} onValueChange={(val) => { const m = parseInt(val); setMonth(m); handleDateChange(day, m, year); }} disabled={disabled}>
                <SelectTrigger><SelectValue placeholder="Mois" /></SelectTrigger>
                <SelectContent>
                    {months.map(m => <SelectItem key={m} value={m.toString()}>{m}</SelectItem>)}
                </SelectContent>
            </Select>
            <Select value={year?.toString()} onValueChange={(val) => { const y = parseInt(val); setYear(y); handleDateChange(day, month, y); }} disabled={disabled}>
                <SelectTrigger><SelectValue placeholder="Année" /></SelectTrigger>
                <SelectContent>
                    {years.map(y => <SelectItem key={y} value={y.toString()}>{y}</SelectItem>)}
                </SelectContent>
            </Select>
        </div>
    );
}


export default function StockEditDialog({ product, products, onUpdateStock, onClose }: StockEditDialogProps) {
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(product);
    const [stock, setStock] = useState<number | string>("");
    const [dlc, setDlc] = useState<Date | undefined>(undefined);
    const [search, setSearch] = useState("");

    useEffect(() => {
        setSelectedProduct(product);
        if (product && product.id) { // Check if it's a real product
            setStock(product.stock ?? "");
            setDlc(product.dlc ? parseISO(product.dlc) : undefined);
            setSearch(product.name.toUpperCase());
        } else {
            setStock("");
            setDlc(undefined);
            setSearch("");
        }
    }, [product]);


    const handleSave = () => {
        if (!selectedProduct) {
            return;
        }
        if (stock === "" || isNaN(Number(stock))) {
            return;
        }
        
        onUpdateStock(selectedProduct.id, Number(stock), dlc?.toISOString());
    };

    const filteredProducts = products?.filter(p => p.name.toLowerCase().includes(search.toLowerCase()));

    return (
        <Dialog open={true} onOpenChange={onClose}>
            <DialogContent onPointerDownOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                    <DialogTitle>Modifier le stock / DLC</DialogTitle>
                    <DialogDescription>
                        Sélectionnez un produit et entrez les nouvelles informations.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                    {!product?.id && products && (
                        <Command className="rounded-lg border shadow-md">
                            <CommandInput placeholder="Rechercher un produit..." value={search} onValueChange={setSearch} />
                            <CommandList>
                                <CommandEmpty>Aucun produit trouvé.</CommandEmpty>
                                <CommandGroup>
                                    {filteredProducts?.slice(0, 5).map(p => (
                                        <CommandItem key={p.id} onSelect={() => {setSelectedProduct(p); setStock(p.stock); setDlc(p.dlc ? parseISO(p.dlc) : undefined); setSearch(p.name.toUpperCase())}}>
                                            {p.name.toUpperCase()}
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            </CommandList>
                        </Command>
                    )}

                    {selectedProduct?.name && (
                         <div>
                            <Label>Produit</Label>
                            <Input value={selectedProduct.name.toUpperCase()} disabled />
                        </div>
                    )}
                   
                    <div>
                        <Label htmlFor="stock">Nouveau stock</Label>
                        <Input
                            id="stock"
                            type="number"
                            step="any"
                            value={stock}
                            onChange={(e) => setStock(e.target.value)}
                            placeholder="Entrer le stock"
                            disabled={!selectedProduct}
                        />
                    </div>
                     <div>
                        <Label>DLC (Optionnel)</Label>
                        <DlcPicker value={dlc} onChange={setDlc} disabled={!selectedProduct} />
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Annuler</Button>
                    <Button onClick={handleSave} disabled={!selectedProduct || stock === ""}>Sauvegarder</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
