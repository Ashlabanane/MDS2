
"use client";

import { useAuth } from "@/hooks/useAuth";
import type { UserRole } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { User, UserCog, LogOut, Warehouse, FileText, Store, Briefcase } from "lucide-react";
import Link from "next/link";

export default function UserRoleSwitcher() {
  const { userRole, setUserRole, setIsAuthenticated } = useAuth();

  const handleLogout = () => {
    setIsAuthenticated(false);
  };
  
  const getIcon = () => {
    switch(userRole) {
        case 'Patron':
            return <UserCog className="h-5 w-5 text-primary" />;
        case 'Magasin':
            return <User className="h-5 w-5 text-primary" />;
        case 'Dépôt':
            return <Warehouse className="h-5 w-5 text-primary" />;
        case 'Caucri':
            return <Store className="h-5 w-5 text-primary" />;
        default:
            return <User className="h-5 w-5 text-primary" />;
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="flex items-center gap-2">
            {getIcon()}
            <span>{userRole}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Mon Compte</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {userRole === 'Patron' && (
          <>
            <DropdownMenuItem asChild>
              <Link href="/billing">
                <FileText className="mr-2 h-4 w-4" />
                <span>Facturation</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/pro/orders">
                <Briefcase className="mr-2 h-4 w-4" />
                <span>Commandes Pro</span>
              </Link>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            <span>Déconnexion</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
