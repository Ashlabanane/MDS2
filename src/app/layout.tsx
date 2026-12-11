import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider } from "@/contexts/AuthContext";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";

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
  // Pas de zoom (pincement ou focus d'un champ) : l'application s'utilise au téléphone en entrepôt.
  maximumScale: 1,
  userScalable: false,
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
        </AuthProvider>
      </body>
    </html>
  );
}
