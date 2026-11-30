"use client";

import React, { useState } from "react";
import type { Category, Location, Supplier, Rayon, Reception, Product, Client } from "@/lib/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import CategoryList from "@/components/categories/CategoryList";
import GenericManagementList from "./GenericManagementList";
import { ListTree, Warehouse, Users, Building, History, UserSquare, ClipboardCheck, FileQuestion } from "lucide-react";
import HistoryViewer from "./HistoryViewer";
import ClientList from "./ClientList";
import LocationList from "./LocationList";
import Inventory from "./Inventory";
import MissingDataProducts from "./MissingDataProducts";

type CatalogCollection = "categories" | "locations" | "suppliers" | "rayons" | "clients";

type ManagementTabsProps = {
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  clients: Client[];
  receptions: Reception[];
  products: Product[];
  onManage: (action: "add" | "delete" | "update" | "updateGroups", collectionName: CatalogCollection, data: Record<string, unknown>) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onUpdateProductDetails: (productId: string, updates: Partial<Product> & { movementType?: "adjustment" | "inventory" }) => void;
  onDeleteProduct: (productId: string) => void;
};

const TABS = [
  { id: "categories", label: "Catégories", icon: ListTree },
  { id: "locations", label: "Emplacements", icon: Warehouse },
  { id: "suppliers", label: "Fournisseurs", icon: Users },
  { id: "rayons", label: "Rayons", icon: Building },
  { id: "clients", label: "Clients", icon: UserSquare },
  { id: "inventory", label: "Inventaire", icon: ClipboardCheck },
  { id: "missing-data", label: "Données manquantes", icon: FileQuestion },
  { id: "history", label: "Historique", icon: History },
] as const;

function ManagementTabsComponent({
  categories,
  locations,
  suppliers,
  rayons,
  clients,
  onManage,
  receptions,
  products,
  onUpdateProduct,
  onUpdateProductDetails,
  onDeleteProduct,
}: ManagementTabsProps) {
  // Un mode suppression par liste : l'activer sur un onglet ne l'active pas ailleurs.
  const [deleteModes, setDeleteModes] = useState<Record<string, boolean>>({});
  const deleteModeFor = (tab: string) => ({
    deleteMode: !!deleteModes[tab],
    setDeleteMode: (mode: boolean) => setDeleteModes((prev) => ({ ...prev, [tab]: mode })),
  });

  return (
    <Tabs defaultValue="categories" className="w-full">
      <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
        {TABS.map(({ id, label, icon: Icon }) => (
          <TabsTrigger key={id} value={id} className="gap-2">
            <Icon className="h-4 w-4" aria-hidden />
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="mt-6">
        <TabsContent value="categories">
          <CategoryList
            categories={categories}
            onAdd={(name, parentId) => onManage("add", "categories", { name, parentId: parentId || null })}
            onDelete={(id) => onManage("delete", "categories", { id })}
            onUpdate={(id, name) => onManage("update", "categories", { id, name })}
            {...deleteModeFor("categories")}
          />
        </TabsContent>
        <TabsContent value="locations">
          <LocationList
            locations={locations}
            onAdd={(location) => onManage("add", "locations", location)}
            onUpdate={(id, location) => onManage("update", "locations", { id, ...location })}
            onDelete={(id) => onManage("delete", "locations", { id })}
            onUpdateGroups={(locationId, groups) => onManage("updateGroups", "locations", { id: locationId, groups })}
          />
        </TabsContent>
        <TabsContent value="suppliers">
          <GenericManagementList
            title="Gestion des fournisseurs"
            items={suppliers}
            onAdd={(name) => onManage("add", "suppliers", { name })}
            onDelete={(id) => onManage("delete", "suppliers", { id })}
            onUpdate={(id, name) => onManage("update", "suppliers", { id, name })}
            placeholder="Nom du fournisseur"
            {...deleteModeFor("suppliers")}
          />
        </TabsContent>
        <TabsContent value="rayons">
          <GenericManagementList
            title="Gestion des rayons"
            items={rayons}
            onAdd={(name) => onManage("add", "rayons", { name })}
            onDelete={(id) => onManage("delete", "rayons", { id })}
            onUpdate={(id, name) => onManage("update", "rayons", { id, name })}
            placeholder="Nom du rayon"
            {...deleteModeFor("rayons")}
          />
        </TabsContent>
        <TabsContent value="clients">
          <ClientList
            clients={clients}
            onAdd={(client) => onManage("add", "clients", client)}
            onUpdate={(id, client) => onManage("update", "clients", { id, ...client })}
            onDelete={(id) => onManage("delete", "clients", { id })}
          />
        </TabsContent>
        <TabsContent value="inventory">
          <Inventory
            products={products}
            locations={locations}
            suppliers={suppliers}
            categories={categories}
            rayons={rayons}
            onUpdateProduct={onUpdateProduct}
            onUpdateProductDetails={onUpdateProductDetails}
            onDeleteProduct={onDeleteProduct}
          />
        </TabsContent>
        <TabsContent value="missing-data">
          <MissingDataProducts
            products={products}
            categories={categories}
            locations={locations}
            suppliers={suppliers}
            rayons={rayons}
            onUpdateProduct={onUpdateProduct}
            onDeleteProduct={onDeleteProduct}
          />
        </TabsContent>
        <TabsContent value="history">
          <HistoryViewer receptions={receptions} products={products} />
        </TabsContent>
      </div>
    </Tabs>
  );
}

const ManagementTabs = React.memo(ManagementTabsComponent);
export default ManagementTabs;
