export type Tva = '5.5' | '10' | '20';

export type SecondarySupplier = {
  supplierId: string;
  purchasePrice: number;
};

export type StockAlertItem = {
  productId: string;
  productName: string;
};

export type StockAlert = {
  id: string;
  creator: string;
  date: string; // ISO
  name: string;
  items: StockAlertItem[];
  status: 'Ouvert' | 'Fermé';
};

export type Product = {
  id: string;
  name: string;
  invoiceName?: string;
  categoryId?: string;
  subCategoryId?: string;
  /** Nom de la catégorie principale, calculé côté serveur (lecture seule). */
  category?: string;
  /** Nom de la sous-catégorie, calculé côté serveur (lecture seule). */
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
  tva?: Tva;
  weight?: number;
  fragile?: boolean;
  margin?: number;
  itemsPerPallet?: number;
  isStandby?: boolean;
  secondarySuppliers?: SecondarySupplier[];
  /**
   * Lots supplémentaires (DLC et/ou emplacement différents). Le stock restant
   * (stock − somme des lots) forme le lot principal décrit par dlc / locationId / aisle / rack / height.
   */
  lots?: ProductLot[];
  updatedAt?: string;
};

export type ProductLot = {
  id: string;
  productId: string;
  /** Même unité que le stock du produit (packs pour un produit en pack). */
  quantity: number;
  dlc?: string;
  locationId?: string;
  aisle?: string;
  rack?: number;
  height?: number;
  note?: string;
};

/** Raison d'une sortie de stock rapide (casse et perte exigent photo et explication). */
export type QuickOutReason = 'Magasin' | 'Client' | 'Casse' | 'Perte';
export const PROOF_REASONS: QuickOutReason[] = ['Casse', 'Perte'];

export type ProductInput = Omit<Product, 'id' | 'image' | 'stock' | 'category' | 'subCategory' | 'updatedAt'> & {
  stock?: number;
  image?: string;
};

export type OrderItem = {
  productId: string;
  originalQuantity: number;
  productName: string;
  deliveredQuantity?: number;
  orderAsUnits?: boolean;
  sellingPrice?: number; // Override product's selling price for a specific order line
  tva?: Tva;
  actualWeight?: number;
  actualWeights?: number[];
  dlc?: string;
  locationId?: string;
  aisle?: string;
  rack?: number;
  height?: number;
};

export type DocumentType = 'Devis' | 'Facture' | 'Bon de livraison' | 'Avoir';
export type DocumentStatus = 'Brouillon' | 'Finalisé';

export type DocumentItem = {
  productId: string;
  productName: string;
  originalQuantity: number;
  sellingPrice: number; // prix unitaire TTC (par unité, par kg pour les produits au poids)
  tva: Tva;
  actualWeight?: number; // in kg
  orderAsUnits?: boolean;
  packQuantity?: number; // figé au moment de la finalisation
  isPricePerKg?: boolean; // figé au moment de la finalisation
};

export type DocumentTotals = {
  totalHT: number;
  totalTTC: number;
  taxes: { [rate: string]: number };
};

export type ClientSnapshot = {
  name: string;
  address: string;
  postalCode: string;
  city: string;
  phone?: string;
  email?: string;
  siret?: string;
  tvaIntra?: string;
};

