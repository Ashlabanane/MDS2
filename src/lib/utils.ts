import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import type { OrderItem, Product, Location, Pallet } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function normalizeString(str: string): string {
  if (!str) return "";
  return str
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function normalizeCode(value?: string): string {
    if (!value) return "";
    return value.replace(/\s+/g, "").toLowerCase();
}

// Coefficient pre-calculé pour optimiser le calcul HT.
const HT_COEFFICIENT_5_5 = 1 / 1.055;
const HT_COEFFICIENT_20 = 1 / 1.2;

export function getPriceHT(priceTTC?: number, tva?: '5.5' | '20' | string): number {
    if (priceTTC === undefined || priceTTC === null) return 0;
    
    if (tva === '5.5') {
       return priceTTC * HT_COEFFICIENT_5_5;
    }
    if (tva === '20') {
        return priceTTC * HT_COEFFICIENT_20;
    }

    const tvaRate = parseFloat(tva || '0');
    if (isNaN(tvaRate) || tvaRate < 0) return priceTTC;
    
    return priceTTC / (1 + tvaRate / 100);
}

export function calculateMargin(sellingPriceTTC?: number, purchasePriceHT?: number, tva?: '5.5' | '20' | string): number {
    if (sellingPriceTTC === undefined || purchasePriceHT === undefined || sellingPriceTTC === 0) {
        return NaN;
    }
    
    const sellingPriceHT = getPriceHT(sellingPriceTTC, tva);
    if (sellingPriceHT === 0) {
        return NaN;
    }

    return ((sellingPriceHT - purchasePriceHT) / sellingPriceHT) * 100;
}

const MAX_PALLET_WEIGHT = 700000; // 700kg in grams

type PalletDistributionResult = {
    pallets: Pallet[];
    offPalletItems: OrderItem[];
};

export function calculatePalletDistribution(orderItems: OrderItem[], products: Product[], locations: Location[]): PalletDistributionResult {
    if (!orderItems.length || !products.length) {
        return { pallets: [], offPalletItems: [] };
    }

    const palletizableItems: (OrderItem & { product: Product; unitVolume: number; unitWeight: number; locationGroups: string[], quantityToPlace: number })[] = [];
    const offPalletItems: OrderItem[] = [];

    orderItems.forEach(item => {
        const product = products.find(p => p.id === item.productId);
        if (!product) return;

        if (product.itemsPerPallet && product.itemsPerPallet > 0 && product.weight && product.weight > 0) {
            const location = locations.find(l => l.id === product.locationId);
            const itemWeight = product.weight || 0;
            const totalWeight = product.isPack && !item.orderAsUnits
                ? (itemWeight * (product.packQuantity || 1)) * item.originalQuantity
                : itemWeight * item.originalQuantity;

            palletizableItems.push({
                ...item,
                product,
                unitVolume: 1 / product.itemsPerPallet,
                unitWeight: totalWeight / item.originalQuantity,
                locationGroups: location?.groups || [],
                quantityToPlace: item.originalQuantity,
            });
        } else {
            offPalletItems.push(item);
        }
    });

    palletizableItems.sort((a, b) => {
        const weightDiff = (b.unitWeight || 0) - (a.unitWeight || 0);
        if (weightDiff !== 0) return weightDiff;
        if (a.product.fragile && !b.product.fragile) return 1;
        if (!a.product.fragile && b.product.fragile) return -1;
        return 0;
    });

    const pallets: Pallet[] = [];

    palletizableItems.forEach(item => {
        let quantityToDistribute = item.quantityToPlace;

        for (const pallet of pallets) {
            if (quantityToDistribute === 0) break;

            const isCompatible = pallet.locationGroups.length === 0 || item.locationGroups.length === 0 || pallet.locationGroups.some(g => item.locationGroups.includes(g));
            const remainingVolume = 1.0 - pallet.totalVolume;
            const remainingWeight = MAX_PALLET_WEIGHT - pallet.totalWeight;

            if (isCompatible && remainingVolume > 0 && remainingWeight > 0) {
                let qtyThatCanFitByVolume = Math.floor(remainingVolume / item.unitVolume);
                let qtyThatCanFitByWeight = item.unitWeight > 0 ? Math.floor(remainingWeight / item.unitWeight) : Infinity;
                
                const qtyThatCanFit = Math.min(quantityToDistribute, qtyThatCanFitByVolume, qtyThatCanFitByWeight);

                if (qtyThatCanFit > 0) {
                    const existingItemInPallet = pallet.items.find(i => i.productId === item.productId);
                    if (existingItemInPallet) {
                        existingItemInPallet.originalQuantity += qtyThatCanFit;
                    } else {
                        pallet.items.push({ ...item, originalQuantity: qtyThatCanFit });
                    }
                    pallet.totalVolume += qtyThatCanFit * item.unitVolume;
                    pallet.totalWeight += qtyThatCanFit * item.unitWeight;
                    
                    const newGroups = new Set([...pallet.locationGroups, ...item.locationGroups]);
                    pallet.locationGroups = Array.from(newGroups);
                    
                    quantityToDistribute -= qtyThatCanFit;
                }
            }
        }

        while (quantityToDistribute > 0) {
            const newPallet: Pallet = {
                name: `Palette ${pallets.length + 1}`,
                items: [] as OrderItem[],
                totalVolume: 0,
                totalWeight: 0,
                locationGroups: [...item.locationGroups],
            };
            pallets.push(newPallet);

            let qtyForNewPalletByVolume = Math.floor(1.0 / item.unitVolume);
            let qtyForNewPalletByWeight = item.unitWeight > 0 ? Math.floor(MAX_PALLET_WEIGHT / item.unitWeight) : Infinity;
            
            const qtyForNewPallet = Math.min(quantityToDistribute, qtyForNewPalletByVolume, qtyForNewPalletByWeight);
            
            if (qtyForNewPallet > 0) {
                newPallet.items.push({ ...item, originalQuantity: qtyForNewPallet });
                newPallet.totalVolume = qtyForNewPallet * item.unitVolume;
                newPallet.totalWeight = qtyForNewPallet * item.unitWeight;
                quantityToDistribute -= qtyForNewPallet;
            } else if (quantityToDistribute > 0) { 
                newPallet.items.push({ ...item, originalQuantity: quantityToDistribute });
                newPallet.totalVolume = quantityToDistribute * item.unitVolume;
                newPallet.totalWeight = quantityToDistribute * item.unitWeight;
                quantityToDistribute = 0;
            }
        }
    });

    return { pallets, offPalletItems };
}
