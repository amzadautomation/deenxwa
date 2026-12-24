import type { Metadata } from "next";

import { LegalPage, LegalSection } from "@/components/marketing/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${LEGAL.product} collects, uses and protects your data.`,
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  const mail = <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>;
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`${LEGAL.product} is a WhatsApp Business platform operated by ${LEGAL.company} ("we", "us"). It lets businesses ("customers") connect their own WhatsApp Business Account through the official WhatsApp Business Cloud API by Meta, and manage conversations, campaigns, chatbots and contacts. This policy explains what data we process and why.`}
    >
      <LegalSection title="1. Who is responsible for which data">
        <p>
          For account data of our customers (name, email, company, team members) we are the data controller.
          For the messages and contact details that a customer exchanges with their own end-users on WhatsApp,
          the customer is the controller and we act as their processor: we store and process that data only to
          provide the service to that customer.
        </p>
      </LegalSection>

      <LegalSection title="2. Data we collect">
        <ul>
          <li><strong>Account data:</strong> name, email address, password (stored only as a secure hash), company name, workspace and team members.</li>
          <li><strong>WhatsApp Business data:</strong> WhatsApp Business Account ID, phone number ID, display phone number, business name and the access token Meta issues when you connect your account through Embedded Signup. Access tokens are stored encrypted.</li>
          <li><strong>Messaging data:</strong> messages, media, templates, campaign details and delivery statuses sent and received through your connected number, and the contacts (names, phone numbers, tags, notes) you add or that message you.</li>
          <li><strong>Usage and technical data:</strong> log-in times, IP address, browser type and error logs, used for security and to keep the service running.</li>
          <li><strong>Demo requests:</strong> the details you enter in the demo booking form.</li>
        </ul>
      </LegalSection>

      <LegalSection title="3. How we use the data">
        <ul>
          <li>To provide the service: send and receive WhatsApp messages, run campaigns, chatbots and flows, and show analytics.</li>
          <li>To create and secure your account, and to send service emails (verification, password reset, important notices).</li>
          <li>To provide support, fix errors and prevent abuse or spam.</li>
          <li>When you turn on AI features, to generate suggested or automatic replies.</li>
        </ul>
        <p>We do not sell personal data, and we do not use your customers&apos; messages for advertising.</p>
      </LegalSection>

      <LegalSection title="4. Data from Meta (Facebook / WhatsApp)">
        <p>
          When you connect WhatsApp, Meta shares with us only the business assets you choose to grant
          (your WhatsApp Business Account and phone numbers) and an access token. We use this data only to
          send and receive messages and manage templates for your own account, in line with the{" "}
          <a href="https://developers.facebook.com/terms" target="_blank" rel="noreferrer">Meta Platform Terms</a> and the{" "}
          <a href="https://www.whatsapp.com/legal/business-policy" target="_blank" rel="noreferrer">WhatsApp Business Policy</a>.
          You can remove our access at any time from your Meta Business settings or by disconnecting WhatsApp in {LEGAL.product}.
        </p>
      </LegalSection>

      <LegalSection title="5. Service providers we share data with">
        <ul>
          <li><strong>Meta Platforms</strong>: to deliver WhatsApp messages through the Cloud API.</li>
          <li><strong>AI provider (OpenAI)</strong>: only when you use AI features, the relevant message text is sent to generate a reply.</li>
          <li><strong>Hosting and email providers</strong>: to run our servers and send service emails.</li>
        </ul>
        <p>We may also disclose data when required by law.</p>
      </LegalSection>

      <LegalSection title="6. Storage, security and retention">
        <p>
          Data is stored on secured servers. Passwords are hashed, access tokens are encrypted, and all traffic
          uses HTTPS. We keep data while your account is active. After you delete your account or ask us to
          delete data, we delete it within 30 days, except where the law requires us to keep it longer.
        </p>
      </LegalSection>

      <LegalSection title="7. Your rights">
        <p>
          You can access, correct, export or delete your data. Many of these can be done in the app
          (for example deleting contacts or disconnecting WhatsApp). For anything else, email {mail}.
          See our <a href="/data-deletion">Data Deletion</a> page for how to delete data.
        </p>
      </LegalSection>

      <LegalSection title="8. Children">
        <p>{LEGAL.product} is a business tool and is not meant for people under 18.</p>
      </LegalSection>

      <LegalSection title="9. Changes and contact">
        <p>
          We may update this policy. We will show the new date at the top and, for important changes, notify
          account owners by email. Questions: {mail}. {LEGAL.company}, {LEGAL.country}.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
