# Projet Pointage RH — Documentation technique

> Document de référence pour développeurs et agents IA. Dernière mise à jour du contenu : **2026-10-21**.

---

## 1. Contexte et objectifs

| Élément | Description |
|---------|-------------|
| **Nom produit** | Pointage RH — système de gestion des présences |
| **Objectif** | Permettre le pointage des employés (WhatsApp + géolocalisation), la gestion RH sur un dashboard web (Next.js), et le suivi des permissions, missions et heures supplémentaires. |
| **Utilisateurs cibles** | Employés (WhatsApp + page `/geoloc`), RH / Admin / DG (dashboard authentifié Supabase). |
| **Structures métier** | `SCPB`, `AFREXIA` (enum Prisma `Structure`). |
| **Stack** | Next.js (App Router), Prisma, PostgreSQL (Supabase), Supabase Auth, API WhatsApp Cloud (Meta), déploiement type Vercel. |

---

## 2. Modules de l’application

| Module | Route UI / API | Rôle |
|--------|----------------|------|
| **Dashboard** | `/`, `GET /api/dashboard` | KPIs, résumés, liens vers autres modules. |
| **Employés** | `/employees`, `/employees/[id]`, `GET/POST /api/employees`, `GET/PUT/DELETE /api/employees/[id]` | CRUD employés, matricule, site, WhatsApp, fiche + remarques RH. |
| **Pointages** | `/attendance`, `GET /api/attendance`, `GET /api/attendance/day`, `GET /api/attendance/history` | Consultation / filtres des enregistrements de présence. |
| **Permissions** | `/leaves`, `GET/POST /api/leaves`, `GET/PUT/DELETE /api/leaves/[id]` | Demandes d’absence courte (`LeaveRequest`) — **pas un module « congés longs » séparé** ; l’UI parle de « Permissions ». |
| **Missions** | `/missions`, `GET/POST /api/missions`, `GET/PUT/DELETE /api/missions/[id]` | Ordres de mission, structures origine/accueil, jours effectués. |
| **Heures supplémentaires** | `/overtime`, `GET /api/overtime`, `PUT /api/overtime/[id]` | Validation / refus par la RH, motif, plafonds métiers côté pointage. |
| **Rapports** | `/reports`, `GET /api/reports` | Rapport agrégé présences / stats (nécessite `dateFrom` + `dateTo`). |
| **Paramètres** | `/settings`, `GET/PATCH /api/settings` | Configuration applicative. |
| **Politique de confidentialité** | `/privacy` | Page publique (hors login). |

**Pages publiques annexes** : `/login`, `/onboarding`, `/geoloc` (soumission position après lien WhatsApp), `/qr-chatbot`.

---

## 3. Workflow complet

### 3.1 Vue d’ensemble (texte)

```
Employé ──► WhatsApp (message / boutons) ──► Meta Webhook ──► POST /api/webhooks/whatsapp
                                                              │
                                                              ├─► parseIntent (menu 1–11, mots-clés)
                                                              ├─► pendingActions (CHECK_IN / CHECK_OUT) + lien géoloc
                                                              │
Employé ──► Clic lien ──► /geoloc?phone=...&action=... ──► navigateur récupère GPS ──► POST /api/geoloc
                                                              │
                                                              ├─► processCheckIn / processCheckOut (attendance-engine)
                                                              ├─► Prisma ──► PostgreSQL (Supabase)
                                                              └─► sendWhatsAppMessage (récap + demande motif si besoin)

RH ──► Navigateur ──► Supabase Auth ──► Dashboard Next.js ──► fetch /api/* ──► Prisma ──► PostgreSQL
```

### 3.2 Bot WhatsApp — séquence type

1. L’employé envoie un message texte (`1`–`15`, « arrivé », « départ », etc.) ou touche un bouton / une ligne du menu (annexe B). « Bonjour » ou un message non compris affiche les boutons **Pointer mon arrivée · Pointer mon départ · Plus d’options**, avec l’état du jour ; « menu », « aide » ou le bouton **Plus d’options** affiche la **liste** regroupée.
2. Pour pointage : le serveur enregistre une intention dans `pendingActions` (clé = téléphone normalisé) et envoie un **lien** vers `/geoloc` avec `phone` + `action` (`CHECK_IN` | `CHECK_OUT`).
3. Les **positions envoyées comme message « location » WhatsApp** sont **refusées** (anti-fraude) : l’employé doit utiliser le lien et « Récupérer ma position maintenant ».
4. `POST /api/geoloc` valide le corps (`phone`, `lat`, `lng`, `action`, `comment?`), retrouve l’employé, appelle `processCheckIn` ou `processCheckOut`, renvoie une réponse JSON et **envoie le message WhatsApp** de retour.
5. Si heures sup > 0 sans `comment` au checkout : message demandant un **motif en texte libre** ; le prochain message texte peut être enregistré comme `overtimeReason` (voir logique §6 et §11).

### 3.3 Crons (API)

| Route | Usage typique |
|-------|----------------|
| `POST /api/cron/auto-checkout` | Départs automatiques à l’heure de fin de planning. |
| `POST /api/cron/checkout-reminder` | Rappel départ, entre 18 h 00 et 18 h 59 (`0 17 * * 1-5`) : arrivée pointée, départ non pointé, fin de journée du site + 15 min passée. |
| `POST /api/cron/pause-start-reminder` | Rappel début de pause, entre 12 h 00 et 12 h 59 (`0 11 * * 1-5`) : arrivé, pas de pause commencée. |
| `POST /api/cron/pause-end-reminder` | Premier rappel de fin de pause, entre 13 h 00 et 13 h 59 (`0 12 * * 1-5`) : pause commencée depuis plus de 60 min, retour non pointé. |
| `POST /api/cron/pause-return-reminder` | Relance retour de pause, entre 14 h 00 et 14 h 59 (`0 13 * * 1-5`) : mêmes conditions, toujours pas de retour. |
| `POST /api/cron/mark-absent` | Marquage absences. |
| `POST /api/cron/overtime-reminder` | Rappel RH sur heures sup en attente. |
| `POST /api/cron/weekly-summary` | Résumé hebdo (WhatsApp / logique métier associée). |
| `GET /api/cron/internships` | Chaque jour vers 6 h à Douala (`0 5 * * *`) : sortie automatique des stagiaires le lendemain de la fin du stage, rappel WhatsApp aux RH 7 jours avant (une fois). Voir §14. |

*(Sécuriser ces routes par secret header / Vercel Cron selon configuration projet.)*

- **Plan Vercel Hobby** : chaque cron part **une fois par jour, dans l'heure** prévue, pas à la minute près. Exemple : `0 11 * * *` part entre 11 h 00 et 11 h 59 UTC, soit entre 12 h 00 et 12 h 59 à Douala.
  - Les crons sont donc programmés à l'heure pile (minute 0).
  - Les rappels vérifient toute l'heure locale avec `inCronHour()` (`src/lib/cron-window.ts`), plus 30 min de marge si l'appel arrive en retard. Une fenêtre plus courte ferait sauter le rappel certains jours.
  - Les rappels aux employés passent par `sendWhatsAppToEmployee()`, qui envoie à tous leurs numéros.
  - L'annonce unique du nouveau menu (2026-10-23) a été retirée après envoi.
- **Messages WhatsApp envoyés par les crons** : sans modèle approuvé par Meta, un message n'arrive que si l'employé a écrit au bot dans les **24 h** précédentes. Sinon, l'envoi échoue (erreur Meta `131047`, visible dans les logs).

---

## 4. Architecture technique et diagrammes

### 4.1 Couches

