import type { Metadata } from "next";

import { LegalPage, LegalSection } from "@/components/marketing/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `The terms for using ${LEGAL.product}.`,
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  const mail = <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>;
  return (
    <LegalPage
      title="Terms of Service"
      intro={`These terms apply to your use of ${LEGAL.product}, operated by ${LEGAL.company}. By creating an account or using the service you agree to them. If you use it for a company, you confirm you may accept these terms for that company.`}
    >
      <LegalSection title="1. The service">
        <p>
          {LEGAL.product} is software to manage WhatsApp Business messaging (inbox, campaigns, templates,
          chatbots, flows, contacts and analytics) through the official WhatsApp Business Cloud API by Meta.
          {" "}{LEGAL.product} is an independent platform and is not owned or endorsed by Meta or WhatsApp.
        </p>
      </LegalSection>

      <LegalSection title="2. Your account">
        <ul>
          <li>Give correct information and keep your password safe. You are responsible for activity in your workspace, including by team members you invite.</li>
          <li>Tell us right away at {mail} if you think your account was misused.</li>
        </ul>
      </LegalSection>

      <LegalSection title="3. WhatsApp and Meta rules">
        <p>You connect your own WhatsApp Business Account. You must follow the{" "}
          <a href="https://www.whatsapp.com/legal/business-policy" target="_blank" rel="noreferrer">WhatsApp Business Policy</a>,{" "}
          <a href="https://www.whatsapp.com/legal/commerce-policy" target="_blank" rel="noreferrer">WhatsApp Commerce Policy</a> and{" "}
          <a href="https://www.facebook.com/legal/commercial_terms" target="_blank" rel="noreferrer">Meta&apos;s terms</a>. In particular:
        </p>
        <ul>
          <li>Message only people who have given you permission (opt-in), and honour opt-out requests.</li>
          <li>Do not send spam, illegal, misleading or harmful content.</li>
          <li>Meta may limit, restrict or ban numbers or accounts; we are not responsible for Meta&apos;s decisions.</li>
        </ul>
      </LegalSection>

      <LegalSection title="4. Fees">
        <ul>
          <li><strong>{LEGAL.product} plan:</strong> the subscription price shown on our pricing or billing page.</li>
          <li><strong>WhatsApp conversation charges:</strong> billed by Meta directly to the payment method you add to your WhatsApp Business Account. These are separate from our plan.</li>
        </ul>
        <p>Unless the law or your plan says otherwise, fees already paid are not refundable.</p>
      </LegalSection>

      <LegalSection title="5. Acceptable use">
        <p>You may not misuse the service, for example: try to break its security, overload it, resell it without permission, or use it for unlawful activity. We may suspend accounts that do.</p>
      </LegalSection>

      <LegalSection title="6. Your content and data">
        <p>
          You own your messages, contacts and other content. You give us permission to store and process it only
          to provide the service. You are responsible for having the right to use the contact data you upload.
          Our <a href="/privacy">Privacy Policy</a> explains how we handle data.
        </p>
      </LegalSection>

      <LegalSection title="7. Availability and AI features">
        <p>
          We work to keep the service available and fast, but we cannot promise it will be uninterrupted or
          error-free. AI-generated replies can be wrong; review them before relying on them.
        </p>
      </LegalSection>

      <LegalSection title="8. Liability">
        <p>
          To the extent allowed by law, the service is provided &quot;as is&quot;, and we are not liable for indirect
          or consequential losses (such as lost profits or data). Our total liability is limited to the amount
          you paid us in the 3 months before the claim.
        </p>
      </LegalSection>

      <LegalSection title="9. Ending the service">
        <p>
          You can stop using the service and ask us to delete your account at any time (see{" "}
          <a href="/data-deletion">Data Deletion</a>). We may suspend or close accounts that break these terms.
        </p>
      </LegalSection>

      <LegalSection title="10. Changes, law and contact">
        <p>
          We may update these terms and will show the new date above. These terms are governed by the laws of {LEGAL.country}.
          Questions: {mail}.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
