import type { Metadata } from "next";

import { LegalPage, LegalSection } from "@/components/marketing/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Data Deletion",
  description: `How to delete your data from ${LEGAL.product}.`,
  alternates: { canonical: "/data-deletion" },
};

export default function DataDeletionPage() {
  const mail = <a href={`mailto:${LEGAL.supportEmail}?subject=Data%20deletion%20request`}>{LEGAL.supportEmail}</a>;
  return (
    <LegalPage
      title="Data Deletion Instructions"
      intro={`You can remove your data from ${LEGAL.product} at any time. This page explains how, including the data we received from Meta (Facebook / WhatsApp) when you connected your WhatsApp Business Account.`}
    >
      <LegalSection title="1. Remove our access to your WhatsApp Business Account">
        <p>Either of these stops us from accessing your WhatsApp data:</p>
        <ul>
          <li>In {LEGAL.product}: go to <strong>Settings → WhatsApp</strong> and click <strong>Disconnect</strong>. The saved access token is deleted.</li>
          <li>In Meta: open <a href="https://business.facebook.com/settings" target="_blank" rel="noreferrer">Meta Business Settings</a> → <strong>Integrations → Connected apps</strong> (or <strong>Partners</strong>), select {LEGAL.product} and remove it.</li>
        </ul>
      </LegalSection>

      <LegalSection title="2. Delete specific data yourself">
        <ul>
          <li><strong>Contacts:</strong> Contacts page → click <strong>Delete</strong> on the contact.</li>
          <li><strong>Team members:</strong> Settings / Sub-admins → remove the member.</li>
        </ul>
      </LegalSection>

      <LegalSection title="3. Delete your whole account and all data">
        <p>Send an email to {mail} from the email address of your account, with the subject &quot;Data deletion request&quot;. We will:</p>
        <ul>
          <li>confirm the request is from the account owner,</li>
          <li>delete your account, workspace, connected WhatsApp details, messages, contacts, campaigns and templates within 30 days,</li>
          <li>email you a confirmation when it is done.</li>
        </ul>
        <p>
          We may keep a small amount of data only where the law requires it (for example invoices), and it is
          deleted when that period ends. Messages already delivered to your contacts&apos; phones stay on their
          devices and cannot be removed by us.
        </p>
      </LegalSection>

      <LegalSection title="4. If you are a contact of one of our customers">
        <p>
          If a business messaged you through {LEGAL.product}, that business controls your data. Ask that business
          to delete it, or email us at {mail} with your phone number and the business name, and we will pass your
          request on and help them complete it.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