| Couche | Technologie |
|--------|-------------|
| Front dashboard | React (Next.js App Router), composants client (`"use client"`) |
| Auth | Supabase SSR (`@supabase/ssr`), middleware `updateSession` |
| API | Route Handlers Next.js (`src/app/api/**/route.ts`) |
| Persistance | Prisma Client → PostgreSQL |
| Temps / fuseau | Variables type `APP_TIMEZONE` dans `attendance-engine` (à vérifier dans le fichier) |

### 4.2 Schéma logique (ASCII)

```
┌─────────────┐     ┌──────────────┐     ┌─────────────────┐
│  Supabase   │     │   Next.js    │     │   PostgreSQL    │
│    Auth     │────►│  Middleware  │────►│  (Prisma)       │
└─────────────┘     │  + API       │     │  users,         │
                    │  Routes      │     │  employees,     │
┌─────────────┐     └──────┬───────┘     │  attendance_*   │
│ Meta / WA   │────────────┘             │  leave_*, etc.  │
└─────────────┘                          └─────────────────┘
```

### 4.3 Fichiers critiques (référence rapide)

| Fichier | Rôle |
|---------|------|
| `src/lib/attendance-engine.ts` | Géofence, check-in/out, calcul heures sup, auto-checkout. |
| `src/app/api/webhooks/whatsapp/route.ts` | Webhook Meta, intents, saisie motif retard / départ anticipé / heures sup. |
| `src/lib/intent-parser.ts` | Parsing commandes WhatsApp + option `skipNumericMenuShortcuts`. |
| `src/lib/whatsapp.ts` | Envoi messages, boutons de réponse (`sendWhatsAppReplyButtons`), liste (`sendWhatsAppList`), demande de localisation (lien). |
| `src/lib/whatsapp-menu.ts` | Menu WhatsApp : état du jour, boutons, liste regroupée, correspondance bouton / ligne → intentions (annexe B). |
| `src/app/api/geoloc/route.ts` | Pointage effectif après capture GPS navigateur. |
| `src/lib/auth.ts` | `getSession`, `requireRole`. |
| `src/lib/supabase/middleware.ts` | Routes publiques vs protégées. |

---

## 5. Schéma de base de données

### 5.1 Modèle ER (résumé textuel)

- **User** (compte dashboard) 1—N **AuditLog**, 1—N **HrRemark** (en tant qu’auteur).
- **Employee** N—1 **Site** ; 1—N **AttendanceRecord**, **LeaveRequest**, **Mission**, **FraudAttempt**, **HrRemark**.
- **Site** 1—N **Schedule** (horaires site).
- **AttendanceRecord** : une ligne par `(employeeId, date)` unique.

### 5.2 Tables et champs principaux

| Table Prisma | Map SQL | Champs / notes clés |
|--------------|---------|---------------------|
| User | `users` | `supabase_auth_id`, `email`, `name`, `role` (ADMIN, HR, DG), `active` |
| Employee | `employees` | `matricule` unique, `structure`, `whatsapp_phone` unique nullable, `site_id` |
| Site | `sites` | `center_lat`, `center_lng`, `radius_m` |
| Schedule | `schedules` | `start_time`, `end_time`, `closure_time`, `late_grace_min` |
| AttendanceRecord | `attendance_records` | Pointages, `final_status`, heures sup, `overtime_status`, `overtime_reason` |
| LeaveRequest | `leave_requests` | Permissions ; `cancelled_at`, `cancelled_by` (soft cancel) |
| Mission | `missions` | `origin_structure`, `host_structure`, `days_completed`, annulation logique |
| FraudAttempt | `fraud_attempts` | Tentatives hors zone |
| Holiday | `holidays` | Jours fériés |
| HrRemark | `hr_remarks` | Remarques RH sur employé |
| AuditLog | `audit_logs` | Traçabilité actions (`before_json`, `after_json`) |

### 5.3 Enums principaux

```text
Role: ADMIN | HR | DG
FinalStatus: PRESENT | ABSENT | PERMISSION | MISSION
RequestStatus: PENDING | APPROVED | REJECTED
OvertimeStatus: PENDING | APPROVED | REJECTED
Structure: SCPB | AFREXIA
```

### 5.4 Extrait schéma Prisma (référence)

```prisma
model Employee {
  id        String   @id @default(cuid())
  matricule String   @unique
  structure Structure @default(SCPB)
  siteId    String?  @map("site_id")
  site      Site?    @relation(fields: [siteId], references: [id])
  // ...
  @@map("employees")
}

model AttendanceRecord {
  id              String   @id @default(cuid())
  employeeId      String   @map("employee_id")
  date            DateTime @db.Date
  checkInTime     DateTime? @map("check_in_time")
  checkOutTime    DateTime? @map("check_out_time")
  overtimeMinutes Int?     @default(0) @map("overtime_minutes")
  overtimeStatus  OvertimeStatus? @map("overtime_status")
  overtimeReason  String?  @map("overtime_reason")
  finalStatus     FinalStatus @default(PRESENT) @map("final_status")
  @@unique([employeeId, date])
  @@map("attendance_records")
}
```

---

## 6. Logique métier

### 6.1 Géofence

- Distance Haversine + rayon `Site.radiusM`.
- Hors zone : refus + enregistrement **FraudAttempt** (`distanceM` peut être -1 si pas de site).

### 6.2 Permission / mission active

- Filtre standard : `cancelledAt: null` (`src/lib/request-active.ts` → `activeRequestFilter`).
- Les demandes **approuvées** sur la période calendaire du jour peuvent forcer `finalStatus` **PERMISSION** ou **MISSION** (voir `hasApprovedLeaveOrMission` dans `attendance-engine`).

### 6.3 Heures supplémentaires au départ

| Cas | Règle |
|-----|--------|
| **Samedi et dimanche** | Travail volontaire : **pas de statut « retard »** à l’arrivée (on ne compare pas à `startTime` du planning). Au départ, **toute la durée** travaillée compte en heures sup (comme l’ancienne règle « samedi seul »), dans les limites de fenêtre / plafonds. |
| **Lun–Ven** | Heures sup = minutes entre **max**(`schedule.endTime`, fenêtre OT) et **min**(heure de départ, fin fenêtre). Fenêtre OT par défaut **18h30** → **21h00** (`OVERTIME_START_*`, `OVERTIME_END_HOUR`). |
| **Plafonds** | Variables d’environnement `MAX_WEEKLY_OVERTIME_MIN` (défaut 600), `MAX_MONTHLY_OVERTIME_MIN` (défaut 2400). |

### 6.4 Départ automatique

- `runAutoCheckout()` : pour les pointages du jour avec arrivée mais sans départ, clôture à l’heure de fin du planning avec `checkOutStatus: AUTO` et commentaire type « Départ auto – non déclaré ».

### 6.5 Validation RH des heures sup

- `PUT /api/overtime/[id]` : passage `APPROVED` / `REJECTED`, enregistrement validateur, règles métier (ex. lien mission approuvée selon implémentation actuelle du fichier).

### 6.6 Matricule employé (création)

- Génération automatique : préfixe `STRUCTURE-SERVICE-` + suffixe numérique **aléatoire** 4 chiffres, contrôle d’unicité en base (boucle + repli 6 chiffres si nécessaire). Voir `src/app/api/employees/route.ts`.

### 6.7 Pseudo-code : checkout avec heures sup

```ts
// Simplifié — voir processCheckOut dans attendance-engine.ts
const total = minutesBetween(checkInTime, now);
if (isSaturday) {
  overtime = minutesBetween(checkInTime, effectiveCheckoutForOvertime);
} else {
  const overtimeStart = max(scheduleEnd, otWindowStart);
  overtime = minutesBetween(overtimeStart, effectiveCheckoutForOvertime);
}
overtime = min(overtime, remainingWeek, remainingMonth);
await prisma.attendanceRecord.update({ data: { checkOutTime: now, overtimeMinutes: overtime, overtimeStatus: overtime > 0 ? "PENDING" : null } });
```

