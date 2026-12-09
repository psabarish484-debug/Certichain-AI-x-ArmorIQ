import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CertiChain AI x ArmorIQ — Governed Credential Agent",
  description: "Decentralized credential verification and issuance agent governed by ArmorIQ Intent Assurance.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
