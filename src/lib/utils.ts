import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function normalizeString(str: string): string {
  if (!str) return "";
  return str
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function normalizeCode(value?: string): string {
    if (!value) return "";
    return value.replace(/\s+/g, "").toLowerCase();
}

export { getPriceHT, calculateMargin } from "./pricing";
