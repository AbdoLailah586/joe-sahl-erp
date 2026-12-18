import type { Metadata } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";
import { ErpProvider } from "@/context/ErpContext";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "سهل السحابي | Joe Store ERP & POS",
  description: "منظومة سحابية متكاملة لإدارة المخازن والمبيعات والمحاسبة والتكامل اللحظي مع Joe Store",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl" className={cairo.className}>
      <body className="min-h-screen antialiased">
        <ErpProvider>{children}</ErpProvider>
      </body>
    </html>
  );
}
