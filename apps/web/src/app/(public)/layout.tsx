import type { Metadata } from "next";

// Client share links must not be indexed or leak through the Referer header.
export const metadata: Metadata = {
  title: "Design presentation",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return children;
}
