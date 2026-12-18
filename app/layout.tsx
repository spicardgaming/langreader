import type { Metadata } from "next";
import {
  Geist,
  Geist_Mono,
  IBM_Plex_Sans,
  Roboto_Flex,
  Roboto_Serif,
} from "next/font/google";
import "./globals.css";
import SiteShell from "./components/SiteShell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Reader fonts (chosen in the reading settings). preload: false means the page does not
// fetch them up front: the browser downloads a font file only when the reader uses that font.
// next/font needs every option written as a literal, so the subsets are repeated on purpose.
const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  weight: ["400"],
  subsets: ["latin", "latin-ext", "cyrillic", "greek", "vietnamese"],
  display: "swap",
  preload: false,
});

const robotoFlex = Roboto_Flex({
  variable: "--font-roboto-flex",
  subsets: ["latin", "latin-ext", "cyrillic", "greek", "vietnamese"],
  display: "swap",
  preload: false,
});

const robotoSerif = Roboto_Serif({
  variable: "--font-roboto-serif",
  subsets: ["latin", "latin-ext", "cyrillic", "vietnamese"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: 'Balaka — Read or Upload Books and Learn with Instant Translation in different languages',
  description: 'Use Balaka - Your reading companion for learning foreign languages through books. Highlight words and phrases — get instant translation and explanation in context.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${plexSans.variable} ${robotoFlex.variable} ${robotoSerif.variable} h-full antialiased`}
    >
      {/* suppressHydrationWarning: browser extensions (e.g. Grammarly) add attributes to <body> before hydration */}
      <body
        suppressHydrationWarning
        className="min-h-full flex flex-col overflow-x-hidden bg-[#fafaf9] text-[#2c2c2c]"
      >
        <SiteShell>{children}</SiteShell>
      </body>
    </html>
  );
}
