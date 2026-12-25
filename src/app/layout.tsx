import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kaapi & Call — Live Call Radar & Weekly Family Radio",
  description:
    "Turn messy voice notes across 10 Indian languages & English into daily Call Radar reminders, a shared family chat, a cozy weekly Sunday radio episode, and preserved photo memories.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Kaapi & Call",
  },
};

export const viewport: Viewport = {
  themeColor: "#C2522D",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Noto+Sans+Kannada:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-[#EFE6D8] text-[#231A14] antialiased selection:bg-[#C2522D]/20 selection:text-[#231A14]">
        {children}
      </body>
    </html>
  );
}
