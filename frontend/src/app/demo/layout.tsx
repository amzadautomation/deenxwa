import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Book a Free Demo",
  description:
    "Schedule a personalized DeenX WA demo: see the shared WhatsApp inbox, campaigns, AI chatbot and flow builder with our team.",
  alternates: { canonical: "/demo" },
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
