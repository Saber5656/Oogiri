import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "声ボケ道場",
  description: "声で3問だけ遊ぶ、一人用の大喜利アプリ",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ja"><body>{children}</body></html>;
}
