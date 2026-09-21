

export type SecondarySupplier = {
  supplierId: string;
  purchasePrice: number;
};

export type StockAlertItem = {
  productId: string;
  productName: string;
}

export type StockAlert = {
  id: string;
  creator: UserRole;
  date: string; // ISO
  name: string;
  items: StockAlertItem[];
  status: 'Ouvert' | 'Fermé';
}

export type Product = {
  id: string;
  name: string;
  invoiceName?: string;
  category: string;
  subCategory?: string;
  stock: number;
  stockMagasin?: number;
  stockReserve?: number;
  image: string;
  isPack: boolean;
  packQuantity?: number;
  isPricePerKg?: boolean;
  barcode1?: string;
  barcode2?: string;
  cartonBarcode1?: string;
  cartonBarcode2?: string;
  locationId?: string;
  aisle?: string;
  rack?: number;
  height?: number;
  supplierId?: string;
  rayonId?: string;
  dlc?: string; // ISO date string
  purchasePrice?: number;
  sellingPrice?: number;
  tva?: '5.5' | '20';
  weight?: number;
  fragile?: boolean;
  margin?: number;
  itemsPerPallet?: number;
  isStandby?: boolean;
  secondarySuppliers?: SecondarySupplier[];

  // Deprecated fields, for migration purposes
  barcode?: string;
  barcodes?: string[];
};

export type OrderItem = {
  productId: string;
  originalQuantity: number;
  productName: string;
  deliveredQuantity?: number;
  orderAsUnits?: boolean;
  sellingPrice?: number; // Override product's selling price for a specific order line
  tva?: '5.5' | '20';
  actualWeight?: number;
  actualWeights?: number[];
  dlc?: string;
};

export type DocumentItem = {
  productId: string;
  productName: string;
  originalQuantity: number;
  sellingPrice: number;
  tva: '5.5' | '20';
  actualWeight?: number; // in kg
  orderAsUnits?: boolean;
};

export type Document = {
  id: string;
  name: string;
  type: 'Devis' | 'Facture' | 'Bon de livraison';
  clientId: string;
  clientName: string; // denormalized
  items: DocumentItem[];
  date: string; // ISO string
  totals: {
    totalHT: number;
    totalTTC: number;
    taxes: { [key: string]: number };
  };
  status?: 'En attente' | 'Finalisé';
  sourceDocId?: string;
  sourceDocType?: 'Devis' | 'Facture' | 'Bon de livraison';
  sourceDocStatus?: 'En attente' | 'Finalisé';
};


export type OrderStatus = 'Panier' | 'En attente' | 'Validé' | 'Refusé' | 'Livré';

export type Order = {
  id: string;
  name?: string;
  requester: string;
  clientId?: string;
  items: OrderItem[];
  status: OrderStatus;
  date: string;
  validationDate?: string;
  isPartial?: boolean;
  isAcknowledged?: boolean;
  note?: string;
  preparedItems?: { [productId: string]: boolean };
  requestedDeliveryDate?: string;
};

export type ReceptionItem = {
  productId: string;
  quantity: number;
  productName: string;
  dlc?: string; // ISO date string
  purchasePrice?: number;
  sellingPrice?: number;
  receivedQuantity?: number;
  locationId?: string;
  aisle?: string;
  rack?: number;
  height?: number;
  stockM?: number;
  stockR?: number;
  takenByStoreQuantity?: number;
};

export type ReceptionStatus = 'Demande' | 'En attente' | 'Préparation' | 'Validé' | 'Alerte' | 'Vérifié';

export type Reception = {
  id: string;
  name?: string;
  creator: UserRole;
  items: ReceptionItem[];
  status: ReceptionStatus;
  date: string;
  note?: string;
  isPartial?: boolean;
};

export type HistoryEntry = {
    id: string;
    date: string; // ISO String
    user: UserRole;
    action: 'reception' | 'stock_update' | 'location_update' | 'dlc_update';
    details: string;
    itemId: string; // Product ID, Order ID, etc.
}

export type UserRole = 'Patron' | 'Magasin' | 'Dépôt' | 'Caucri' | 'Pro';

export type Category = {
  id: string;
  name: string;
  parentId?: string | null;
};

export type Location = {
  id: string;
  name: string;
  groups?: string[];
  aisleCount?: number;
  rackCount?: number;
  heightCount?: number;
};

export type Supplier = {
  id: string;
  name: string;
};

export type Rayon = {
  id: string;
  name:string;
};

export type Client = {
    id: string;
    name: string;
    address: string;
    postalCode: string;
    city: string;
    phone: string;
    customPrices?: { [productId: string]: number };
    proAccessCode?: string;
    availableProductIds?: string[];
};

export type Pallet = {
    name: string;
    items: OrderItem[];
    totalVolume: number;
    totalWeight: number;
    locationGroups: string[];
}

export type ViewMode = 'category' | 'supplier' | 'shortage' | 'dlc' | 'margin' | 'inactive' | 'standby' | 'top' | 'alerts';
