import type { Location } from "./types";

/** Place dans l'entrepôt : emplacement, puis allée / rack / hauteur facultatifs. */
export type Place = { locationId: string; aisle?: string; rack?: number; height?: number };

const PREFIX = "LOC-";

/**
 * Code-barres d'une étiquette d'emplacement (CODE128) : « LOC-<id>-A-2-1 ».
 * Uniquement des lettres, chiffres et tirets : lisible par toutes les douchettes, clavier AZERTY compris.
 */
export function locationBarcode(place: Place): string {
  const parts = [place.locationId];
  if (place.aisle) parts.push(place.aisle);
  if (place.aisle && place.rack) parts.push(String(place.rack));
  if (place.aisle && place.rack && place.height) parts.push(String(place.height));
  return PREFIX + parts.join("-");
}

/** Lit un code d'étiquette d'emplacement ; null si le code n'en est pas un (code produit par exemple). */
export function parseLocationBarcode(raw: string, locations: Location[]): Place | null {
  const code = raw.trim();
  if (!code.toUpperCase().startsWith(PREFIX)) return null;
  const rest = code.slice(PREFIX.length);
  // L'identifiant peut contenir des tirets : on prend l'emplacement connu le plus long qui correspond.
  const location = [...locations]
    .sort((a, b) => b.id.length - a.id.length)
    .find((l) => rest.toLowerCase() === l.id.toLowerCase() || rest.toLowerCase().startsWith(`${l.id.toLowerCase()}-`));
  if (!location) return null;
  const [aisle, rack, height] = rest.slice(location.id.length + 1).split("-").filter(Boolean);
  const place: Place = { locationId: location.id };
  if (aisle) place.aisle = aisle.toUpperCase();
  if (rack && /^\d+$/.test(rack)) place.rack = Number(rack);
  if (height && /^\d+$/.test(height)) place.height = Number(height);
  return place;
}

/** « CHAMBRE 2 · A201 » */
export function placeLabel(place: Partial<Place>, locations: Location[]): string {
  const name = locations.find((l) => l.id === place.locationId)?.name ?? "Emplacement inconnu";
  const code = `${place.aisle ?? ""}${place.rack ?? ""}${place.height ? String(place.height).padStart(2, "0") : ""}`;
  return code ? `${name} · ${code}` : name;
}
