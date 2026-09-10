import { Package, Menu, Search } from "lucide-react";
import UserRoleSwitcher from "../auth/UserRoleSwitcher";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import Sidebar from "@/components/dashboard/Sidebar";
import { Input } from "../ui/input";


type HeaderProps = {
    setActiveView: (view: string) => void;
};


export default function Header({ setActiveView }: HeaderProps) {
  return (
    <header className="flex h-14 items-center gap-4 border-b bg-muted/40 px-4 lg:h-[60px] lg:px-6">
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline" size="icon" className="shrink-0 md:hidden">
            <Menu className="h-5 w-5" />
            <span className="sr-only">Toggle navigation menu</span>
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="flex flex-col p-0">
          <Sidebar isMobile={true} activeView="products" setActiveView={setActiveView} />
        </SheetContent>
      </Sheet>
      <div className="w-full flex-1">
        {/* Can be used for search later */}
      </div>
      <UserRoleSwitcher />
    </header>
  );
}
