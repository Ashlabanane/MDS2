"use client";

import type { Product } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import { Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type ProductCardProps = {
  product: Product;
  onEdit: (product: Product) => void;
  onDelete: (productId: string) => void;
};

export default function ProductCard({ product, onEdit, onDelete }: ProductCardProps) {
  const { userRole } = useAuth();

  return (
    <Card className="flex flex-col h-full">
      <CardHeader>
        <CardTitle>{product.name.toUpperCase()}</CardTitle>
        <CardDescription>{product.category}</CardDescription>
      </CardHeader>
      <CardContent className="flex-grow flex flex-col items-center justify-center">
        <Image
          src={product.image}
          alt={product.name}
          width={200}
          height={200}
          className="rounded-md object-cover aspect-square mb-4"
          data-ai-hint="grocery product"
        />
        <Badge variant={product.stock > 0 ? "secondary" : "destructive"} className="text-sm">
          Stock: {product.stock}
        </Badge>
      </CardContent>
      {userRole === "Patron" && (
        <CardFooter className="flex justify-end gap-2">
          <Button variant="outline" size="icon" onClick={() => onEdit(product)}>
            <Pencil className="h-4 w-4" />
            <span className="sr-only">Modifier</span>
          </Button>
          <Button variant="destructive" size="icon" onClick={() => onDelete(product.id)}>
            <Trash2 className="h-4 w-4" />
            <span className="sr-only">Supprimer</span>
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
