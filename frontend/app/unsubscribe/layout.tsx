// app/unsubscribe/layout.tsx
// The page itself is a client component (it cannot export metadata), so its title and noindex live here: an email opt-out screen is
// not search content.
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
};

export default function UnsubscribeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
