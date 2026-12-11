"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Briefcase, Eye, EyeOff, Loader2, Package, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import type { SessionInfo } from "@/lib/types";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { refresh } = useAuth();
  const [tab, setTab] = useState<"staff" | "pro">("staff");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { session } =
        tab === "staff"
          ? await api.post<{ session: SessionInfo }>("/api/auth/login", { username, password })
          : await api.post<{ session: SessionInfo }>("/api/auth/pro", { code });
      await refresh();
      const next = params.get("next");
      const fallback = session.role === "Pro" ? "/pro" : "/";
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : fallback);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Connexion impossible.");
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-background p-4">
      {/* Halo discret aux couleurs de la marque. */}
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full bg-primary/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 right-0 h-80 w-80 rounded-full bg-highlight/15 blur-3xl" />
      <Card className="relative w-full max-w-sm shadow-xl animate-in fade-in-0 zoom-in-95 duration-300">
        <CardHeader className="items-center text-center">
          <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
            <Package className="h-7 w-7" aria-hidden />
          </span>
          <h1 className="text-2xl font-bold tracking-tight">Le Monde des Saveurs</h1>
          <CardDescription>Connectez-vous à votre espace.</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={tab} onValueChange={(v) => { setTab(v as "staff" | "pro"); setError(null); }}>
            <TabsList className="mb-4 grid h-11 w-full grid-cols-2">
              <TabsTrigger value="staff"><Users className="mr-2 h-4 w-4" />Équipe</TabsTrigger>
              <TabsTrigger value="pro"><Briefcase className="mr-2 h-4 w-4" />Professionnel</TabsTrigger>
            </TabsList>
            <form onSubmit={submit} className="space-y-4">
              <TabsContent value="staff" className="mt-0 space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="username">Identifiant</Label>
                  <Input id="username" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} required={tab === "staff"} autoFocus className="h-11" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">Mot de passe</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required={tab === "staff"}
                      className="h-11 pr-11"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-0 top-0 h-full"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
              </TabsContent>
              <TabsContent value="pro" className="mt-0 space-y-2">
                <Label htmlFor="pro-code">Code d&apos;accès</Label>
                <Input id="pro-code" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} placeholder="MDS-XXXX" required={tab === "pro"} className="h-11 font-mono tracking-wider" />
              </TabsContent>
              {error && (
                <p role="alert" className="text-center text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Se connecter
              </Button>
            </form>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