export type BillingDocument = {
  id: string;
  type: DocumentType;
  status: DocumentStatus;
  number?: string;
  reference: string;
  clientId?: string;
  clientName: string;
  clientSnapshot?: ClientSnapshot | null;
  items: DocumentItem[];
  /** Nombre de lignes (liste allégée, où `items` est vide). */
  itemCount?: number;
  totals: DocumentTotals;
  date: string;
  dueDate?: string;
  notes?: string;
  sourceDocumentId?: string;
  sourceOrderIds?: string[];
  creditedDocumentId?: string;
  finalizedAt?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type OrderStatus = 'Panier' | 'En attente' | 'Validé' | 'Refusé' | 'Livré';

export type Order = {
  id: string;
  number?: number;
  name?: string;
  requester: string;
  requesterRole?: UserRole;
  clientId?: string;
  items: OrderItem[];
  status: OrderStatus;
  date: string;
  validationDate?: string;
  deliveredAt?: string;
  isPartial?: boolean;
  isAcknowledged?: boolean;
  note?: string;
  preparedItems?: { [productId: string]: boolean };
  requestedDeliveryDate?: string;
  archivedAt?: string;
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

export type ReceptionStatus = 'Demande' | 'En attente' | 'Préparation' | 'Validé';

export type Reception = {
  id: string;
  number?: number;
  name?: string;
  creator: string;
  items: ReceptionItem[];
  status: ReceptionStatus;
  date: string;
  note?: string;
  isPartial?: boolean;
  preparedItems?: { [productId: string]: boolean };
  validatedAt?: string;
};

export type StockMovementType =
  | 'creation'
  | 'reception'
  | 'reception_cancel'
  | 'delivery'
  | 'adjustment'
  | 'inventory'
  | 'alert_resolution'
  | 'quick_in'
  | 'quick_out'
  | 'lot';

export const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  creation: 'Création',
  reception: 'Réception',
  reception_cancel: 'Annulation réception',
  delivery: 'Livraison',
  adjustment: 'Ajustement',
  inventory: 'Inventaire',
  alert_resolution: 'Alerte de stock',
  quick_in: 'Entrée rapide',
  quick_out: 'Sortie rapide',
  lot: 'Lot',
};

export type StockMovement = {
  id: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  quantity: number;
  stockBefore: number;
  stockAfter: number;
  referenceType?: string;
  referenceId?: string;
  referenceLabel?: string;
  userName: string;
  note?: string;
  clientId?: string;
  /** Photos justificatives (URL /api/images/…). */
  attachments?: string[];
  createdAt: string;
};

export type ActivityEntry = {
  id: string;
  type: string;
  entityType?: string;
  entityId?: string;
  details: string;
  userName: string;
  createdAt: string;
};

export type StaffRole = 'Patron' | 'Magasin' | 'Dépôt' | 'Caucri';
export type UserRole = StaffRole | 'Pro';

export const STAFF_ROLES: StaffRole[] = ['Patron', 'Magasin', 'Dépôt', 'Caucri'];

export type AppUser = {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  role: StaffRole;
  active: boolean;
  lastLoginAt?: string;
};

export type SessionInfo = {
  role: UserRole;
  userId?: string;
  displayName: string;
  clientId?: string;
};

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
  email?: string;
  phone?: string;
};

export type Rayon = {
  id: string;
  name: string;
};

export type Client = {
  id: string;
  name: string;
  address: string;
  postalCode: string;
  city: string;
  phone: string;
  email?: string;
  siret?: string;
  tvaIntra?: string;
  customPrices?: { [productId: string]: number };
  proAccessCode?: string;
  availableProductIds?: string[] | null;
};

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  link?: string;
  readAt?: string;
  createdAt: string;
};

export type CompanySettings = {
  name: string;
  legalName: string;
  legalForm: string;
  capital: string;
  address: string;
  postalCode: string;
  city: string;
  phone: string;
  email: string;
  siret: string;
  rcs: string;
  tvaIntra: string;
  iban: string;
};

export type NotificationEvent =
  | 'pro_order_placed'
  | 'order_submitted'
  | 'order_validated'
  | 'order_delivered'
  | 'low_stock'
  | 'reception_validated'
  | 'back_in_stock'
  | 'price_change';

export type AppSettings = {
  company: CompanySettings;
  vatRates: Tva[];
  defaultVatRate: Tva;
  lowStockThreshold: number;
  dlcWarningDays: number;
  dlcCriticalDays: number;
  lowMarginThreshold: number;
  inactiveAfterDays: number;
  archiveAfterDays: number;
  /** Poids maximal d'une palette (kg) pour le mode palette de la préparation. */
  palletMaxWeightKg: number;
  /** Client utilisé pour les bons de livraison du compte Caucri. */
  caucriClientId?: string;
  invoice: {
    paymentTermsDays: number;
    paymentTermsText: string;
    latePenaltyText: string;
    footerText: string;
    prefixes: Record<DocumentType, string>;
  };
  notifications: {
    emailRecipients: string;
    emailEnabled: boolean;
    events: Record<NotificationEvent, boolean>;
  };
};

export type ViewMode = 'category' | 'supplier' | 'shortage' | 'dlc' | 'margin' | 'inactive' | 'standby' | 'top' | 'alerts';

export type ProductStats = {
  /** productId → date ISO de la dernière commande (archives comprises) */
  lastOrderDates: Record<string, string>;
  /** productId → unités livrées (archives comprises) */
  deliveredUnits: Record<string, number>;
};
