
import type { Product, Order, Category, OrderStatus } from './types';

export const MOCK_CATEGORIES: Category[] = [
  { id: 'cat1', name: 'Fruits & Légumes' },
  { id: 'cat2', name: 'Produits Laitiers' },
  { id: 'cat3', name: 'Boulangerie' },
  { id: 'cat4', name: 'Boissons' },
];

export const MOCK_PRODUCTS: Product[] = [
  {
    id: 'prod1',
    name: 'Tomates',
    category: 'Fruits & Légumes',
    stock: 50,
    image: 'https://picsum.photos/200/300?random=1',
    isPack: false,
    barcode: '3000000000017',
  },
  {
    id: 'prod2',
    name: 'Lait Entier',
    category: 'Produits Laitiers',
    stock: 25,
    image: 'https://picsum.photos/200/300?random=2',
    isPack: false,
    barcode: '3000000000024',
  },
  {
    id: 'prod3',
    name: 'Baguette Tradition',
    category: 'Boulangerie',
    stock: 100,
    image: 'https://picsum.photos/200/300?random=3',
    isPack: false,
    barcode: '3000000000031',
  },
  {
    id: 'prod4',
    name: 'Pack de 6 Oeufs',
    category: 'Produits Laitiers',
    stock: 40,
    image: 'https://picsum.photos/200/300?random=4',
    isPack: true,
    packQuantity: 6,
    barcode: '3000000000048',
  },
   {
    id: 'prod5',
    name: 'Eau Minérale (6x1.5L)',
    category: 'Boissons',
    stock: 30,
    image: 'https://picsum.photos/200/300?random=5',
    isPack: true,
    packQuantity: 6,
    barcode: '3000000000055',
  },
];

export const MOCK_ORDERS: Order[] = [
  {
    id: 'order1',
    requester: 'Employé',
    items: [
      { productId: 'prod1', productName: 'Tomates', originalQuantity: 5, quantity: 5 },
      { productId: 'prod2', productName: 'Lait Entier', originalQuantity: 2, quantity: 2 },
    ],
    status: 'En attente' as OrderStatus,
    date: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(), // 2 days ago
  },
  {
    id: 'order2',
    requester: 'Employé',
    items: [{ productId: 'prod3', productName: 'Baguette Tradition', originalQuantity: 10, quantity: 10 }],
    status: 'Validé' as OrderStatus,
    date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(), // 1 day ago
  },
   {
    id: 'order3',
    requester: 'Patron',
    items: [{ productId: 'prod5', productName: 'Eau Minérale (6x1.5L)', originalQuantity: 5, quantity: 30 }],
    status: 'Livré' as OrderStatus,
    date: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(), // 5 days ago
  },
   {
    id: 'order4',
    requester: 'Employé',
    items: [{ productId: 'prod2', productName: 'Lait Entier', originalQuantity: 20, quantity: 20 }],
    status: 'Refusé' as OrderStatus,
    date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(), // 3 days ago
  },
];