---

## 7. Instructions exports Excel / PDF

| Page | Comportement |
|------|----------------|
| **Permissions** (`/leaves`) | Export **Excel** côté client (dynamic `import("exceljs")`), données via `GET /api/leaves` paginée (100/lot) avec les **filtres** courants. Ne pas utiliser `GET /api/reports?type=leaves` (inexistant / erreur dates). |
| **Missions** (`/missions`) | Excel (+ récapitulatif paie) et PDF ; `fetchAllMissions` enchaîne les pages de 100. |
| **Rapports** (`/reports`) | S'ouvre sur le mois en cours ; export XLSX / PDF du rapport affiché. |
| **Employés** | Excel / PDF via `fetchAllEmployees` (`src/lib/fetch-all-employees.ts`, pages de 100) ; export des pointages des employés cochés. |
| **Heures sup** | Excel ; pagination par lots de 100. |

> **Règle** : toutes les API de liste plafonnent `limit` à **100**. Un export ou une liste déroulante qui demande `limit=1000` ou `10000` ne reçoit que 100 lignes : toujours paginer (voir `fetchAllEmployees`).

**Documents individuels** : demande d'autorisation d'absence (PDF navigateur + Word serveur `GET /api/leaves/[id]/document`) et ordre de mission (PDF et « Word simple » navigateur + modèle officiel Word serveur `GET /api/missions/[id]/document`). Le contenu est écrit une seule fois (`src/lib/documents/leave-request.ts`, `mission-order.ts`) puis rendu en PDF (`download.ts`) ou en Word (`render-docx.ts`, briques `docx-kit.ts`). Logo de la structure, bandeau si la demande est annulée, cadres de signature, pied de page avec date de génération et numéro de page.

**Mise en forme commune** :

| Format | Module | À utiliser pour |
|--------|--------|-----------------|
| PDF | `src/lib/pdf-kit.ts` | `createPdf()` (jamais `new jsPDF()` directement), `addPdfHeader()`, `PDF_TABLE` pour autoTable, `savePdf()` (ajoute le pied de page). |
| Excel | `src/lib/excel-format.ts` | `finishSheet(ws)` après l'ajout des lignes (en-tête coloré, ligne figée, filtre), `excelDay()` pour les dates, `excelDuration()` + `EXCEL_DURATION_FORMAT` pour les durées. |
| Textes | `src/lib/export-format.ts` | `fmtHoursFr()` (« 468,7 h »), `fmtPercentFr()` (« — » si sans objet), `fmtDayFr()` / `fmtDayLongFr()` pour les dates `@db.Date`, `fileDateStamp()` pour les noms de fichiers (jour de Douala). |

> **Règle PDF** : la police Helvetica de jsPDF ne connaît que le jeu WinAnsi. Un caractère hors de ce jeu (« → », espace fine de `toLocaleString`, émoji) fait sortir toute la ligne lettres espacées. `createPdf()` filtre ces caractères ; écrire « du … au … » plutôt qu'une flèche.
>
> **Règle Word serveur** : les logos sont lus dans `public/brand/` ; `outputFileTracingIncludes` (`next.config.ts`) les embarque dans les fonctions Vercel. Une nouvelle route qui lit ces fichiers doit y être ajoutée.

---

## 8. UX / UI et marque

### 8.1 Navigation (dashboard)

Source unique : `src/lib/navigation.ts` (`NAV_GROUPS`), lue par le menu latéral, le fil d'Ariane et les titres d'onglet.

| Groupe | Pages |
|--------|-------|
| Pilotage | Tableau de bord `/`, Rapports `/reports` |
| Présences | Pointages `/attendance`, Pauses `/breaks`, Heures sup `/overtime` |
| Demandes | Autorisations d'absence `/leaves`, Missions `/missions` |
| Administration | Employés `/employees`, Utilisateurs `/users` (ADMIN), Paramètres `/settings` |

Compteurs « à traiter » (heures sup, autorisations et missions en attente) : `GET /api/nav-counts`, partagés par `useNavCounts()` (`src/lib/use-nav-counts.ts`). Après une décision, appeler `refreshNavCounts()`.

### 8.2 Marque et couleurs

| Élément | Où |
|---------|----|
| Couleurs | `@theme` dans `src/app/globals.css` : `scpb-*` (olive #94a538, orange #f7ad21) et `afrexia-*` (vert forêt #24683c) relevées sur les logos ; `brand-*` (couleur commune de l'interface, bleu provisoire) ; `ink-*` (fonds sombres). |
| Logos des structures | `src/lib/brand.ts` (`STRUCTURE_BRANDS`) : `logo`, `logoOnDark`, `wordmark` (le logo contient-il le nom ?), `hex` (exports). Sans fichier, un monogramme coloré s'affiche. |
| Fichiers de logo | `public/brand/scpb.png` et `public/brand/afrexia.png` (recadrés, 240 px de haut), générés à partir des originaux fournis `logo.png` (SCPB) et `logo-dark.png` (AFREXIA). `public/brand/goldenbeans.png` (254 × 240) : emblème seul, recadré depuis l'original 1080 × 1080 (`goldenbeans-original.png`, non versionné). Le texte « GOLDEN BEANS » y serait illisible à 24–48 px de haut ou 11 mm, donc `wordmark: false` et le nom est écrit à côté. |
| Logos dans les PDF | `addPdfLogos(doc, structures)` (`src/lib/pdf-branding.ts`) : rapports, listes employés / missions, ordre de mission et demande d'autorisation (logo de la structure de l'employé). |
| Pictogramme de l'application | `src/components/brand/BrandMark.tsx`, favicon `src/app/icon.svg`, icône iOS `src/app/apple-icon.tsx`. |
| Couleurs des graphiques | `src/lib/chart-colors.ts`. |

**Remplacer un logo** : déposer le nouveau fichier dans `public/brand/` (PNG transparent recadré), mettre à jour son chemin dans `STRUCTURE_BRANDS` et, s'il change de proportions, `logoAspect` (largeur / hauteur, utilisé par les PDF et les documents Word). La couleur des en-têtes de tableaux des exports est `EXPORT_ACCENT_HEX` (même fichier). Écrans RH : les logos des structures de l'entreprise côte à côte (`CoBrand`). Pages employé : logo de la structure de l'employé (`PublicShell structure=…`).

### 8.3 Composants partagés (`src/components/ui/`)

`Button` / `ButtonLink`, `Card`, `Field` + `Input` / `Select` / `Textarea`, `Badge`, `StatusBadge` / `StructureBadge` (libellés dans `src/lib/status-labels.ts`), `StatTile`, `PageHeader`, `FilterBar`, `Table`, `Pagination`, `EmptyState` / `Skeleton`, `Modal` (Échap, focus, panneau latéral `variant="drawer"`), `useConfirm()` et `useToast()` (montés à la racine par `Providers`). **Ne plus utiliser `alert()` / `confirm()`.**

### 8.4 Patterns UX

