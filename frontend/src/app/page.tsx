/**
 * DeenX WA — public marketing homepage.
 *
 * Sections (in order): navbar, hero, product intro, features grid,
 * demo video, eight feature showcases (inbox, AI, campaigns, flows, CRM,
 * catalogue, team, analytics), industries, why us, testimonials,
 * pricing (live from GET /billing/plans), FAQ, final CTA, footer.
 * Copy lives in components/marketing/content.ts.
 */
import { BottomWaves, Glow, Section } from "@/components/marketing/backgrounds";
import { FAQS, SHOWCASES } from "@/components/marketing/content";
import { DemoVideo } from "@/components/marketing/demo-video";
import { Faq } from "@/components/marketing/faq";
import { Navbar } from "@/components/marketing/navbar";
import { Container, SectionHeading } from "@/components/marketing/primitives";
import { PricingSection } from "@/components/marketing/pricing";
import {
  FeaturesGrid,
  FinalCta,
  Footer,
  Hero,
  ProductIntro,
  ScreenStrip,
  ShowcaseSection,
  Solutions,
  Testimonials,
  WhyChoose,
} from "@/components/marketing/sections";
import { SITE } from "@/lib/site";

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: SITE.name,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description: SITE.description,
      url: SITE.url,
      image: `${SITE.url}/og-image.png`,
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQS.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ],
};

export default function HomePage() {
  return (
    <div id="top" className="min-h-screen overflow-x-clip bg-white text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to content
      </a>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <Navbar />

      <main id="main">
        <Hero />
        <ProductIntro />
        <FeaturesGrid />

        {/* 5 — Demo video */}
        <Section id="demo" labelledBy="demo-title" tone="mint" className="pb-28 sm:pb-36" decor={<BottomWaves className="opacity-70" />}>
          <Container>
            <SectionHeading
              id="demo-title"
              eyebrow="Product demo"
              title="See DeenX WA in Action."
              description="A one-minute tour of the real product: inbox, campaigns, AI, flows, contacts and analytics. Jump to any chapter."
            />
            <div className="mt-12">
              <DemoVideo />
            </div>
            <ScreenStrip />
          </Container>
        </Section>

        {SHOWCASES.map((s, i) => (
          <ShowcaseSection key={s.id} s={s} index={i} />
        ))}

        <Solutions />
        <WhyChoose />
        <Testimonials />

        {/* 17 — Pricing */}
        <Section
          id="pricing"
          labelledBy="pricing-title"
          tone="white"
          decor={<Glow className="left-1/2 top-1/3 h-[30rem] w-[44rem] max-w-full -translate-x-1/2 bg-emerald-100/60" />}
        >
          <Container>
            <SectionHeading
              id="pricing-title"
              eyebrow="Pricing"
              title="Simple plans that grow with you."
              description="Pick a plan and billing cycle. Save more with quarterly or yearly billing."
            />
            <PricingSection />
          </Container>
        </Section>

        {/* 18 — FAQ */}
        <Section id="faq" labelledBy="faq-title" tone="white" side="left">
          <Container>
            <SectionHeading id="faq-title" eyebrow="FAQ" title="Questions, answered." />
            <Faq />
          </Container>
        </Section>

        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}
