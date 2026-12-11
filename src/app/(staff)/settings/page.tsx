"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { BellRing, KeyRound, Loader2, Pencil, Plus, Save, Trash2, UserCheck, UserX } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useData } from "@/contexts/DataContext";
import { api, fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { currentPushSubscription, disablePush, enablePush, pushSupported } from "@/lib/push";
import { STAFF_ROLES, type AppSettings, type AppUser, type Client, type NotificationEvent, type StaffRole, type Tva } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const ALL_VAT: Tva[] = ["5.5", "10", "20"];
const AUTO_CAUCRI = "__auto__";
const EVENT_LABELS: Record<NotificationEvent, string> = {
  pro_order_placed: "Nouvelle commande d'un client pro",
  order_submitted: "Commande interne à valider",
  order_validated: "Commande validée / refusée",
  order_delivered: "Commande livrée",
  low_stock: "Stock passé sous le seuil",
  reception_validated: "Nouvel arrivage (réception validée)",
  back_in_stock: "Retour en stock",
  price_change: "Changement de prix",
};

function Field({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function AccountCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pushOn, setPushOn] = useState<boolean | null>(null);
  useEffect(() => {
    void currentPushSubscription().then((s) => setPushOn(!!s));
  }, []);
  const changePassword = async () => {
    const ok = await runAction(() => api.post("/api/auth/password", { current, next }), { error: "Changement impossible" });
    if (ok) { setCurrent(""); setNext(""); }
  };
  const togglePush = async (on: boolean) => {
    const ok = await runAction(() => (on ? enablePush() : disablePush()).then(() => true), {
      error: "Notifications push indisponibles",
    });
    if (ok) setPushOn(on);
  };
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" />Mot de passe</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Field id="pw-current" label="Mot de passe actuel"><Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
          <Field id="pw-next" label="Nouveau mot de passe" hint="6 caractères minimum."><Input id="pw-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        </CardContent>
        <CardFooter><Button onClick={changePassword} disabled={!current || next.length < 6}>Modifier</Button></CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><BellRing className="h-5 w-5" />Notifications sur cet appareil</CardTitle>
          <CardDescription>Recevez une alerte même application fermée (commande à valider, livraison, stock bas…).</CardDescription>
        </CardHeader>
        <CardContent>
          {pushSupported() ? (
            <label className="flex items-center gap-3">
              <Switch checked={!!pushOn} onCheckedChange={togglePush} disabled={pushOn === null} />
              {pushOn ? "Activées" : "Désactivées"}
            </label>
          ) : (
            <p className="text-sm text-muted-foreground">Ce navigateur ne gère pas les notifications push. Sur iPhone, installez d&apos;abord l&apos;application sur l&apos;écran d&apos;accueil.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function UserDialog({ user, onClose, onSaved }: { user: AppUser | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ username: user?.username ?? "", displayName: user?.displayName ?? "", email: user?.email ?? "", role: (user?.role ?? "Magasin") as StaffRole, password: "" });
  const save = async () => {
    const body = { ...form, password: form.password || undefined };
    const ok = await runAction(() => (user ? api.patch(`/api/users/${user.id}`, body) : api.post("/api/users", body)), {
      error: "Enregistrement impossible",
    });
    if (ok) { onSaved(); onClose(); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user ? `Modifier ${user.displayName}` : "Nouveau compte"}</DialogTitle>
          <DialogDescription>Chaque personne a son propre compte : l&apos;historique indique qui a fait quoi.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field id="u-name" label="Nom affiché"><Input id="u-name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></Field>
          <Field id="u-login" label="Identifiant de connexion"><Input id="u-login" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="off" /></Field>
          <Field id="u-email" label="E-mail (facultatif)"><Input id="u-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field id="u-role" label="Profil">
            <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as StaffRole })}>
              <SelectTrigger id="u-role"><SelectValue /></SelectTrigger>
              <SelectContent>{STAFF_ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="u-pw" label={user ? "Nouveau mot de passe (laisser vide pour ne pas changer)" : "Mot de passe"}>
            <Input id="u-pw" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button onClick={save} disabled={!form.displayName || !form.username || (!user && form.password.length < 6)}>Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UsersCard() {
  const { session } = useAuth();
  const { data: users, mutate } = useSWR<AppUser[]>("/api/users", fetcher);
  const [editing, setEditing] = useState<AppUser | null | "new">(null);
  const toggleActive = async (u: AppUser) => {
    const ok = await runAction(() => api.patch(`/api/users/${u.id}`, { active: !u.active }), {});
    if (ok) void mutate();
  };
  const remove = async (u: AppUser) => {
    const ok = await runAction(() => api.del(`/api/users/${u.id}`), {});
    if (ok) void mutate();
  };
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Utilisateurs</CardTitle>
          <CardDescription>Un compte par personne. Désactivez un compte plutôt que de le supprimer pour garder l&apos;historique lisible.</CardDescription>
        </div>
        <Button onClick={() => setEditing("new")}><Plus className="mr-2 h-4 w-4" />Ajouter</Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {!users && <p className="text-muted-foreground">Chargement…</p>}
        {users?.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center gap-3 rounded-md border p-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{u.displayName} {u.id === session?.userId && <span className="text-xs text-muted-foreground">(vous)</span>}</p>
              <p className="text-sm text-muted-foreground">
                {u.username} – {u.lastLoginAt ? `dernière connexion le ${new Date(u.lastLoginAt).toLocaleDateString("fr-FR")}` : "jamais connecté"}
              </p>
            </div>
            <Badge variant="outline">{u.role}</Badge>
            {!u.active && <Badge variant="secondary">Désactivé</Badge>}
            <Button variant="ghost" size="icon" onClick={() => setEditing(u)} aria-label={`Modifier ${u.displayName}`}><Pencil className="h-4 w-4" /></Button>
            {u.id !== session?.userId && (
              <>
                <Button variant="ghost" size="icon" onClick={() => toggleActive(u)} aria-label={u.active ? "Désactiver" : "Réactiver"}>
                  {u.active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon" className="text-destructive" aria-label={`Supprimer ${u.displayName}`}><Trash2 className="h-4 w-4" /></Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Supprimer le compte de {u.displayName} ?</AlertDialogTitle>
                      <AlertDialogDescription>L&apos;historique garde son nom. Préférez la désactivation si la personne peut revenir.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Annuler</AlertDialogCancel>
                      <AlertDialogAction onClick={() => remove(u)}>Supprimer</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </div>
        ))}
      </CardContent>
      {editing && <UserDialog user={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => void mutate()} />}
    </Card>
  );
}

export default function SettingsPage() {
  const { userRole } = useAuth();
  const { settings, emailConfigured, refresh } = useData();
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  useEffect(() => setForm(settings), [settings]);
  const isPatron = userRole === "Patron";
  const { data: clientList } = useSWR<Client[]>(isPatron ? "/api/clients" : null, fetcher);

  const company = (k: keyof AppSettings["company"]) => ({
    id: `c-${k}`,
    value: form.company[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, company: { ...form.company, [k]: e.target.value } }),
  });
  const num = (k: "lowStockThreshold" | "dlcWarningDays" | "dlcCriticalDays" | "lowMarginThreshold" | "inactiveAfterDays" | "archiveAfterDays" | "palletMaxWeightKg") => ({
    id: `n-${k}`,
    type: "number",
    value: form[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: Number(e.target.value) }),
  });

  const save = async () => {
    setSaving(true);
    const ok = await runAction(() => api.put("/api/settings", form), { error: "Enregistrement impossible" });
    setSaving(false);
    if (ok) void refresh.settings();
  };

  const saveBar = (
    <div className="sticky bottom-0 flex justify-end border-t bg-background py-3">
      <Button onClick={save} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Enregistrer</Button>
    </div>
  );

  return (
    <div className="container mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex items-center gap-3 border-b pb-4">
        <h1 className="text-2xl font-bold sm:text-3xl">{isPatron ? "Paramètres" : "Mon compte"}</h1>
      </header>

      <Tabs defaultValue={isPatron ? "company" : "account"}>
        <TabsList className="flex h-auto flex-wrap">
          {isPatron && (
            <>
              <TabsTrigger value="company">Société</TabsTrigger>
              <TabsTrigger value="stock">TVA &amp; seuils</TabsTrigger>
              <TabsTrigger value="invoice">Facturation</TabsTrigger>
              <TabsTrigger value="notifications">Notifications</TabsTrigger>
              <TabsTrigger value="users">Utilisateurs</TabsTrigger>
            </>
          )}
          <TabsTrigger value="account">Mon compte</TabsTrigger>
        </TabsList>

        {isPatron && (
          <>
            <TabsContent value="company" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>Informations légales</CardTitle>
                  <CardDescription>Reprises sur les devis, factures, avoirs et bons de livraison.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  <Field id="c-name" label="Nom commercial"><Input {...company("name")} /></Field>
                  <Field id="c-legalName" label="Raison sociale"><Input {...company("legalName")} /></Field>
                  <Field id="c-legalForm" label="Forme juridique"><Input {...company("legalForm")} /></Field>
                  <Field id="c-capital" label="Capital social"><Input {...company("capital")} placeholder="ex. 10 000 €" /></Field>
                  <Field id="c-address" label="Adresse"><Input {...company("address")} /></Field>
                  <div className="grid grid-cols-3 gap-2">
                    <Field id="c-postalCode" label="Code postal"><Input {...company("postalCode")} /></Field>
                    <div className="col-span-2"><Field id="c-city" label="Ville"><Input {...company("city")} /></Field></div>
                  </div>
                  <Field id="c-siret" label="SIRET" hint="Mention obligatoire sur les factures."><Input {...company("siret")} /></Field>
                  <Field id="c-rcs" label="RCS"><Input {...company("rcs")} /></Field>
                  <Field id="c-tvaIntra" label="N° TVA intracommunautaire"><Input {...company("tvaIntra")} /></Field>
                  <Field id="c-iban" label="IBAN (affiché sur les factures)"><Input {...company("iban")} /></Field>
                  <Field id="c-phone" label="Téléphone"><Input {...company("phone")} /></Field>
                  <Field id="c-email" label="E-mail"><Input {...company("email")} /></Field>
                </CardContent>
              </Card>
              {saveBar}
            </TabsContent>

            <TabsContent value="stock" className="mt-4 space-y-4">
              <Card>
                <CardHeader><CardTitle>Taux de TVA proposés</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-6">
                    {ALL_VAT.map((rate) => (
                      <label key={rate} className="flex items-center gap-2">
                        <Checkbox
                          checked={form.vatRates.includes(rate)}
                          onCheckedChange={(v) => setForm({ ...form, vatRates: v ? [...form.vatRates, rate].sort((a, b) => Number(a) - Number(b)) : form.vatRates.filter((r) => r !== rate) })}
                        />
                        {rate.replace(".", ",")} %
                      </label>
                    ))}
                  </div>
                  <Field id="vat-default" label="Taux par défaut">
                    <Select value={form.defaultVatRate} onValueChange={(v) => setForm({ ...form, defaultVatRate: v as Tva })}>
                      <SelectTrigger id="vat-default" className="w-40"><SelectValue /></SelectTrigger>
                      <SelectContent>{form.vatRates.map((r) => <SelectItem key={r} value={r}>{r.replace(".", ",")} %</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Seuils et alertes</CardTitle></CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-3">
                  <Field id="n-lowStockThreshold" label="Seuil de rupture (stock ≤)"><Input {...num("lowStockThreshold")} /></Field>
                  <Field id="n-dlcWarningDays" label="Alerte DLC (jours)"><Input {...num("dlcWarningDays")} /></Field>
                  <Field id="n-dlcCriticalDays" label="DLC critique (jours)"><Input {...num("dlcCriticalDays")} /></Field>
                  <Field id="n-lowMarginThreshold" label="Marge faible (< %)"><Input {...num("lowMarginThreshold")} /></Field>
                  <Field id="n-inactiveAfterDays" label="Produit inactif après (jours)"><Input {...num("inactiveAfterDays")} /></Field>
                  <Field id="n-archiveAfterDays" label="Archiver les commandes après (jours)" hint="0 = pas d'archivage automatique."><Input {...num("archiveAfterDays")} /></Field>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Préparation et compte Caucri</CardTitle></CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  <Field id="n-palletMaxWeightKg" label="Poids maximal d'une palette (kg)" hint="Utilisé par le mode palette de la préparation.">
                    <Input {...num("palletMaxWeightKg")} min={1} />
                  </Field>
                  <Field id="caucri-client" label="Client des bons de livraison Caucri" hint="Ses coordonnées remplissent le cadre client des PDF téléchargés par le compte Caucri.">
                    <Select value={form.caucriClientId || AUTO_CAUCRI} onValueChange={(v) => setForm({ ...form, caucriClientId: v === AUTO_CAUCRI ? "" : v })}>
                      <SelectTrigger id="caucri-client"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO_CAUCRI}>Automatique (client dont le nom contient « Caucri »)</SelectItem>
                        {(clientList ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                </CardContent>
              </Card>
              {saveBar}
            </TabsContent>

            <TabsContent value="invoice" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>Facturation</CardTitle>
                  <CardDescription>La numérotation est continue par type et par année (ex. F-2026-00001) et attribuée à la finalisation.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                    {(["Devis", "Facture", "Bon de livraison", "Avoir"] as const).map((t) => (
                      <Field key={t} id={`p-${t}`} label={`Préfixe ${t.toLowerCase()}`}>
                        <Input id={`p-${t}`} value={form.invoice.prefixes[t]} onChange={(e) => setForm({ ...form, invoice: { ...form.invoice, prefixes: { ...form.invoice.prefixes, [t]: e.target.value } } })} />
                      </Field>
                    ))}
                  </div>
                  <Field id="i-days" label="Délai de paiement (jours)">
                    <Input id="i-days" type="number" className="w-32" value={form.invoice.paymentTermsDays} onChange={(e) => setForm({ ...form, invoice: { ...form.invoice, paymentTermsDays: Number(e.target.value) } })} />
                  </Field>
                  <Field id="i-terms" label="Conditions de paiement">
                    <Textarea id="i-terms" value={form.invoice.paymentTermsText} onChange={(e) => setForm({ ...form, invoice: { ...form.invoice, paymentTermsText: e.target.value } })} />
                  </Field>
                  <Field id="i-penalty" label="Pénalités de retard (mention obligatoire)">
                    <Textarea id="i-penalty" rows={3} value={form.invoice.latePenaltyText} onChange={(e) => setForm({ ...form, invoice: { ...form.invoice, latePenaltyText: e.target.value } })} />
                  </Field>
                  <Field id="i-footer" label="Pied de page (facultatif)" hint="Par défaut : raison sociale, SIRET, RCS, TVA.">
                    <Input id="i-footer" value={form.invoice.footerText} onChange={(e) => setForm({ ...form, invoice: { ...form.invoice, footerText: e.target.value } })} />
                  </Field>
                </CardContent>
              </Card>
              {saveBar}
            </TabsContent>

            <TabsContent value="notifications" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>Notifications</CardTitle>
                  <CardDescription>Envoyées dans l&apos;application (cloche), en push sur les appareils activés et par e-mail si un serveur SMTP est configuré.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    {(Object.keys(EVENT_LABELS) as NotificationEvent[]).map((event) => (
                      <label key={event} className="flex items-center gap-3">
                        <Switch
                          checked={form.notifications.events[event]}
                          onCheckedChange={(v) => setForm({ ...form, notifications: { ...form.notifications, events: { ...form.notifications.events, [event]: v } } })}
                        />
                        {EVENT_LABELS[event]}
                      </label>
                    ))}
                  </div>
                  <div className="space-y-2 rounded-md border p-3">
                    <label className="flex items-center gap-3">
                      <Switch
                        checked={form.notifications.emailEnabled}
                        onCheckedChange={(v) => setForm({ ...form, notifications: { ...form.notifications, emailEnabled: v } })}
                        disabled={!emailConfigured}
                      />
                      Envoyer aussi par e-mail
                    </label>
                    {!emailConfigured && (
                      <p className="text-xs text-muted-foreground">Aucun serveur SMTP configuré : renseignez SMTP_URL (ou SMTP_HOST…) dans les variables d&apos;environnement.</p>
                    )}
                    <Field id="n-emails" label="Destinataires équipe" hint="Séparés par des virgules. Les clients pro reçoivent les e-mails sur l'adresse de leur fiche.">
                      <Input
                        id="n-emails"
                        value={form.notifications.emailRecipients}
                        onChange={(e) => setForm({ ...form, notifications: { ...form.notifications, emailRecipients: e.target.value } })}
                        placeholder="patron@exemple.fr, depot@exemple.fr"
                      />
                    </Field>
                  </div>
                </CardContent>
              </Card>
              {saveBar}
            </TabsContent>

            <TabsContent value="users" className="mt-4"><UsersCard /></TabsContent>
          </>
        )}

        <TabsContent value="account" className="mt-4"><AccountCard /></TabsContent>
      </Tabs>
    </div>
  );
}
