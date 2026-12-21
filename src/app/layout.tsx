import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LocaleProvider } from "@/components/i18n/locale-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "BU Blood Bank | Every Drop. Every Donor. Every Life.",
  description:
    "A university-wide digital blood donation community initiated by BU CSE Club at Bandarban University.",
  applicationName: "BU Blood Bank",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "BU Blood Bank",
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body><LocaleProvider>{children}</LocaleProvider></body>
    </html>
  );
}