- **Filtres dans l'adresse** (`useUrlFilters`, `src/lib/use-url-filters.ts`) sur Pointages, Employés, Autorisations, Missions, Heures sup, Pauses, Rapports, Paramètres : ils survivent au rechargement et se partagent par lien (ex. `/overtime?status=PENDING`).
- **Indicateurs cliquables** (`StatTile`) : filtrent la liste correspondante.
- **Décisions** (approuver, refuser, annuler, supprimer) : confirmation pour les actions destructrices, notification de résultat dans tous les cas.
- **Pages publiques** (`PublicShell`) : géoloc, formulaires WhatsApp, onboarding, QR code, confidentialité. La page `/geoloc` vérifie d'abord le lien via `GET /api/geoloc/context`, puis demande la position.
- **Employés** : création avec matricule auto ; suppression réservée **ADMIN** (transaction avec `SET LOCAL statement_timeout`) ; préférer « Enregistrer un départ ».
- **Services** (`src/lib/services.ts`) : la liste proposée = services par défaut (IT, QHSE, RH, DAF, RAF, ST) + services déjà utilisés par les employés **de l'entreprise** (`GET /api/employees` → `services`). « + Ajouter un service… » permet d'en saisir un nouveau ; il est enregistré avec l'employé, puis proposé à toute l'entreprise. À l'enregistrement, le serveur reprend l'écriture d'un service existant (« rh » → « RH », accents ignorés). Le matricule prend les 4 premières lettres du service (« Logistique » → `LOGI`).

---

## 9. Sécurité et authentification

