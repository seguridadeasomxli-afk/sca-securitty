import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { ThemeProvider } from "@/components/app/theme-provider";
// Poppins (tipografía de marca, OFL) servida desde el propio origen: la CSP solo permite font-src 'self'
import "@fontsource/poppins/latin-300.css";
import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-500.css";
import "@fontsource/poppins/latin-600.css";
import "@fontsource/poppins/latin-700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SCA · Control de Accesos", template: "%s · SCA" },
  description: "SCA by IN-HSE Solutions · Sistema de vigilancia y control de accesos multi-sitio",
  applicationName: "SCA Control de Accesos",
  appleWebApp: { capable: true, title: "SCA Caseta", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4F6F9" },
    { media: "(prefers-color-scheme: dark)", color: "#16204A" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Nonce de la CSP (SEC-012): el script de tema de next-themes también lo necesita
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="es-MX" suppressHydrationWarning>
      <body className="min-h-screen font-sans">
        <ThemeProvider nonce={nonce} attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
