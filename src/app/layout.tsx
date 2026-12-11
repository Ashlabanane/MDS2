import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider } from "@/contexts/AuthContext";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";
import IosZoomGuard from "@/components/pwa/IosZoomGuard";

// Police auto-hébergée au build : aucune requête vers Google au chargement.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-body" });

export const metadata: Metadata = {
  title: { default: "Le Monde Des Saveurs", template: "%s · Le Monde Des Saveurs" },
  description: "Gestion d’épicerie simple et efficace.",
  manifest: "/manifest.webmanifest",
  applicationName: "Le Monde Des Saveurs",
  appleWebApp: { capable: true, title: "MDS", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Pas de maximum-scale / user-scalable ici : sur iPhone ils laissent la page bloquée zoomée après le clavier.
  // Le zoom est empêché par IosZoomGuard, les champs en 16 px et touch-action (globals.css).
  themeColor: "#2563eb",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className={inter.variable}>
      <body className="font-body antialiased">
        <AuthProvider>
          {children}
          <Toaster />
          <ServiceWorkerRegister />
          <IosZoomGuard />
        </AuthProvider>
      </body>
    </html>
  );
}
