
"use client";

import { useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Package, Briefcase } from "lucide-react";
import { UserRole, Client } from "@/lib/types";
import { useRouter } from "next/navigation";

const credentials = {
  Magasin: { user: "Magasin", pass: "Saveurdumonde" },
  Patron: { user: "Arul", pass: "AdminMonde" },
  Dépôt: { user: "Depot", pass: "DepotSaveur" },
  Caucri: { user: "Caucri", pass: "CaucriMonde" },
};

export default function Login({ children, clients }: { children: ReactNode, clients: Client[] }) {
  const { userRole, setUserRole, isAuthenticated, setIsAuthenticated, setClient } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(false);
  const [isProAccess, setIsProAccess] = useState(false);
  const [proCode, setProCode] = useState("");
  const router = useRouter();


  const handleLogin = () => {
    setError(false);
    if (isProAccess) {
      const client = clients.find(c => c.proAccessCode === proCode);
      if (client) {
          setUserRole('Pro');
          setClient(client);
          setIsAuthenticated(true);
          router.push('/pro');
          return;
      }
      setError(true);
    } else {
      for (const [role, creds] of Object.entries(credentials)) {
        if (username === creds.user && password === creds.pass) {
          setUserRole(role as UserRole);
          setClient(null);
          setIsAuthenticated(true);
          return;
        }
      }
      setError(true);
    }
  };

  if (isAuthenticated) {
    if (userRole === 'Pro') {
      // Pro users have their own root page, so we don't render the default dashboard.
      // This logic relies on the Pro page being the active one.
      return null;
    }
    return <>{children}</>;
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-background">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
           <div className="flex justify-center items-center gap-3 mb-4">
              <Package className="h-10 w-10 text-primary" />
              <h1 className="text-3xl font-bold font-headline text-foreground">
                Le Monde Des Saveurs
              </h1>
            </div>
          <CardTitle className="text-2xl">{isProAccess ? "Accès Professionnel" : "Connexion"}</CardTitle>
          <CardDescription>
            {isProAccess 
              ? "Entrez votre code d'accès pour commencer." 
              : "Entrez vos identifiants pour accéder au tableau de bord."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isProAccess ? (
            <div className="space-y-2">
              <Label htmlFor="pro-code">Code d'accès</Label>
              <Input
                id="pro-code"
                value={proCode}
                onChange={(e) => setProCode(e.target.value)}
                placeholder="Ex: MDS-XXXX"
                required
              />
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="username">Nom d'utilisateur</Label>
                <Input
                  id="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ex: Arul"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Mot de passe</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>
            </>
          )}
           {error && <p className="text-sm text-destructive text-center">Identifiants ou code incorrect.</p>}
        </CardContent>
        <CardFooter className="flex flex-col gap-4">
          <Button className="w-full" onClick={handleLogin}>Se connecter</Button>
           <Button variant="link" className="text-muted-foreground" onClick={() => { setIsProAccess(!isProAccess); setError(false); }}>
              {isProAccess ? "Retour à la connexion" : <> <Briefcase className="mr-2"/> Accès Professionnel </>}
            </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
