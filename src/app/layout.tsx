import type { Metadata } from "next";
import localFont from "next/font/local";
import "toastify-js/src/toastify.css";
import "./globals.css";
import { Providers } from "./providers";

const urbanist = localFont({
  src: "./fonts/Urbanist-Variable.ttf",
  variable: "--font-urbanist",
});

export const metadata: Metadata = {
  title: "Hirrocom",
  description: "Gestion interne des commandes",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      className={`${urbanist.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
