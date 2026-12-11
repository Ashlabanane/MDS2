# Audit complet – Le Monde Des Saveurs (MDS2)

Date : 16 novembre 2026
Périmètre : tout le code `src/`, la config Next/Firebase, les règles Firestore, `tsc --noEmit`, `next build`, et un test de l'app en local (login + tableau de bord).

---

## 0. Résumé exécutif

L'application couvre un périmètre métier large (catalogue, commandes internes, réceptions fournisseur, préparation, alertes de stock, portail pro, facturation, vignettes prix, inventaire). Le socle technique (Next 15, shadcn/ui, Firestore temps réel) est bon. Mais en l'état, elle n'est **pas exploitable de façon fiable** :

1. **Le quota Firestore est épuisé** : lors du test, la console affiche `FirebaseError: [code=resource-exhausted]: Quota exceeded` et le tableau de bord reste bloqué sur un spinner sans aucun message. Cause : l'app recharge l'intégralité de toutes les collections (produits avec photos en base64, historique complet, commandes, réceptions) à chaque ouverture de page, sans cache persistant, sans limite, sans pagination.
2. **Sécurité quasi inexistante** : mots de passe en clair dans le bundle JS, rôle stocké dans `localStorage` (modifiable en 2 secondes dans les DevTools), pas de Firebase Auth, et la page de login télécharge **tous les clients avec leurs codes d'accès pro et leurs prix négociés avant même la connexion**.
3. **31 erreurs TypeScript masquées** par `ignoreBuildErrors`, dont plusieurs sont de vrais bugs fonctionnels (note de commande jamais sauvegardée, crash dans l'inventaire, scan inopérant en préparation, "Créer un produit" inerte depuis une commande).
4. **Erreurs silencieuses partout** : 63 `console.error` pour 51 toasts. Quand une écriture échoue (quota, règles), l'utilisateur ne voit rien et croit que c'est sauvegardé.
5. **UX chargée** : jusqu'à 4 modales empilées, une confirmation pour presque chaque action, tout en MAJUSCULES, onglets de gestion sans libellés, KPI placés en bas de page, boutons de 24 à 32 px sur une app utilisée au téléphone en entrepôt.

Le build de production passe (`next build` exit 0), mais la page d'accueil pèse 403 kB de JS au premier chargement.

Top 10 des actions, par ordre de rentabilité :

| # | Action | Impact | Effort |
|---|--------|--------|--------|
| 1 | Activer le cache persistant Firestore + limiter/paginer les requêtes + sortir les photos vers Firebase Storage | Débloque l'app, divise les lectures par 10 à 50 | 2 à 3 j |
| 2 | Firebase Auth réel (comptes nommés + rôle en custom claim) et règles Firestore par rôle | Sécurité, traçabilité "qui a fait quoi" | 2 à 3 j |
| 3 | Ne plus charger `clients` avant login ; vérifier les codes pro côté serveur (Cloud Function ou Auth) | Fuite de données | 0,5 j |
| 4 | Retirer `ignoreBuildErrors`, corriger les 31 erreurs TS et les bugs listés en §1.3 | Fiabilité | 1 à 2 j |
| 5 | Feedback utilisateur systématique (toast succès/erreur, états de chargement par bouton, écran d'erreur global) | Confiance, support | 1 j |
| 6 | Shell d'app unifié (sidebar + header + fil d'Ariane) avec un vrai écran d'accueil "À faire aujourd'hui" | Praticité quotidienne | 2 j |
| 7 | Réduire les modales et les confirmations : panneaux latéraux, édition en ligne, annulation par toast "Annuler" | Rapidité d'usage | 2 j |
| 8 | Facturation conforme : numérotation séquentielle, mentions légales, factures finalisées immuables, avoirs | Conformité | 2 j |
| 9 | PWA + mode hors ligne pour la préparation et la réception | Entrepôt sans wifi | 2 j |
| 10 | Tests sur les calculs (prix, marges, palettes, stock) et CI typecheck/lint | Non-régression | 1 j |

---

## 1. Bloquant : exploitation, sécurité, données

### 1.1 Quota Firestore épuisé et stratégie de chargement

Constaté en live : spinner infini, `resource-exhausted`. Le plan gratuit Spark donne 50 000 lectures/jour ; l'app les brûle parce que :

- `Dashboard.tsx:107-133` ouvre 4 listeners sur les collections complètes (`products`, `orders`, `receptions`, `stockAlerts`) et fait 5 `getDocs` complets (dont **tout** `history`, qui grossit à chaque action).
- Chaque page (`/pro`, `/pro/cart`, `/pro/orders`, `/billing`, `/pricing`, `/orders/[id]/prepare`) réouvre ses propres listeners sur `products` et `orders` en entier. Un aller-retour tableau de bord → préparation → tableau de bord = 3 téléchargements complets du catalogue.
- `Dashboard.tsx:390` relance `fetchStaticData()` (5 collections) après chaque livraison.
- Les photos produit sont stockées **en base64 dans le document produit** (`ProductForm.tsx:244` → champ `image`). Un JPEG 400×400 pèse 30 à 80 Ko : chaque lecture de catalogue transfère des Mo, et un document Firestore est limité à 1 Mo.
- Aucun `persistentLocalCache`, aucun `limit()`, aucune pagination, aucun `where` sur les dates.

À faire :
- `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })` dans `firebase.ts`. Les listeners repartent du cache et ne paient que les deltas.
- Un seul store de données partagé (contexte ou TanStack Query + listeners) monté une fois dans le layout, consommé par toutes les pages. Fini les re-abonnements par page.
- Requêtes ciblées : `orders` où `status in [...]` et `date >= il y a 60 j`, `history` avec `orderBy(date desc) limit(100)` + "charger plus", `receptions` sur 90 jours.
- Photos dans Firebase Storage avec une miniature 96 px et une image 400 px ; le document produit ne garde que les URL.
- Passer sur Blaze avec alerte budget, même si les optimisations ci-dessus suffisent probablement à rester dans le gratuit.

### 1.2 Authentification et règles

- `Login.tsx:13-18` : les 4 mots de passe sont dans le JavaScript livré au navigateur. N'importe qui ouvre "Sources" et les lit.
- `AuthContext.tsx` : le rôle est un simple objet JSON dans `localStorage`. Un compte Pro passe Patron en éditant une clé.
- Aucune session Firebase Auth. Pourtant `firestore.rules` exige `request.auth != null` pour écrire. Donc soit les règles déployées ne sont pas celles du dépôt (base ouverte en lecture et écriture à toute personne connaissant le `projectId`, lui aussi dans le bundle), soit rien ne s'écrit. Dans les deux cas c'est à corriger d'urgence.
- `app/page.tsx:15-29` : la page de login s'abonne à `clients` **avant toute authentification**. Tout visiteur reçoit les noms, adresses, téléphones, `proAccessCode` et `customPrices` de tous les clients.
- `/billing`, `/pricing`, `/pro/orders` ne vérifient le rôle que côté client.

À faire :
- Firebase Auth email/mot de passe avec un compte par personne (pas un compte par rôle), rôle dans un custom claim ou un document `users/{uid}`.
- Accès Pro : connexion par email + mot de passe ou lien magique, lié à un `clientId` dans les claims. Le code MDS-XXXX devient au pire un code d'invitation à usage unique.
- Règles Firestore par rôle : lecture `clients` réservée à Patron ; un Pro ne lit que son propre client et ses propres commandes ; `products` lisible par les connectés seulement.
- Middleware Next ou vérification serveur sur les routes sensibles.

### 1.3 Bugs fonctionnels confirmés par le code

| Fichier | Bug | Effet utilisateur |
|---|---|---|
| `OrderCard.tsx:480` | Le bouton "Sauvegarder" de la note appelle `handleNameSave` au lieu de `handleNoteSave` | Les notes de commande ne sont jamais enregistrées depuis la carte |
| `ManagementTabs.tsx:125` | `Inventory` reçoit `onUpdateLocation` mais attend `onUpdateProductDetails` | Clic "Sauvegarder" dans l'inventaire : `TypeError`, rien n'est sauvé |
| `OrderList.tsx:346` | `onAddProduct={() => {}}` | "Créer un nouveau produit" depuis un code-barres inconnu dans une commande ne fait rien et laisse le formulaire ouvert |
| `prepare/page.tsx:601-614` | `setEditingItem(itemInOrder)` avec un item sans `product`, et le rendu exige `editingItem.product` | Scanner un produit en quantité > 1, au kilo ou en rupture n'ouvre aucune fenêtre |
| `Dashboard.tsx:1017` | `name = ...` au lieu de `orderName = ...` | Les paniers Caucri créés depuis la liste produits ne sont jamais nommés |
| `Dashboard.tsx:901-914` | "Annuler la réception" dit réajuster le stock mais ne fait que repasser le statut en "En attente" | Revalider la réception compte le stock deux fois |
| `Dashboard.tsx:421-430` | Les catégories sont des clés étrangères **par nom**. Renommer la sous-catégorie "Autres" d'un rayon renomme les produits "Autres" de tous les rayons | Corruption silencieuse des catégories |
| `ProductList.tsx:755-782` | La vue Catégorie n'affiche que les sous-catégories ayant des produits | Un produit avec catégorie mais sans sous-catégorie est invisible hors recherche |
| `Dashboard.tsx:553-571` | La purge supprime les commandes livrées de plus de 14 jours | Les vues "Top ventes" et "Inactifs" perdent leur historique ; aucune analyse possible |
| `Dashboard.tsx:366` et `prepare/page.tsx:655` | `Math.max(0, stock - qty)` | Les écarts négatifs sont masqués au lieu d'être signalés |
| `types.ts` statuts `Alerte` et `Vérifié` | Jamais assignés nulle part | Le badge rouge "Alertes" de la liste produits ne peut jamais s'allumer |
| `pro/cart/page.tsx:143` | `requestedDeliveryDate` est enregistrée mais jamais affichée côté Patron | Le client demande une date, personne ne la voit |
| `orders/{id}/events` et `preparedItems` | Écrits mais jamais lus, jamais nettoyés | Données orphelines |

### 1.4 Erreurs invisibles

`Dashboard.tsx` : ajout/modification/suppression de produit, commandes, réceptions, alertes, tout est en `try/catch { console.error }`. Aucun toast de succès ni d'échec. Avec le quota dépassé, l'utilisateur "sauvegarde" et perd son travail sans le savoir.

À faire : un helper `runAction(label, fn)` qui gère loading, toast succès, toast erreur avec message lisible, et un `error.tsx` + `global-error.tsx` Next. Afficher un bandeau "Connexion perdue / quota dépassé" en écoutant les erreurs des listeners.

### 1.5 Build et typage

`next.config.ts` : `typescript.ignoreBuildErrors` et `eslint.ignoreDuringBuilds` sont à `true`. `tsc --noEmit` renvoie 31 erreurs (voir §1.3 pour celles qui sont de vrais bugs). `next build` réussit, mais uniquement parce que la validation est désactivée (« Skipping validation of types », « Skipping linting »).

Poids au premier chargement : `/` 403 kB, `/billing` 420 kB, `/pro/orders` 368 kB. Pour une app métier, viser moins de 200 kB (voir §5).

---

## 2. Fonctionnalités : manques et incohérences

### 2.1 Ce qui manque pour une app "pro"

- **Écran d'accueil opérationnel** : aujourd'hui on atterrit sur la liste produits. Il faut un tableau de bord "À traiter" : commandes en attente de validation, commandes validées à préparer, réceptions à préparer, DLC < 7 jours, ruptures, commandes pro reçues, alertes ouvertes. Chaque tuile cliquable mène à la liste filtrée.
- **Comptes utilisateurs nommés** au lieu de 4 rôles partagés. Sans ça, l'historique "Par Magasin" ne dit pas qui a fait quoi.
- **Journal des mouvements de stock structuré** (type, quantité avant/après, référence commande/réception, utilisateur, date) au lieu d'un texte libre dans `history`. C'est la base de toute traçabilité et de tout rapport.
- **Notifications** : push ou email quand une commande est validée/livrée, quand un Pro passe commande, quand un stock passe sous le seuil. Le blueprint le promettait, rien n'est implémenté.
- **Rapports** : chiffre d'affaires par période et par client, marges réalisées, valeur du stock (il n'y a que le PDF d'inventaire), achats par fournisseur, rotation produit. Et un export CSV/Excel partout (produits, commandes, documents).
- **Archivage** au lieu de purge : les commandes livrées passent en "Archivé" et sortent des listes actives, mais restent interrogeables.
- **Paramètres** : raison sociale, adresse, RCS, SIRET, TVA intracom, logo (aujourd'hui "SAS LANA" est codé en dur à 4 endroits), taux de TVA (5,5 % et 20 % seulement, le 10 % n'existe pas), seuil de rupture (5 en dur), horizon DLC (30 j), délai de purge (14 j).
- **Import / export produits** CSV, édition en masse (prix, fournisseur, rayon), duplication de produit.
- **Recherche globale** (Ctrl+K) produits / commandes / clients ; `cmdk` est déjà installé et inutilisé.
- **Corbeille / annulation** : suppression douce des produits et documents avec restauration.
- **Bon de commande fournisseur** : les "Demandes" fournisseur existent mais il n'y a pas de PDF ni d'email à envoyer au fournisseur.
- **Stock magasin / réserve** : les champs existent (`stockMagasin`, `stockReserve`) mais seules les alertes les remplissent ; le formulaire produit et la réception les ignorent. Soit on gère vraiment deux emplacements, soit on retire les champs.
- **Mode hors ligne / PWA** pour la préparation et la réception en entrepôt (scan sans réseau, synchro ensuite).
- **Étiquettes** : code-barres générés en CODE128 alors que les EAN produits sont des EAN-13. Les douchettes lisent les deux, mais une étiquette rayon standard doit être en EAN-13.

### 2.2 Portail Pro

- Le Pro ne voit pas le détail de ses commandes (seulement un PDF), pas le statut en temps réel expliqué, pas de "recommander", pas de favoris, pas de téléchargement de factures.
- Le panier est dupliqué (popover + page `/pro/cart`) avec deux implémentations du même calcul.
- Le message "Vous recevrez un devis prochainement" n'a pas de suite dans l'app.
- Pas de minimum de commande, pas de créneau de livraison, pas de validation de devis par le client.

### 2.3 Facturation (`/billing`)

- Numéro de facture saisi à la main dans "Nom" : pas de séquence continue, ce qui est une obligation légale en France.
- Mentions obligatoires absentes : SIRET, TVA intracommunautaire, conditions et date de paiement, pénalités de retard, indemnité forfaitaire 40 €.
- Une facture "Finalisée" reste modifiable et supprimable. Elle doit devenir immuable, et toute correction passer par un avoir.
- Les 3 brouillons (Devis / Facture / BL) ne vivent qu'en mémoire : un rechargement perd tout.
- Les prix s'affichent à 3 décimales dans l'interface (`toFixed(3)`), inhabituel pour une facture.
- Le PDF n'a ni logo, ni pied de page légal, ni numérotation des pages.

---

## 3. UX et ergonomie, écran par écran

### 3.1 Navigation générale

- Pas de shell d'application : le tableau de bord a son header, `/billing` un autre, `/pro` un troisième. `Sidebar.tsx` et `Header.tsx` existent mais ne sont pas utilisés.
- `/pricing` n'est atteignable que par un lien dans la liste des clients ; `/billing` et `/pro/orders` seulement depuis le menu utilisateur.
- Les boutons "retour" renvoient vers `/` et perdent l'onglet actif (sauf la page de préparation qui passe `?tab=`).
- Aucun fil d'Ariane, aucun titre de page dans l'onglet navigateur autre que le nom du site.

Recommandation : sidebar fixe (Accueil, Produits, Commandes, Réceptions, Pro, Facturation, Clients, Paramètres), header avec recherche globale + avatar, URL par écran (`/products`, `/orders?status=...`) au lieu d'onglets internes, breadcrumbs.

### 3.2 Login

- Pas de `<form>` : la touche Entrée ne soumet pas.
- Message d'erreur générique, pas d'afficher/masquer le mot de passe.
- Le choix "Accès Professionnel" devrait être un onglet visible, pas un lien en bas.
- Après connexion : page blanche puis spinner plein écran pendant tout le chargement, sans indication de progression.

### 3.3 Liste produits

- Les 4 cartes KPI sont **sous** la liste, après potentiellement des centaines de lignes. À remonter en haut, ou à déplacer sur l'accueil.
- Recherche à 3 caractères minimum : frustrant pour "Riz", "Thé", "Sel". Passer à 2, ou indexer dès 1 caractère avec debounce.
- Accordéon catégorie → sous-catégorie → produit : trois clics pour voir un produit. Proposer une vue tableau dense avec colonnes triables (nom, stock, DLC, PA, PV, marge, fournisseur) et des filtres en chips, l'accordéon restant une option.
- Mode "suppression" global (bouton poubelle rouge qui transforme tous les boutons) est déroutant ; une action "Supprimer" dans le menu de chaque ligne suffit.
- Badges en `text-[9px]` et `text-[10px]` : illisibles sur mobile.
- Le dialogue "Gérer" (stock / emplacement / DLC) et le formulaire complet font doublon pour Patron.

### 3.4 Création de commande (`OrderRequestForm`)

- Modale plein écran qui ouvre une seconde modale (sélecteur catégorie/rayon) qui ouvre une AlertDialog de confirmation, plus la fiche produit en zoom, plus le formulaire produit. Jusqu'à 4 couches.
- Les boutons "Mettre en attente" (enregistre en statut **Panier**) et "Terminer" (enregistre en **En attente**) ne correspondent pas aux noms des onglets. Renommer : "Enregistrer le panier" / "Envoyer pour validation".
- "Voir la liste" ouvre encore une modale pour voir ce qu'on a déjà sous les yeux sur desktop.
- Mobile : la liste des produits sélectionnés n'est pas visible pendant la recherche.

Recommandation : page dédiée `/orders/new` en deux colonnes (recherche à gauche, panier à droite, sticky), ajout en un clic, quantités éditables en ligne, pas de confirmation à l'envoi mais un toast "Commande envoyée · Annuler".

### 3.5 Commandes

- Carte par commande avec 3 produits et "... et N autres" : il faut ouvrir pour voir. Une ligne de tableau avec total, nombre d'articles, demandeur, date, statut, et un panneau latéral au clic serait plus efficace.
- Les couleurs de statut diffèrent entre `OrderCard` (Validé = vert) et `pro/orders` (Validé = bleu, Livré = vert).
- L'export PDF demande "Bon de commande ou Bon de livraison ?" puis client, puis aperçu, puis confirmation : 4 étapes pour un PDF.
- "Forcer la validation" et "Forcer la livraison" sont des actions dangereuses sans justification demandée ni trace.

### 3.6 Préparation (`/orders/[id]/prepare`)

- Champ de scan de 112 px de large, caché à droite du header. Il doit être la zone principale, pleine largeur, avec le dernier produit scanné affiché en grand.
- Le focus forcé toutes les 300 ms via `setInterval` + `document.querySelector` casse la saisie dans tout autre champ dès qu'on désactive le mode scan trop tard.
- "Livrer" n'affiche aucun récapitulatif des lignes partielles avant de valider.
- Pas de son ni de vibration au scan réussi/raté (important en entrepôt).
- Boutons de 32 px (`h-8 w-8`) sur mobile : viser 44 px minimum.

### 3.7 Réceptions

- Six statuts dont deux inutilisés. Le cycle Demande → En attente → Préparation → Validé n'est expliqué nulle part ; ajouter une frise de progression sur chaque carte.
- La validation déclenche automatiquement le téléchargement d'un PDF de prix sans prévenir.
- Le sélecteur de produits ouvre un dialogue par produit (`ReceptionItemDialog`) : pour une réception de 60 lignes, c'est 60 modales. Prévoir une saisie en tableau (quantité, PA, PV, DLC, emplacement en ligne).

### 3.8 Gestion (`ManagementTabs`)

- 9 onglets représentés par une icône seule, sans libellé ni tooltip. Personne ne devine que "Building" = rayons.
- Le mode suppression est partagé entre catégories, fournisseurs et rayons : l'activer dans un onglet l'active partout.
- L'inventaire garde les cases "fait" en mémoire locale : impossible de faire un inventaire sur deux jours ou à deux personnes, alors que la préparation, elle, persiste en Firestore.

### 3.9 Généralités

- `toUpperCase()` appliqué 137 fois : l'interface crie, la lisibilité baisse, et les noms sont modifiés dans les données (notes, noms de clients). Garder la casse saisie et utiliser `text-transform` en CSS si une capitale est voulue sur les titres.
- Confirmation AlertDialog sur presque chaque action, même réversible (valider une sélection, générer un PDF). Garder les confirmations pour l'irréversible (suppression, livraison), utiliser des toasts avec "Annuler" pour le reste.
- Aucun squelette de chargement : spinner plein écran qui bloque tout, même quand seules les catégories manquent.
- Aucune gestion de l'état "vide" engageante (première utilisation, pas de produit, pas de commande).

---

## 4. Design et UI

- Le thème est le shadcn par défaut (bleu `221 83% 53%`), alors que `docs/blueprint.md` définit une identité olive / crème / moutarde. Choisir et appliquer une palette, un logo, une favicon dédiée.
- Dark mode : variables CSS définies mais aucun toggle, et des couleurs en dur (`bg-white`, `bg-gray-50`, `text-black`, `bg-amber-50`, `bg-green-100`) qui casseront le mode sombre.
- Hiérarchie typographique faible : titres `text-3xl` du même poids que les titres de carte, cartes dans des cartes (`/billing`), bordures partout.
- Police PT Sans chargée via `<link>` Google Fonts (bloquante, layout shift). Utiliser `next/font` avec `display: swap`, ou une police système.
- Icônes Lucide cohérentes, mais sémantique floue : `Archive` pour "gérer le stock", `Plus` pour "éditer" dans la préparation de réception, `Send` pour "ajouter au panier".
- Couleurs de statut non centralisées (définies 3 fois différemment). Créer un composant `StatusBadge` unique avec une table statut → couleur → icône → libellé.
- Densité : les cartes produit prennent 80 px de haut pour une ligne d'information. Un tableau dense (40 px) double la visibilité sur un écran d'entrepôt.
- Accessibilité : 4 `aria-label` seulement hors composants ui ; boutons icône sans nom accessible ; `maximum-scale=1.0` dans le viewport empêche le zoom (à retirer) ; statuts transmis uniquement par la couleur ; contrastes faibles sur `text-muted-foreground` en 9 px.

---

## 5. Performance et optimisation

Au-delà du quota (§1.1) :

- `jspdf`, `jspdf-autotable`, `jsbarcode` sont importés statiquement dans `Dashboard`, `OrderList`, `OrderCard`, `ReceptionList`, `billing`, `HistoryViewer`. On les voit chargés **dès la page de login** dans le réseau. Les charger dynamiquement au clic "PDF" (`await import('jspdf')`). C'est la première cause des 403 kB.
- `@zxing/library` (12 Mo de package) est déjà en `dynamic()`, bien.
- `ProductList.tsx` : `products.find()` dans des boucles (`topProducts`, `getProductsForSubCategory` appelé par sous-catégorie) → O(n²). Construire une `Map` par id et un regroupement par catégorie une seule fois.
- `categoryView`/`supplierView` sont des `useMemo` dont les dépendances incluent `quickAddState` : chaque frappe dans le champ quantité reconstruit tout l'accordéon. Isoler la ligne produit dans un composant mémoïsé.
- `Dashboard` passe une vingtaine de callbacks à chaque liste ; chaque changement de `products` recrée `handleUpdateProduct`, `handleUpdateStock`, etc. (dépendance `products`) et invalide tous les `React.memo`. Lire `products` via une ref ou un store au lieu de la closure.
- Aucune virtualisation : la recherche limite à 80 résultats, mais la vue catégorie rend tout. Utiliser `@tanstack/react-virtual` pour les listes > 100.
- `next/image` avec des `data:` URL : pas d'optimisation possible ; après migration vers Storage, servir des miniatures WebP.
- Dépendances inutilisées : `recharts`, `embla-carousel-react`, `patch-package`, et tout `genkit` / `dotenv` déclarés dans `src/package.json` (fichier en double avec le `package.json` racine, à supprimer). `src/ai/dev.ts` est mort.
- Pas de `loading.tsx`, pas de `Suspense`, pas de streaming : tout est client-side, le premier rendu est une page blanche puis un spinner.
- Fonts : préconnect présent mais bloquant ; passer à `next/font/google`.

---

## 6. Qualité de code et maintenabilité

- Fichiers géants : `billing/page.tsx` 1 928 lignes, `Dashboard.tsx` 1 295, `ProductList.tsx` 1 286, `OrderRequestForm.tsx` 1 174, `prepare/page.tsx` 939, `ProductForm.tsx` 928. Découper par responsabilité (data hooks, composants de présentation, générateurs PDF).
- `Dashboard.tsx` est à la fois le store, la couche d'accès Firestore, la logique métier (stock, marges, alertes) et le layout. Extraire `src/lib/firestore/*.ts` (repositories) et `src/hooks/useProducts.ts`, `useOrders.ts`, etc.
- Duplications : `productHasBarcode` écrit 9 fois ; `MultiSupplierDialog` existe en deux copies identiques (`management/` et `products/`) ; `AssignBarcodeDialog` existe en composant et en copie inline dans `OrderRequestForm` ; l'en-tête PDF "SAS LANA" est copié 4 fois ; le calcul des totaux HT/TTC/TVA est réécrit 6 fois (OrderCard, pro/page, pro/cart, pro/orders, billing ×2). Un module `lib/pricing.ts` et `lib/pdf/*.ts`.
- 51 `as any`, types `any[]` pour `categories` et `rayons` dans `Inventory`, `(product as any).barcode` partout pour les champs dépréciés : faire tourner la migration (MaintenanceTab) puis supprimer le code de compatibilité.
- Code mort : `Header.tsx`, `Sidebar.tsx`, `ProductCard.tsx`, `mock-data.ts`, `renderActiveComponent` dans `ManagementTabs`, `handleMarginCalculation` vide dans `OrderCard`, `scannedProductToShow` jamais assigné.
- Nettoyage `undefined` avant écriture Firestore copié-collé 12 fois : utiliser `ignoreUndefinedProperties: true` dans `initializeFirestore`.
- Aucun test (0 fichier). Commencer par `utils.ts` (`getPriceHT`, `calculateMargin`, `calculatePalletDistribution`) et la logique de décrément de stock.
- Pas de CI : ajouter `typecheck`, `lint`, tests sur chaque PR, et retirer `ignoreBuildErrors`.
- Secrets : `.env` est ignoré, bon. La clé Firebase web dans `firebase.ts` est publique par nature, mais les restrictions de clé API (referrers) doivent être activées dans la console Google Cloud.
- Messages de commit "47", "1" : adopter des messages descriptifs.

---

## 7. Plan proposé

### Phase 1 – Stabiliser (1 à 2 semaines)
1. Cache persistant Firestore, requêtes limitées, photos vers Storage, store unique de données.
2. Firebase Auth + règles par rôle, suppression de la lecture `clients` pré-login.
3. Correction des 13 bugs du §1.3, retrait de `ignoreBuildErrors`.
4. Toasts succès/erreur systématiques, `error.tsx`, bandeau hors ligne / quota.
5. Chargement dynamique de jsPDF/jsbarcode, suppression des dépendances et fichiers morts.

### Phase 2 – Rendre pratique (2 à 3 semaines)
6. Shell d'app (sidebar, header, routes par écran) et écran d'accueil "À traiter".
7. Vue tableau produits avec tri/filtres/virtualisation, KPI en haut, recherche dès 2 caractères.
8. Page commande en deux colonnes, réception en tableau, préparation "scan first" plein écran avec retour sonore.
9. `StatusBadge` unique, frise de statut, moins de modales et de confirmations, undo par toast.
10. Comptes utilisateurs nommés et journal de mouvements de stock structuré.

### Phase 3 – Professionnaliser (3 à 4 semaines)
11. Facturation conforme (séquence, mentions, immuabilité, avoirs), paramètres société.
12. Notifications (email via Cloud Functions, push web), portail Pro enrichi (suivi, recommande, factures).
13. Rapports et exports, archivage au lieu de purge.
14. PWA hors ligne pour l'entrepôt, étiquettes EAN-13.
15. Design system (palette, typographie `next/font`, dark mode réel, accessibilité), tests et CI.
