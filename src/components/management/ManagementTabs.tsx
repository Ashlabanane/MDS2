

"use client";

import React, { useState } from 'react';
import type { Category, Location, Supplier, Rayon, HistoryEntry, Reception, Product, Client } from '@/lib/types';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import CategoryList from '@/components/categories/CategoryList';
import GenericManagementList from './GenericManagementList';
import { ListTree, Warehouse, Users, Building, History, UserSquare, ClipboardCheck, FileQuestion, Wrench } from 'lucide-react';
import HistoryViewer from './HistoryViewer';
import ClientList from './ClientList';
import LocationList from './LocationList';
import Inventory from './Inventory';
import MissingDataProducts from './MissingDataProducts';
import MaintenanceTab from './MaintenanceTab';

type ManagementTabsProps = {
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  clients: Client[];
  history: HistoryEntry[];
  receptions: Reception[];
  products: Product[];
  onManage: (action: 'add' | 'delete' | 'update' | 'updateGroups', collectionName: 'categories' | 'locations' | 'suppliers' | 'rayons' | 'clients', data: any) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onUpdateProductDetails: (productId: string, updates: Partial<Product>) => void;
  onDeleteProduct: (productId: string) => void;
};

function ManagementTabsComponent({ 
    categories, 
    locations, 
    suppliers, 
    rayons, 
    clients, 
    onManage, 
    history, 
    receptions, 
    products, 
    onUpdateProduct, 
    onUpdateProductDetails,
    onDeleteProduct 
}: ManagementTabsProps) {
  const [deleteMode, setDeleteMode] = useState(false);
  const [activeTab, setActiveTab] = useState("categories");

  const tabContentCommonProps = {
      products,
      locations,
      onUpdateLocation: onUpdateProductDetails,
      onDeleteProduct
  }

  const renderTabs = () => (
     <Tabs defaultValue="categories" className="w-full flex flex-col items-center" onValueChange={setActiveTab}>
        <TabsList className="w-full overflow-x-auto">
          <div className="flex w-max">
              <TabsTrigger value="categories"><ListTree /></TabsTrigger>
              <TabsTrigger value="locations"><Warehouse /></TabsTrigger>
              <TabsTrigger value="suppliers"><Users /></TabsTrigger>
              <TabsTrigger value="rayons"><Building /></TabsTrigger>
              <TabsTrigger value="clients"><UserSquare /></TabsTrigger>
              <TabsTrigger value="history"><History /></TabsTrigger>
              <TabsTrigger value="inventory"><ClipboardCheck /></TabsTrigger>
              <TabsTrigger value="missing-data"><FileQuestion /></TabsTrigger>
              <TabsTrigger value="maintenance"><Wrench /></TabsTrigger>
          </div>
        </TabsList>
        <div className="w-full mt-6">
          <TabsContent value="categories">
            <CategoryList 
              categories={categories}
              onAdd={(name, parentId) => onManage('add', 'categories', { name, parentId: parentId || null })}
              onDelete={(id) => onManage('delete', 'categories', { id })}
              onUpdate={(id, name) => onManage('update', 'categories', { id, name })}
              deleteMode={deleteMode}
              setDeleteMode={setDeleteMode}
            />
          </TabsContent>
          <TabsContent value="locations">
            <LocationList
                locations={locations}
                onAdd={(location) => onManage('add', 'locations', location)}
                onUpdate={(id, location) => onManage('update', 'locations', { id, ...location })}
                onDelete={(id) => onManage('delete', 'locations', { id })}
                onUpdateGroups={(locationId, groups) => onManage('updateGroups', 'locations', { id: locationId, groups })}
            />
          </TabsContent>
          <TabsContent value="suppliers">
              <GenericManagementList
                title="Gestion des fournisseurs"
                items={suppliers}
                onAdd={(name) => onManage('add', 'suppliers', { name })}
                onDelete={(id) => onManage('delete', 'suppliers', { id })}
                onUpdate={(id, name) => onManage('update', 'suppliers', { id, name })}
                deleteMode={deleteMode}
                setDeleteMode={setDeleteMode}
                placeholder="Nom du fournisseur"
            />
          </TabsContent>
           <TabsContent value="rayons">
              <GenericManagementList
                title="Gestion des rayons"
                items={rayons}
                onAdd={(name) => onManage('add', 'rayons', { name })}
                onDelete={(id) => onManage('delete', 'rayons', { id })}
                onUpdate={(id, name) => onManage('update', 'rayons', { id, name })}
                deleteMode={deleteMode}
                setDeleteMode={setDeleteMode}
                placeholder="Nom du rayon"
            />
          </TabsContent>
           <TabsContent value="clients">
              <ClientList
                clients={clients}
                onAdd={(client) => onManage('add', 'clients', client)}
                onUpdate={(id, client) => onManage('update', 'clients', { id, ...client })}
                onDelete={(id) => onManage('delete', 'clients', { id })}
            />
          </TabsContent>
          <TabsContent value="inventory">
            <Inventory 
              {...tabContentCommonProps} 
              suppliers={suppliers} 
              onUpdateProduct={onUpdateProduct} 
              categories={categories}
              rayons={rayons}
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
           <TabsContent value="maintenance">
            <MaintenanceTab allProducts={products} />
          </TabsContent>
        </div>
      </Tabs>
  );

  const renderActiveComponent = () => {
    switch(activeTab) {
        case 'history':
            return <HistoryViewer history={history} receptions={receptions} products={products} onBack={() => setActiveTab('categories')} />;
        case 'inventory':
            return <Inventory {...tabContentCommonProps} onUpdateProductDetails={onUpdateProductDetails} suppliers={suppliers} onUpdateProduct={onUpdateProduct} categories={categories} rayons={rayons} />;
        default:
            return renderTabs();
    }
  }


  return (
    <>
      {activeTab === 'history' ? (
        <HistoryViewer history={history} receptions={receptions} products={products} onBack={() => setActiveTab('categories')} />
      ) : renderTabs()}
    </>
  );
}

const ManagementTabs = React.memo(ManagementTabsComponent);
export default ManagementTabs;
      
    
