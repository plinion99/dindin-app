import type { Metadata, Viewport } from "next";
import { Urbanist } from "next/font/google";
import { themeScript } from "@/components/ThemeToggle";
import "./globals.css";

const urbanist = Urbanist({ subsets: ["latin"], variable: "--font-urbanist" });

export const metadata: Metadata = {
  title: "Din Din",
  description: "Painel financeiro pessoal",
  appleWebApp: { capable: true, title: "Din Din", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0c0d0b",
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" data-theme="dark" suppressHydrationWarning className={urbanist.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
