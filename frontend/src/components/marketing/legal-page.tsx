import Link from "next/link";

import { Container, Logo } from "@/components/marketing/primitives";
import { LEGAL } from "@/lib/legal";

const LINKS = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/data-deletion", label: "Data Deletion" },
];

/** Shared, readable layout for the public legal pages. */
export function LegalPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-white text-ink">
      <header className="border-b border-slate-200">
        <Container className="flex h-16 items-center justify-between">
          <Logo withTagline={false} />
          <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-ink">
            Login
          </Link>
        </Container>
      </header>

      <main>
        <Container className="max-w-3xl py-12 sm:py-16">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-2 text-sm text-slate-500">Last updated: {LEGAL.lastUpdated}</p>
          <p className="mt-6 leading-relaxed text-slate-700">{intro}</p>
          <div className="legal-body mt-10 space-y-10">{children}</div>
        </Container>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50">
        <Container className="flex flex-col gap-4 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {LEGAL.company}. Contact:{" "}
            <a className="text-brand hover:underline" href={`mailto:${LEGAL.supportEmail}`}>
              {LEGAL.supportEmail}
            </a>
          </p>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-2">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="hover:text-ink">
                {l.label}
              </Link>
            ))}
          </nav>
        </Container>
      </footer>
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed text-slate-700 [&_a]:text-brand [&_a:hover]:underline [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_ul]:space-y-2 [&_ol>li]:list-decimal">
        {children}
      </div>
    </section>
  );
}
