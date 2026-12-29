import type { Metadata, Viewport } from "next";
import "./globals.css";
import { startupImages } from "@/lib/splash";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  title: "Rested",
  description: "Compete with friends on sleep and activity from Fitbit, WHOOP and Oura.",
  applicationName: "Rested",
  appleWebApp: {
    capable: true,
    title: "Rested",
    statusBarStyle: "black-translucent",
    startupImage: startupImages,
  },
  icons: { apple: "/pwa-icon/180" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