| Sujet | Détail |
|-------|--------|
| **Auth utilisateurs RH** | Supabase ; session lue côté serveur ; API dashboard : 401 si non connecté (middleware). |
| **Supabase Auth injoignable** | `checkUser()` (`src/lib/supabase/check-user.ts`) distingue « pas de session valide » (aucun cookie, jeton refusé en 4xx, session absente) de « Supabase injoignable » (`fetch failed`, 502/503/504, autre 5xx, réponse illisible). Dans le second cas : **un seul nouvel essai** après 300 ms (pas de nouvel essai si le premier a déjà pris plus de 3 s), puis, si un cookie `sb-…-auth-token` est présent, **pas de déconnexion** : les pages continuent et le layout du tableau de bord affiche « Connexion au serveur interrompue » avec un bouton Réessayer ; les API répondent **503** (`Retry-After: 5`, message « Service de connexion momentanément injoignable… »). Sans cookie de session, redirection vers `/login` et 401 comme avant. Les cookies ne sont pas effacés. Page de connexion : si `/api/me` répond 503 ou ne répond pas juste après la connexion, message « Connexion au serveur interrompue… » sans déconnexion (le contrôle d'entreprise reste fait par le layout et `requireTenant()`). |
| **Rôles** | `requireRole([...])` / `requireTenant([...])` sur les routes API (ex. ADMIN seul pour suppression employé). Reste l'autorité : le middleware n'accorde jamais l'accès quand Supabase est injoignable, et `getSessionState()` / `getSession()` lèvent alors `AuthUnavailableError` au lieu de conclure à « anonyme ». Effets : écran « Connexion au serveur interrompue » si c'est le layout qui échoue, écran d'erreur du tableau de bord (`(dashboard)/error.tsx`) si c'est la page, **503** si c'est une route API : chaque `catch` commence par `if (error instanceof AuthUnavailableError) return authUnavailableResponse();` (même réponse que le middleware). Nouvelle route : ajouter cette ligne dans son `catch`. |
| **Cloisonnement des entreprises** | Voir §13 : `tenantDb(orgId)` sur toutes les requêtes du dashboard, compte valable uniquement sur l'adresse de son entreprise, liens publics refusés sur une autre adresse. |
| **Données employés** | Accès Prisma via `DATABASE_URL` serveur — ne pas exposer la clé service côté client. |
| **Webhook WhatsApp** | Route publique. GET : vérification de l'abonnement par Meta (`WHATSAPP_VERIFY_TOKEN`). POST : seuls les appels signés par Meta sont traités, en-tête `X-Hub-Signature-256` = HMAC SHA-256 du corps brut avec `WHATSAPP_APP_SECRET` (`verifyWebhookSignature`) ; sinon 401. L'URL déclarée chez Meta est `https://www.staf-track.com/api/webhooks/whatsapp` : le domaine sans `www` redirige (308) et Meta ne suit pas les redirections. |
| **RLS Supabase** | Migration `20260403120000_enable_rls_public_tables` : **RLS activée** sur les tables `public` listées (linter 0013). Pas de policies permissives : PostgREST `anon`/`authenticated` sans accès aux lignes par défaut ; Prisma (rôle propriétaire / privilégié) conserve l’accès. |
| **Politique confidentialité** | `/privacy` en route publique dans le middleware Supabase. |
| **Liens de pointage** | Signés HMAC, valables 15 min (`src/lib/geoloc-link.ts`). Le motif de retard (`LATE_REASON`) exige aussi la signature du lien d'arrivée. `GET /api/geoloc/context` ne renvoie prénom et structure qu'avec une signature valide. |

---

## 10. Fonctionnalités futures (piste SaaS RH)

| Idée | Description |
|------|-------------|
| Multi-tenant | **Fait** (§13) : `organizationId` sur toutes les tables, cloisonnement applicatif (`tenantDb`). Piste : RLS + policies par entreprise en défense supplémentaire, création d'entreprise sans déploiement (structures en table). |
| Congés longs | Module distinct des « permissions » courtes (soldes, types, workflows). |
| Self-service employé web | Portail sécurisé en plus du WhatsApp. |
| Facturation | Plans, limites utilisateurs / sites. |
| Audit renforcé | Export RGPD, anonymisation, rétention. |

---

## 11. Bugs identifiés et corrections

| Date | Bug | Correction |
|------|-----|------------|
| 2026-04 | **DELETE employé** en 500 (timeout ~10 s) | Transaction avec `SET LOCAL statement_timeout`, `timeout` / `maxWait` Prisma ; forme transaction adaptée selon évolutions. |
| 2026-04 | Export **Permissions** : JSON `dateFrom et dateTo sont requis` | L’export pointait vers `/api/reports` ; remplacé par export **ExcelJS** + agrégation `/api/leaves`. |
| 2026-04 | Pagination invisible (1 seule page) | Affichage permanent du résumé « X–Y sur Z » sur **Permissions** et **Missions** ; navigation si `totalPages > 1`. |
| 2026-04 | WhatsApp : répondre **« 2 »** pour motif heures sup lançait **Départ** | Conflit menu numérique (2 = départ) ; **motif en texte libre** + `parseIntent(..., { skipNumericMenuShortcuts })` tant qu’un `overtimeReason` est attendu. |
| 2026-04 | Linter Supabase **RLS disabled** | Migration SQL activation RLS sur tables `public` applicatives (+ `_prisma_migrations`). |
| 2026-04-11 | **Samedi** : pointage traité comme **retard** vs horaire de semaine | `isSaturdayOrSunday` : pas de `LATE` le week-end ; **dimanche** : pointage autorisé (avant : refus). Départ : dimanche = même logique heures sup que samedi. |
| 2026-10-21 | Motif de retard enregistrable sans lien signé (numéro seul) | `LATE_REASON` vérifie `exp`/`sig` du lien d'arrivée. |
| 2026-10-21 | Exports Employés / Missions / Heures sup et listes d'employés tronqués à 100 | Pagination par lots de 100 (`fetchAllEmployees`, boucles d'export). |
| 2026-10-21 | Compteurs Employés calculés sur la seule page affichée | `GET /api/employees` renvoie `stats` (actifs, inactifs, WhatsApp) sur toute la sélection. |
| 2026-10-21 | Fiche employé : samedis et jours avant embauche / après départ comptés comme absences | Jours ouvrés = lundi–vendredi hors fériés, bornés par l'embauche et le départ ; week-ends travaillés affichés. |
| 2026-10-22 | Coupure réseau vers Supabase Auth (`fetch failed`) traitée comme une déconnexion : renvoi vers `/login`, API en 401/500 | `checkUser()` : un nouvel essai, puis page conservée (écran « Réessayer ») ou API en 503 (middleware et `catch` des routes via `authUnavailableResponse()`) ; voir §9 « Supabase Auth injoignable ». |
| 2026-10-21 | Paramètres : fenêtre fermée comme « enregistré » même si l'API refusait | Réponse vérifiée, erreur affichée ; lecture seule pour le DG. |
| 2026-10-21 | Titre « Heures sup » absent de l'en-tête ; police Geist jamais appliquée ; date d'en-tête décalée entre 23 h et minuit | Navigation centralisée, `font-family` corrigée, date calculée au fuseau Douala côté navigateur. |
| 2026-10-21 | Pauses : jour par défaut en UTC (la veille entre minuit et 1 h) | Jour au fuseau Douala (`todayDate()`). |
| 2026-10-21 | Pagination limitée aux pages 1 à 5 (Employés) | Composant `Pagination` avec fenêtre autour de la page courante. |
| 2026-10-22 | Rapport PDF : période illisible (« Période : 1 oct. !' 21 oct. »), logos dans un ordre aléatoire, décimales à point (« 468.7h ») | Caractères filtrés par `createPdf()`, « du … au … », logos toujours SCPB puis AFREXIA, nombres au format français. |
| 2026-10-22 | Ponctualité à 100 % pour un employé sans aucune arrivée (rapport, fiche employé) | Taux `null` affiché « — » et classé en fin de tri. |
| 2026-10-22 | Ordre de mission (modèle officiel Word) : « Heure de départ / retour » écrasés dans une colonne d'un mot, lignes à remplir invisibles, signatures décalées | Grille de tableau fixe, lignes à remplir en bordure basse, case du transport cochée d'après la saisie, cadres de signature alignés, logo. |
| 2026-10-22 | Demande d'absence Word : police par défaut, titre sur deux lignes, statut « Approuvé » (≠ interface), demande annulée non signalée, date de création au jour UTC | Document commun PDF / Word (`src/lib/documents/`), libellés de `status-labels.ts`, bandeau « annulée », date au fuseau Douala. |
| 2026-10-22 | Exports Excel : dates et durées en texte, pas de ligne d'en-tête figée ni de filtre, « 0h00 » les jours d'absence ; noms de fichiers datés du jour UTC | `finishSheet()`, vraies dates et durées `[h]:mm`, cellules vides les jours non travaillés, `fileDateStamp()` / dates locales. |
| 2026-10-28 | iPhone : « Autorisez l'accès à votre position » affiché en boucle alors que la position est autorisée dans Safari ; consignes écrites pour Android (« Autorisations ») | Le réglage iOS « Service de localisation → Sites web Safari » bloque tous les sites. `src/lib/geoloc-help.ts` détecte le téléphone et affiche les étapes iPhone (Safari ou autre navigateur), Android ou ordinateur ; « Réessayer » recharge la page après un refus, seule façon pour Safari de redemander l'autorisation. |

---

## 12. Historique des modifications (changelog)

| Date | Section | Modification |
|------|---------|--------------|
| 2026-04-03 | Document entier | Création initiale de `Projet_Pointage_RH.md` : structure 1–12, workflow WhatsApp, schéma BDD, logique métier, sécurité, bugs connus, exports. |
| 2026-04-03 | §5, §9 | Référence migration RLS `20260403120000_enable_rls_public_tables`. |
| 2026-04-03 | §6, §11 | Matricule aléatoire ; timeouts suppression employé ; motif heures sup WhatsApp. |
| 2026-04-03 | §7, §8 | Export permissions Excel client ; pagination missions/permissions. |
| 2026-04-11 | §6, §11, dashboard | Week-end : pas de retard à l’arrivée ; pointage dimanche ; message dashboard week-end. |
| 2026-04-11 | §6, annexes env | Défaut heures sup semaine : début fenêtre **18h30** (au lieu de 18h00). Planning type seed : arrivée 8h, marge 30 min, fin 17h30. |
| 2026-10-22 | §9, §10, §13, annexe A | Multi-entreprise : table `organizations`, `organization_id` partout, `tenantDb`, sous-domaines (`goldenbeans.staf-track.com`), crons par entreprise, marque par entreprise, `pnpm org:create`, `pnpm tenant:check`. |
| 2026-10-21 | §7, §8, §9, §11 | Refonte UI/UX et marque : composants partagés, navigation groupée avec compteurs, filtres dans l'adresse, pages publiques `PublicShell`, `GET /api/nav-counts`, `GET /api/geoloc/context`, corrections listées au §11. |
| 2026-10-22 | §7, §8, §11 | Vérification du rendu de tous les documents générés : modules `pdf-kit`, `excel-format`, `export-format`, `src/lib/documents/` ; documents individuels refaits (logo, sections, signatures, pied de page) ; corrections listées au §11. |
| 2026-10-22 | §3.2, §4.3, annexe B | Menu WhatsApp allégé : boutons et liste regroupée en 9 entrées (au lieu de 15 lignes de texte) ; numéros 1 à 15 inchangés. Boutons fixes Arrivée · Départ · Plus d'options, avec l'état du jour (demande des utilisateurs). |
| 2026-10-22 | §8.4 | Fiche employé : « + Ajouter un service… » ; liste des services par entreprise (défauts + services déjà utilisés). |
| 2026-10-28 | §11 | Page de pointage : aide à l'autorisation de la position selon le téléphone (iPhone, Android, ordinateur). |
| 2026-10-29 | §3.3, §14 | Stagiaires : type d'employé et fiche de stage (migration `20261029120000_interns`), pas d'heures sup, fin automatique et rappel J-7, rubrique Stagiaires, attestation, récapitulatif des gratifications, filtres Type. |
| 2026-10-29 | §14 | Menu WhatsApp des stagiaires sans les entrées heures sup (6 et 8), réponse explicative s'ils les demandent. |
| 2026-11-16 | §9 | Webhook WhatsApp : signature Meta vérifiée (`X-Hub-Signature-256`), appels non signés refusés ; URL du webhook chez Meta passée sur `www.staf-track.com` (le bot ne recevait plus rien à cause de la redirection 308). |
| 2026-12-17 | §15 | Module Paie : espace Paie (dossiers, présences paie, calcul CNPS/IRPP/CAC/CFC/FNE/RAV/TDL, circuit RH → DAF → DG, bulletins PDF, états, archives), rôle `DAF`, champ `employees.clocks_in`, migration `20261217120000_payroll`, `pnpm payroll:init`, `pnpm test`. |
| 2026-12-28 | §15.7 | Paie : ordre de virement de SCPB (forme « Liste numérotée »), forme choisie par société |
| 2026-12-24 | §15.7 | Paie : ordre de virement des salaires en Word sur le papier à en-tête de la société (migration `20261224120000_payroll_transfer_orders`) |
| 2026-12-24 | §15 | Bulletin PDF : logo de la société agrandi et centré dans la case employeur, nom et coordonnées centrés dessous |
| 2026-12-24 | §15.4 | Paie : « Retenue diverse » saisie en montant (FCFA) ou en % du salaire de base (éléments du mois, « Modifier le bulletin », éléments fixes) |
| 2026-12-22 | §15.3 | Paie : étape « Validation DG » retirée (la DAF valide), suppression d'un bulletin, filigrane PROVISOIRE retiré, bouton « Changer de société » |
| 2026-12-22 | §15.3 | Paie : modifier ou supprimer un bulletin, reprendre ou supprimer une paie entamée pendant la validation ; supérieur hiérarchique en saisie libre (`payroll_profiles.manager_name`, migration `20261222120000_payroll_manager_name`) |
| 2026-11-10 | §3.3 | Rappels WhatsApp (pause début, fin et retour, départ) : fenêtres d'une heure adaptées au plan Vercel Hobby (`inCronHour`), crons à l'heure pile, envoi à tous les numéros de l'employé ; annonce du 23/10 retirée. |

## 13. Multi-entreprise

Plusieurs entreprises partagent la même application et la même base, chacune dans un espace cloisonné.

| Entreprise | Adresse | Structures |
|------------|---------|------------|
| `groupe` (par défaut) | `staf-track.com` (domaine de `APP_BASE_URL`) | SCPB, AFREXIA |
| `goldenbeans` | `goldenbeans.staf-track.com` | GOLDENBEANS |

### 13.1 Principe

- Table `organizations` (`slug`, `name`, `structures`) ; colonne `organization_id` sur toutes les tables métier.
- **L'adresse désigne l'entreprise** : sous-domaine → `slug` (`orgSlugFromHost`, `src/lib/tenant.ts`). Le domaine racine, `www`, `localhost` et les URL Vercel donnent l'entreprise par défaut (`DEFAULT_ORG_SLUG`, « groupe »). En local : `goldenbeans.localhost:3000`.
- **Un compte RH n'est valable que sur l'adresse de son entreprise** (`getSessionState` → `wrong-org`) : la connexion est refusée avec un message, le dashboard renvoie vers `/login?erreur=entreprise`. Les cookies de session sont propres à chaque sous-domaine.
- **Accès aux données** : toujours via `requireTenant(roles)` (routes) ou `tenantDb(orgId)` / `tenantScope(orgId)` (fonctions métier). `tenantDb` est une extension Prisma qui ajoute `organizationId` à chaque filtre et refuse toute écriture vers une autre entreprise (`TenantViolationError`). Les créations indiquent `organizationId` explicitement (vérifié par `tsc`).
- **Règle ESLint** : `@/lib/prisma` est interdit dans `src/app` et `src/components`, sauf pour les liens publics qui retrouvent d'abord l'employé sur toutes les entreprises (jeton signé, numéro WhatsApp).
- **Unicité** : matricule et numéro d'ordre de mission par entreprise ; numéros WhatsApp (employés et comptes RH) et e-mails des comptes uniques sur toute la base.
- **Liens publics** (GPS, formulaires) : construits avec `orgBaseUrl(org)` ; refusés s'ils sont ouverts sur l'adresse d'une autre entreprise (`orgForEmployeeRequest`).
- **WhatsApp** : un seul numéro pour toutes les entreprises ; l'employé est reconnu à son numéro, puis tout se fait dans son entreprise. Alertes RH : comptes RH / Admin / DG de l'entreprise ; les numéros `WHATSAPP_*_NOTIFY_PHONES` et `WHATSAPP_HR_PHONE` ne servent qu'au groupe.
- **Crons** : un passage par entreprise active (`forEachOrg`), mêmes horaires pour toutes.
- **Interface** : `OrgProvider` (layout racine) → `useOrg()` ; logos (`CoBrand`), listes de structures (`StructureOptions`), PDF. Les filtres « structure » n'apparaissent que si l'entreprise en a plusieurs.

### 13.2 Ajouter une entreprise

1. Ajouter sa structure à l'enum `Structure` (migration `ALTER TYPE "Structure" ADD VALUE …`), à `STRUCTURE_BRANDS` (`src/lib/brand.ts`), aux couleurs `@theme` (`globals.css`), à `Badge` / `STRUCTURE_TONE` (proportion du logo : `logoAspect`).
2. Déposer son logo dans `public/brand/<structure>.png` (PNG transparent recadré, ≥ 512 px de large ; variante `-dark` pour le menu si besoin).
3. Vercel : ajouter le domaine `<slug>.staf-track.com` ; DNS : `CNAME <slug> → cname.vercel-dns.com` ; Supabase Auth : ajouter `https://<slug>.staf-track.com/**` aux URL de redirection.
4. `pnpm org:create --slug <slug> --name "<Nom>" --structures <STRUCTURE> --admin-email … --admin-name "…"` : crée l'entreprise, recopie les jours fériés du groupe et le premier compte ADMIN (mot de passe saisi, masqué, dans le terminal).
5. L'administrateur de l'entreprise configure ses sites, horaires, employés et comptes RH depuis son espace.

### 13.3 Migrations

- `20261022120000_organizations` (étape 1/2) : compatible avec l'ancien code (valeur par défaut `org_groupe`, anciennes unicités conservées). Appliquée en production le 2026-10-22, **avant** le déploiement.
- `20261022130000_organizations_finalize` (étape 2/2) : retire les valeurs par défaut et les unicités globales ; clé du compteur d'ordres de mission `(organization_id, year)`. Appliquée en production le 2026-10-22, **après** le déploiement du code multi-entreprise (rangée jusque-là dans `prisma/after-deploy/` pour ne pas partir avec un `migrate deploy` trop tôt).
- **Appliquer une migration en production** : `prisma migrate deploy` avec `DATABASE_URL` = `DIRECT_URL` (connexion directe, port 5432 ; pas le pooler 6543). Le `.env` de travail peut viser une base locale : vérifier la ligne `Datasource "db"` affichée.
- **Historique `_prisma_migrations`** : jusqu'au 2026-10-22, les migrations de 2026-02 à 2026-06 étaient présentes en base sans être enregistrées. Elles ont été marquées appliquées (`migrate resolve --applied`) ; trois index ou clés manquants ont été créés en rejouant leurs migrations idempotentes. Ne jamais rejouer `20260528154100` ni `20260601140000` (mises à jour de données).
- Écarts connus base ↔ `schema.prisma` (`migrate diff`) : clé étrangère `public_submission_logs.employee_id` en `ON DELETE CASCADE` en base (le schéma dit `RESTRICT` : corriger le schéma) ; index unique partiel `users_whatsapp_phone_key` (`WHERE whatsapp_phone IS NOT NULL`, non représentable dans Prisma).
- Contrôle du cloisonnement sur une base locale : `pnpm tenant:check`.

---

## 14. Stagiaires

Un stagiaire est un **employé** de type `INTERN` (`employees.kind`) accompagné d'une **fiche de stage** (table `internships`, une par employé) : début, fin, école, filière, niveau, encadrant (un employé), gratification mensuelle (FCFA). Il pointe sur WhatsApp comme un employé (même lien, même géofence, mêmes horaires du site).

| Règle | Où |
|-------|----|
| Jamais d'heures sup (temps travaillé compté normalement) ; rappel de 18 h sans la partie heures sup | `processCheckOut` (`src/lib/attendance-engine.ts`), `cron/checkout-reminder-ot` |
| Pointage refusé avant le début / après la fin du stage ; aucune absence marquée hors stage | `processCheckIn`, `runMarkAbsent` |
| Fiche : absences comptées à partir du début du stage | `employees/[id]/page.tsx` |
| Rappel RH à J-7 (une fois, `end_reminder_sent_at`, remis à zéro si la fin change) et sortie automatique le lendemain de la fin (motif `INTERNSHIP_END` « Fin de stage ») | `src/lib/internship-lifecycle.ts`, `GET /api/cron/internships` |
| Matricule `STRUCTURE-STG-XXXX` | `POST /api/employees` |
| Menu WhatsApp sans « Mes heures sup » (liste, menus texte de secours) ; si le stagiaire tape *6* ou *8*, réponse « pas d'heures sup, voir Mes pointages » | `fullMenu`, `intentsFor` (`src/lib/whatsapp-menu.ts`), `withoutOvertimeLines` (`src/lib/intent-parser.ts`) |

**Écrans** : formulaire employé (type Employé / Stagiaire, section Stage), liste Employés (pastille, filtre « Type », indicateur), fiche (carte Stage), rubrique **Stagiaires** `/interns` (en cours, fin dans 7 jours, à venir, terminés, embauchés ; prolonger, terminer, embaucher), « Stages qui finissent cette semaine » dans le bloc À traiter, filtre « Type » des Rapports. API : `GET /api/interns`, `PATCH /api/interns/[id]` (`extend`, `end`, `hire`), `GET /api/interns/allowances?month=AAAA-MM`, `GET /api/interns/[id]/certificate` (`?format=json` pour le PDF, sinon Word).

**Documents** :
- *Attestation de stage* (PDF navigateur / Word serveur, `src/lib/documents/internship-certificate.ts`) : « a effectué » une fois le stage terminé, « effectue actuellement… (fin prévue le …) » avant ; présence = jours présents ou en mission sur les jours ouvrés.
- *Récapitulatif des gratifications* (Excel / PDF) : par stagiaire, jours ouvrés du stage dans le mois, présents, missions, autorisations, absences non justifiées (dont jours passés sans pointage). **Montant au prorata (indicatif)** = gratification × (jours ouvrés du stage dans le mois − absences non justifiées) ÷ jours ouvrés du mois. Mois en cours : provisoire. La RH fixe le montant final (`src/lib/internship-stats.ts`).

**Embaucher** : le stagiaire passe en `EMPLOYEE` (heures sup, plus de fin automatique) ; sa fiche de stage reste dans l'historique et l'attestation reste disponible.

> Le rappel RH part sur WhatsApp : sans modèle Meta approuvé, il n'arrive que si le destinataire a écrit au bot dans les 24 h (§3.3). Le compteur du menu et le bloc À traiter affichent de toute façon les stages qui finissent.

---

## 15. Paie

Espace **Paie** dans la même application (groupe de menu « Paie »), à partir du cahier des charges RH et paie SCPB · Afrexia (décembre 2026). Le pointage WhatsApp reste en place : la paie **lit** les pointages pour pré-remplir, elle ne les modifie jamais.

### 15.1 Activation et non-interférence

- **Par entreprise** : `organizations.payroll_enabled` (désactivé par défaut ; GoldenBeans reste désactivé). Activation : `pnpm payroll:init --slug groupe` (une fiche employeur par structure, préfixes `SCPB` / `AFR` / `GB`, rubriques et paramètres légaux « à valider » ; rien n'est écrasé si on relance).
- **Seul changement sur l'existant** : `employees.clocks_in` (« pointe sur WhatsApp », vrai par défaut). Un salarié créé depuis la paie est `clocks_in = false` : il n'est pas compté dans les statistiques de présence (tableau de bord, présences du jour, historique, pauses, rapports et liste des rapports filtrent `clocksIn: true`). `runMarkAbsent` ne touche déjà que les employés avec un numéro WhatsApp.
- **Tables** `payroll_*` et `payslips` : toutes avec `organization_id`, dans `TENANT_MODELS`, RLS activée ; contrôlées par `pnpm tenant:check`. Migration additive `20261217120000_payroll` (ajoute aussi la valeur `DAF` au rôle des comptes).
- **Rôle de compte `DAF`** (« DAF / Comptabilité ») : ne voit que l'espace Paie ; `/` le renvoie vers `/payroll`.

### 15.2 Profils et droits (`src/lib/payroll/rights.ts`)

Un profil paie **par compte et par structure** (`payroll_accesses`), attribué par un administrateur dans **Paie › Accès paie**. Sans profil, aucun salaire n'est visible, y compris pour un ADMIN (cahier §4).

| Action | Gestionnaire | Admin fonctionnel | DAF | DG | Lecture |
|--------|:-:|:-:|:-:|:-:|:-:|
| Consulter | ✔ | ✔ | ✔ | ✔ | ✔ |
| Dossiers, présences, variables, calcul | ✔ | ✔ | | | |
| Rubriques, taux, sociétés | | ✔ | | | |
| Contrôle RH | ✔ | ✔ | | | |
| Validation de la paie (DAF), validation des taux | | (taux) | ✔ | | |
| Clôture | ✔ | ✔ | ✔ | | |
| Réouverture (motif obligatoire) | | ✔ | | ✔ | |

Consultations journalisées (`VIEW` dans `audit_logs` : dossier, bulletins, états) ; chaque modification aussi (`createAuditLog`).

### 15.3 Circuit d'un mois de paie (`src/lib/payroll/period.ts`)

En préparation → Contrôle RH → Vérification DAF → Validée → Clôturée. L'étape « Validation DG » du cahier des charges a été retirée le 2026-12-22 à la demande du client : la DAF valide, la DG consulte et peut rouvrir (la valeur `VALIDATION_DG` reste dans l'enum pour l'historique ; une paie qui y attendait se traite comme « Vérification DAF », `currentStep`). Chaque étape peut **renvoyer en préparation avec un motif** ; une paie validée ou clôturée se **rouvre** avec un motif (journalisé dans `payroll_periods.history`). Hors préparation, présences et variables du mois sont verrouillées. Tant que la paie n'est pas validée (contrôle RH ou vérification DAF compris), la gestionnaire peut **modifier** un bulletin (`amendPayslip` : ses éléments du mois, puis recalcul), le **supprimer**, **reprendre** la paie en préparation (`recall`) ou **supprimer toute la paie** (`deletePeriod`, refusé dès qu'un bulletin a été validé) ; la paie modifiée revient en préparation et refait le circuit, avec copie dans le journal. À la validation DAF, les bulletins provisoires deviennent définitifs (`FINAL`) ; le PDF ne porte plus de filigrane PROVISOIRE. Après réouverture, un recalcul crée une **version n+1** (`corrects_id`) seulement pour les salariés dont les montants changent ; l'ancienne version passe `SUPERSEDED` et reste archivée.

**Supprimer un bulletin** (`DELETE /api/payroll/payslips/[id]`, droit « edit ») : tant que la paie n'est pas validée (sinon la rouvrir) ; motif obligatoire si le bulletin a déjà été validé. Toutes les versions du mois sont supprimées, leur contenu complet est copié dans `audit_logs` (`PAYROLL_DELETE_PAYSLIP`) et le salarié est retiré de la paie du mois, sinon le calcul recréerait le bulletin. Le retrait est lu dans `payroll_periods.history` (`src/lib/payroll/excluded.ts`) ; « Remettre » l'annule. Les échéances de prêt du mois sont retirées aussi, pour ne pas compter comme remboursées.

**Changer un salarié de société** (`src/lib/payroll/transfer.ts`) : bouton « Changer de société » du dossier, droit « edit » dans les deux sociétés ; nouveau matricule paie, refus si une paie de l'ancienne société est en cours de validation.

### 15.4 Calcul (`src/lib/payroll/engine.ts`, fonctions pures, `pnpm test`)

- Ordre : salaire de base, sursalaire, absences non payées (base ÷ jours ouvrés × jours), gains (montant, taux × base, heures × taux horaire × coefficient), avantages en nature ; puis retenues légales : CNPS pension (base plafonnée), TDL (barème sur le salaire de base), CFC (taxable), RAV (barème sur le brut), IRPP (barème annuel : (taxable × 70 % − PV) × 12 − 500 000, ÷ 12), CAC (10 % de l'IRPP) ; autres retenues (avances, prêts) ; charges patronales (PF, PV, AT au taux de l'employeur, CFC, FNE).
- **Aucun taux dans le code** : `payroll_parameters` (clé, valeur ou barème JSON, date d'effet). Une nouvelle valeur clôt la précédente la veille ; les mois passés gardent l'ancienne. Chaque valeur est « à valider » jusqu'à confirmation (DAF ou admin fonctionnel) ; bandeau sur la synthèse, la paie du mois et les paramètres. Le bulletin garde une copie des paramètres utilisés.
- **Heures sup** : cumul par semaine, tranches `hs.paliers` (8 h à +20 %, 8 h suivantes à +30 %, au-delà +40 % ; repos et fériés +50 %) ; seules les heures sup **validées** du pointage sont reprises.
- **Écarts à faire trancher par la DAF** (bulletin modèle de décembre 2025) : brut, imposable et crédit foncier identiques au modèle. Le modèle affiche un « salaire cotisable » de 442 185 que les règles standard ne donnent pas (ici 390 270 : base + bonus soumis CNPS), d'où pension, IRPP et CAC différents ; TDL (2 250 au modèle, 2 000 au barème saisi) et RAV (13 000 contre 12 350) dépendent des barèmes à confirmer.

### 15.5 Écrans (`src/app/(dashboard)/payroll/`)

| Écran | Contenu |
|-------|---------|
| Synthèse paie `/payroll` | Effectif par société, masse salariale, charges, coût employeur sur 12 mois, paies par étape, mouvements, absences du jour, alertes (fins de contrat, fins d'essai, dossiers incomplets) |
| Dossiers salariés | Liste ; nouveau dossier (employé qui pointe déjà, ou nouveau salarié sans pointage), matricule paie `SOCIÉTÉ/DÉPT/NNN/ANNÉE` (ex. `SCPB/LOGI/001/2024` : 4 premières lettres du département, numéro d'ordre par société, année d'embauche, à défaut l'année en cours ; `src/lib/payroll/matricule-format.ts`) ; import Excel avec vérification préalable (modèle téléchargeable) ; fiche : informations, contrat et avenants, éléments fixes, prêts et avances, pièces jointes (bucket privé `payroll`), bulletins, historique |
| Présences paie | Grille salariés × jours ; « Pré-remplir le mois » (pointages, autorisations, missions, fériés ; cases saisies à la main jamais écrasées ; jour sans pointage d'un employé WhatsApp → « absence injustifiée, à vérifier ») ; saisie rapide par code ; historique des corrections |
| Paie du mois | Ouvrir un mois ; calcul ; éléments variables ; détail d'un bulletin ; boutons du circuit selon le profil ; PDF à l'unité ou en série |
| États | Retenues salariales, charges patronales, coût global ; par société ou consolidé ; mois, trimestre, année ; par salarié, département, établissement, mois, société ; Excel et PDF ; validés seulement par défaut |
| Archives | Bulletins définitifs (versions comprises), contrats, pièces jointes ; recherche par société, nom, matricule, type, période |
| Paramètres paie | Taux et barèmes datés, rubriques (sans toucher au code), sociétés (NIU, CNPS, banque, signataire, taux AT, préfixe de matricule) |
| Accès paie (ADMIN) | Un profil par compte et par société |

**Bulletin PDF** (`src/lib/payroll/payslip-pdf.ts`) : reprend la mise en page du modèle fourni (en-tête société et période, bloc fonction, bloc « Informations », tableau Désignation · Bases · Taux · Gains · Retenues, base annuelle IRPP, net à payer, signatures). Généré à partir du calcul enregistré ; mention PROVISOIRE tant que la DG n'a pas validé ; version et régularisation indiquées en pied de page.

### 15.6 À fournir avant la première vraie paie

1. Pour chaque société : NIU, numéro employeur CNPS, taux AT (classe de risque), banque, signataire (Paie › Paramètres › Sociétés).
2. Validation des taux et barèmes par la DAF ou un expert-comptable, notamment les points du §15.4.
3. Accord écrit de la DG sur l'hébergement cloud (le cahier §6 prévoit un serveur local).

### 15.7 Ordres de virement (`src/lib/payroll/transfer-order*.ts`)

Bouton « Ordre de virement » de la paie du mois (droit `transfer` : tous les profils sauf Consultation), une fois la paie **validée par la DAF**. Le document Word est écrit sur le papier à en-tête de la société : un ordre par banque des salariés (agences regroupées) ou un seul pour tous, total en toutes lettres, référence numérotée par année. Le compte vient du dossier du salarié, le net du bulletin ; les salariés payés autrement ou sans compte sont listés à part. Chaque édition est journalisée (`PAYROLL_TRANSFER_ORDER`).

Deux formes de lettre (`TransferLayout`, réglable par société) : **LETTRE** (AFREXIA : un ordre par banque, deux signataires) et **LISTE** (SCPB : tableau numéroté, agence sous la banque, un seul ordre, signataires facultatifs).

Réglages par société dans Paie › Paramètres › Sociétés : compte débité, destinataire, référence, signataires, papier à en-tête. **Le dépôt GitHub est public** : papiers à en-tête, comptes et signataires restent en base (`payroll_letterheads`, `payroll_employers.transfer_order`), jamais dans le code. Le papier à en-tête est un `.docx` dont le décor est dans l'en-tête Word (répété sur chaque page) et dont le corps contient le repère `{{ordre}}`.

---

## Annexe A — Variables d’environnement (indicatives)

À compléter selon déploiement réel (ne pas committer les secrets) :

```env
DATABASE_URL=
DIRECT_URL=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
WHATSAPP_VERIFY_TOKEN=
# Meta WhatsApp API, normalisation téléphone, etc.
MAX_WEEKLY_OVERTIME_MIN=
MAX_MONTHLY_OVERTIME_MIN=
OVERTIME_START_HOUR=18
OVERTIME_START_MINUTE=30
OVERTIME_END_HOUR=21
WHATSAPP_HR_PHONE=
# Multi-entreprise (§13) : domaine racine = celui de APP_BASE_URL
APP_BASE_URL=https://staf-track.com
DEFAULT_ORG_SLUG=groupe
```

---

## Annexe B — Menu numérique WhatsApp (rappel)

Les chiffres **1 à 15** restent acceptés en texte (`parseIntent`, `src/lib/intent-parser.ts`). Lorsqu’un **motif d’heures sup** est attendu pour la journée, les raccourcis de consultation sont **désactivés** pour éviter les collisions avec une saisie numérique ; **1**, **2**, **13** et **14** (pointage) restent actifs.

**Affichage** (`src/lib/whatsapp-menu.ts`) :

« Bonjour » ou un message non compris : toujours les trois mêmes boutons, dans le même ordre, **Pointer mon arrivée · Pointer mon départ · Plus d'options** (l'arrivée et le départ sont les actions de tous les jours). Au-dessus, une ligne sur l'état du jour et un rappel :

| État du jour | Ligne d'état | Rappel |
|--------------|--------------|--------|
| Pas encore arrivé | « Vous n'avez pas encore pointé votre arrivée aujourd'hui. » | Absence, mission, historique : « Plus d'options » |
| Arrivé | « Arrivée pointée à HH:MM. » | Pause : « Plus d'options » ou *13* |
| En pause | « En pause depuis HH:MM. » | Retour de pause : « Plus d'options » ou *14* |
| Pause terminée | « Arrivée à HH:MM, retour de pause à HH:MM. » | Absence, mission, historique : « Plus d'options » |
| Journée terminée | « Journée terminée : départ pointé à HH:MM. » | Absence, mission, historique : « Plus d'options » |

Un bouton touché à contretemps (arrivée déjà pointée, départ sans arrivée) reçoit la réponse habituelle du bot.

**Plus d'options** (ou « menu ») : liste WhatsApp de 9 lignes.
- **Pointage** : arrivée (1), départ (2), pause (13 ou 14 selon l'état), statut du jour (3).
- **Mon historique** : mes pointages (4 puis 10), mes absences (5 puis 11), mes heures sup (6 puis 8).
- **Demandes** : demander une absence (12), mes missions (7 puis le lien du 15).

Le détail d'un jour (9) reste accessible par `9 JJ/MM`, rappelé dans la liste. Les anciens boutons `BTN_ARRIVE` / `BTN_DEPART` / `BTN_STATUT` encore présents dans les conversations fonctionnent toujours. Si l'envoi interactif échoue, le bot envoie le menu texte (`getWelcomeMessage` / `HELP_MESSAGE`).

---

*Fin du document — à mettre à jour à chaque évolution fonctionnelle ou correctif majeur.*
