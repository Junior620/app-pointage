import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Paie",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
