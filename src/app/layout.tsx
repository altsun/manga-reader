import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { UiLanguageProvider, UiLanguageSelect } from "@/components/UiLanguage";
import { DEFAULT_UI_LOCALE } from "@/lib/ui-locale";
import { ReadingSync } from "@/components/ReadingSync";
import "./globals.css";

const beVietnam = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "Manga Reader", template: "%s · Manga Reader" },
  description: "Tủ truyện cá nhân",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={DEFAULT_UI_LOCALE} className={`${beVietnam.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <UiLanguageProvider>
          <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
            <nav className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2">
              <Link href="/" className="flex items-center gap-2 font-semibold">
                <Image src="/logo.png" alt="" width={32} height={32} className="rounded-full" />
                Manga Reader
              </Link>
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                <UiLanguageSelect />
                <ReadingSync />
              </div>
            </nav>
          </header>
          <main className="flex-1">{children}</main>
        </UiLanguageProvider>
      </body>
    </html>
  );
}
