"use client";

import Link from "next/link";
import { BarChart3, Briefcase, DollarSign, FileText, LogOut, Settings, Store, User, UserCog, Warehouse } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import NotificationBell from "@/components/notifications/NotificationBell";

const ROLE_ICON = { Patron: UserCog, Magasin: User, Dépôt: Warehouse, Caucri: Store, Pro: Briefcase } as const;

/** Menu du compte connecté (navigation secondaire + déconnexion), précédé de la cloche de notifications. */
export default function UserRoleSwitcher() {
  const { userRole, displayName, logout } = useAuth();
  const Icon = ROLE_ICON[userRole] ?? User;
  const isPatron = userRole === "Patron";

  return (
    <div className="flex shrink-0 items-center gap-2">
      <NotificationBell />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="flex items-center gap-2" aria-label="Menu du compte">
            <Icon className="h-5 w-5 text-primary" aria-hidden />
            <span className="hidden max-w-[10rem] truncate sm:inline">{displayName || userRole}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>
            <span className="block truncate">{displayName}</span>
            <span className="block text-xs font-normal text-muted-foreground">{userRole}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {isPatron && (
            <>
              <DropdownMenuItem asChild>
                <Link href="/billing"><FileText className="mr-2 h-4 w-4" />Facturation</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/reports"><BarChart3 className="mr-2 h-4 w-4" />Rapports</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/pricing"><DollarSign className="mr-2 h-4 w-4" />Prix &amp; catalogues clients</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/pro"><Briefcase className="mr-2 h-4 w-4" />Portail Pro</Link>
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem asChild>
            <Link href="/settings"><Settings className="mr-2 h-4 w-4" />{isPatron ? "Paramètres" : "Mon compte"}</Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void logout()}>
            <LogOut className="mr-2 h-4 w-4" />
            Déconnexion
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
