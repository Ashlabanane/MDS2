import type { AppSettings } from "./types";

export const DEFAULT_SETTINGS: AppSettings = {
  company: {
    name: "Le Monde des Saveurs",
    legalName: "SAS LANA",
    legalForm: "SAS",
    capital: "",
    address: "190 Rue Aristide Briand",
    postalCode: "76600",
    city: "Le Havre",
    phone: "",
    email: "",
    siret: "",
    rcs: "RCS Le Havre B 849 124 391",
    tvaIntra: "",
    iban: "",
  },
  vatRates: ["5.5", "20"],
  defaultVatRate: "5.5",
  lowStockThreshold: 5,
  dlcWarningDays: 30,
  dlcCriticalDays: 7,
  lowMarginThreshold: 20,
  inactiveAfterDays: 14,
  archiveAfterDays: 14,
  palletMaxWeightKg: 700,
  invoice: {
    paymentTermsDays: 30,
    paymentTermsText: "Paiement à 30 jours date de facture.",
    latePenaltyText:
      "En cas de retard de paiement, pénalités au taux de 3 fois le taux d'intérêt légal et indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 du Code de commerce). Pas d'escompte pour paiement anticipé.",
    footerText: "",
    prefixes: { Devis: "D", Facture: "F", "Bon de livraison": "BL", Avoir: "AV" },
  },
  notifications: {
    emailRecipients: "",
    emailEnabled: false,
    events: {
      pro_order_placed: true,
      order_submitted: true,
      order_validated: true,
      order_delivered: true,
      low_stock: true,
      reception_validated: true,
      back_in_stock: true,
      price_change: true,
    },
  },
};

/** Fusion profonde des paramètres enregistrés avec les valeurs par défaut (nouveaux champs). */
export function withDefaults(saved: Partial<AppSettings> | null | undefined): AppSettings {
  const s = saved ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    company: { ...DEFAULT_SETTINGS.company, ...(s.company ?? {}) },
    invoice: {
      ...DEFAULT_SETTINGS.invoice,
      ...(s.invoice ?? {}),
      prefixes: { ...DEFAULT_SETTINGS.invoice.prefixes, ...(s.invoice?.prefixes ?? {}) },
    },
    notifications: {
      ...DEFAULT_SETTINGS.notifications,
      ...(s.notifications ?? {}),
      events: { ...DEFAULT_SETTINGS.notifications.events, ...(s.notifications?.events ?? {}) },
    },
  };
}
