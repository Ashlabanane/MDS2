import {
  pgTable,
  text,
  integer,
  boolean,
  doublePrecision,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
  customType,
} from "drizzle-orm/pg-core";
import type {
  OrderItem,
  ReceptionItem,
  StockAlertItem,
  SecondarySupplier,
  DocumentItem,
  DocumentTotals,
  ClientSnapshot,
  AppSettings,
} from "@/lib/types";

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (value) => (Buffer.isBuffer(value) ? value : Buffer.from(value)),
  toDriver: (value) => value,
});

export const users = pgTable(
  "users",
  {
    id: id(),
    username: text("username").notNull(),
    displayName: text("display_name").notNull(),
    email: text("email"),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull(),
    active: boolean("active").notNull().default(true),
    lastLoginAt: ts("last_login_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("users_username_idx").on(t.username)],
);

export const clients = pgTable(
  "clients",
  {
    id: id(),
    name: text("name").notNull(),
    address: text("address").notNull().default(""),
    postalCode: text("postal_code").notNull().default(""),
    city: text("city").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email"),
    siret: text("siret"),
    tvaIntra: text("tva_intra"),
    proAccessCode: text("pro_access_code"),
    customPrices: jsonb("custom_prices").$type<Record<string, number>>().notNull().default({}),
    availableProductIds: jsonb("available_product_ids").$type<string[] | null>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("clients_pro_code_idx").on(t.proAccessCode)],
);

export const categories = pgTable("categories", {
  id: id(),
  name: text("name").notNull(),
  parentId: text("parent_id"),
  updatedAt: updatedAt(),
});

export const locations = pgTable("locations", {
  id: id(),
  name: text("name").notNull(),
  groups: jsonb("groups").$type<string[]>().notNull().default([]),
  aisleCount: integer("aisle_count").notNull().default(0),
  rackCount: integer("rack_count").notNull().default(0),
  heightCount: integer("height_count").notNull().default(0),
  updatedAt: updatedAt(),
});

export const suppliers = pgTable("suppliers", {
  id: id(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  updatedAt: updatedAt(),
});

export const rayons = pgTable("rayons", {
  id: id(),
  name: text("name").notNull(),
  updatedAt: updatedAt(),
});

export const images = pgTable("images", {
  id: id(),
  mimeType: text("mime_type").notNull(),
  data: bytea("data").notNull(),
  createdAt: createdAt(),
});

export const products = pgTable(
  "products",
  {
    id: id(),
    name: text("name").notNull(),
    invoiceName: text("invoice_name"),
    categoryId: text("category_id"),
    subCategoryId: text("sub_category_id"),
    stock: doublePrecision("stock").notNull().default(0),
    stockMagasin: doublePrecision("stock_magasin"),
    stockReserve: doublePrecision("stock_reserve"),
    image: text("image"),
    isPack: boolean("is_pack").notNull().default(false),
    packQuantity: integer("pack_quantity"),
    isPricePerKg: boolean("is_price_per_kg").notNull().default(false),
    barcode1: text("barcode1"),
    barcode2: text("barcode2"),
    cartonBarcode1: text("carton_barcode1"),
    cartonBarcode2: text("carton_barcode2"),
    locationId: text("location_id"),
    aisle: text("aisle"),
    rack: integer("rack"),
    height: integer("height"),
    supplierId: text("supplier_id"),
    rayonId: text("rayon_id"),
    dlc: text("dlc"),
    purchasePrice: doublePrecision("purchase_price"),
    sellingPrice: doublePrecision("selling_price"),
    tva: text("tva"),
    weight: doublePrecision("weight"),
    fragile: boolean("fragile").notNull().default(false),
    margin: doublePrecision("margin"),
    itemsPerPallet: doublePrecision("items_per_pallet"),
    isStandby: boolean("is_standby").notNull().default(false),
    secondarySuppliers: jsonb("secondary_suppliers").$type<SecondarySupplier[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_barcode1_idx").on(t.barcode1),
    index("products_category_idx").on(t.categoryId),
    index("products_updated_idx").on(t.updatedAt),
  ],
);

/**
 * Lots supplémentaires d'un produit (DLC ou emplacement différents du lot principal).
 * Le lot principal = stock du produit − somme des lots, décrit par les champs dlc / emplacement du produit.
 */
export const productLots = pgTable(
  "product_lots",
  {
    id: id(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    quantity: doublePrecision("quantity").notNull(),
    dlc: text("dlc"),
    locationId: text("location_id"),
    aisle: text("aisle"),
    rack: integer("rack"),
    height: integer("height"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("product_lots_product_idx").on(t.productId)],
);

export const orders = pgTable(
  "orders",
  {
    id: id(),
    number: integer("number").generatedAlwaysAsIdentity(),
    name: text("name"),
    requester: text("requester").notNull(),
    requesterRole: text("requester_role"),
    createdByUserId: text("created_by_user_id"),
    clientId: text("client_id"),
    status: text("status").notNull(),
    items: jsonb("items").$type<OrderItem[]>().notNull().default([]),
    preparedItems: jsonb("prepared_items").$type<Record<string, boolean>>().notNull().default({}),
    date: ts("date").notNull().defaultNow(),
    validationDate: ts("validation_date"),
    deliveredAt: ts("delivered_at"),
    isPartial: boolean("is_partial").notNull().default(false),
    isAcknowledged: boolean("is_acknowledged").notNull().default(false),
    note: text("note"),
    requestedDeliveryDate: ts("requested_delivery_date"),
    archivedAt: ts("archived_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_status_idx").on(t.status),
    index("orders_client_idx").on(t.clientId),
    index("orders_archived_idx").on(t.archivedAt),
  ],
);

export const receptions = pgTable(
  "receptions",
  {
    id: id(),
    number: integer("number").generatedAlwaysAsIdentity(),
    name: text("name"),
    creator: text("creator").notNull(),
    createdByUserId: text("created_by_user_id"),
    items: jsonb("items").$type<ReceptionItem[]>().notNull().default([]),
    preparedItems: jsonb("prepared_items").$type<Record<string, boolean>>().notNull().default({}),
    status: text("status").notNull(),
    date: ts("date").notNull().defaultNow(),
    note: text("note"),
    isPartial: boolean("is_partial").notNull().default(false),
    validatedAt: ts("validated_at"),
    updatedAt: updatedAt(),
  },
  (t) => [index("receptions_status_idx").on(t.status)],
);

export const stockAlerts = pgTable("stock_alerts", {
  id: id(),
  name: text("name").notNull(),
  creator: text("creator").notNull(),
  items: jsonb("items").$type<StockAlertItem[]>().notNull().default([]),
  status: text("status").notNull().default("Ouvert"),
  date: ts("date").notNull().defaultNow(),
  closedAt: ts("closed_at"),
  updatedAt: updatedAt(),
});

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    productId: text("product_id").notNull(),
    productName: text("product_name").notNull(),
    type: text("type").notNull(),
    quantity: doublePrecision("quantity").notNull(),
    stockBefore: doublePrecision("stock_before").notNull(),
    stockAfter: doublePrecision("stock_after").notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    referenceLabel: text("reference_label"),
    userId: text("user_id"),
    userName: text("user_name").notNull(),
    note: text("note"),
    /** Client concerné (sortie rapide pour un client). */
    clientId: text("client_id"),
    /** Photos justificatives (URL /api/images/…), obligatoires pour une casse ou une perte. */
    attachments: jsonb("attachments").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [
    index("stock_movements_product_idx").on(t.productId),
    index("stock_movements_created_idx").on(t.createdAt),
    index("stock_movements_ref_idx").on(t.referenceType, t.referenceId),
  ],
);

export const activityLog = pgTable(
  "activity_log",
  {
    id: id(),
    type: text("type").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    details: text("details").notNull(),
    userId: text("user_id"),
    userName: text("user_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("activity_created_idx").on(t.createdAt)],
);

export const documents = pgTable(
  "documents",
  {
    id: id(),
    type: text("type").notNull(),
    status: text("status").notNull().default("Brouillon"),
    number: text("number"),
    sequence: integer("sequence"),
    reference: text("reference").notNull().default(""),
    clientId: text("client_id"),
    clientSnapshot: jsonb("client_snapshot").$type<ClientSnapshot | null>(),
    items: jsonb("items").$type<DocumentItem[]>().notNull().default([]),
    totals: jsonb("totals").$type<DocumentTotals>().notNull(),
    date: ts("date").notNull().defaultNow(),
    dueDate: ts("due_date"),
    notes: text("notes"),
    sourceDocumentId: text("source_document_id"),
    sourceOrderIds: jsonb("source_order_ids").$type<string[]>().notNull().default([]),
    creditedDocumentId: text("credited_document_id"),
    createdByUserId: text("created_by_user_id"),
    finalizedAt: ts("finalized_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("documents_type_number_idx").on(t.type, t.number),
    index("documents_client_idx").on(t.clientId),
  ],
);

export const documentSequences = pgTable("document_sequences", {
  key: text("key").primaryKey(),
  lastValue: integer("last_value").notNull().default(0),
});

export const settings = pgTable("settings", {
  id: text("id").primaryKey(),
  data: jsonb("data").$type<AppSettings>().notNull(),
  updatedAt: updatedAt(),
});

export const secrets = pgTable("secrets", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: text("user_id"),
    clientId: text("client_id"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    link: text("link"),
    readAt: ts("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId), index("notifications_client_idx").on(t.clientId)],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    endpoint: text("endpoint").notNull(),
    keys: jsonb("keys").$type<{ p256dh: string; auth: string }>().notNull(),
    userId: text("user_id"),
    clientId: text("client_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("push_endpoint_idx").on(t.endpoint)],
);
