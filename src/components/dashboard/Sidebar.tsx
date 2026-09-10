
"use client";

import Link from "next/link";
import {
  Package,
  ClipboardList,
  Shapes,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type SidebarProps = {
  activeView: string;
  setActiveView: (view: string) => void;
  isMobile?: boolean;
};

export default function Sidebar({ activeView, setActiveView, isMobile = false }: SidebarProps) {
  const { userRole } = useAuth();
  const menuItems = [
    { id: 'products', label: 'Produits', icon: Package, role: 'any' },
    { id: 'orders', label: 'Commandes', icon: ClipboardList, role: 'any' },
    { id: 'management', label: 'Gestion', icon: Shapes, role: 'Patron' },
  ];

  const availableItems = menuItems.filter(item => item.role === 'any' || item.role === userRole);

  const containerClasses = cn(
    "h-full max-h-screen flex-col gap-2",
    isMobile ? "flex" : "hidden md:flex"
  );
  
  const navClasses = cn(
      "flex flex-col items-start gap-2 text-sm font-medium",
      isMobile ? "grid px-2" : "px-2 lg:px-4"
  );

  return (
    <div className={cn("border-r bg-muted/40", !isMobile && "hidden md:block")}>
        <div className="flex h-full max-h-screen flex-col gap-2">
            <div className="flex h-14 items-center border-b px-4 lg:h-[60px] lg:px-6">
                <Link href="/" className="flex items-center gap-2 font-semibold">
                <Package className="h-6 w-6" />
                <span className="">Le Monde Des Saveurs</span>
                </Link>
            </div>
            <div className="flex-1">
                <nav className={cn("grid items-start px-2 text-sm font-medium lg:px-4", isMobile && "gap-4")}>
                    {availableItems.map(item => (
                    <Button
                        key={item.id}
                        variant={activeView === item.id ? 'default' : 'ghost'}
                        className="w-full justify-start gap-3 rounded-lg px-3 py-2 text-muted-foreground transition-all hover:text-primary"
                        onClick={() => setActiveView(item.id)}
                    >
                        <item.icon className="h-4 w-4" />
                        {item.label}
                    </Button>
                    ))}
                </nav>
            </div>
        </div>
    </div>
  );
}
