import { createFileRoute } from "@tanstack/react-router";
import { Help } from "@/components/access/Help";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "Your privacy · Lotwise" }] }),
  component: () => (
    <Help
      slug="privacy"
      title="Your privacy"
      note="How the Lotwise member app uses information, and where to manage your account."
    >
      <section>
        <h2>Account and business details</h2>
        <p>
          Lotwise uses your email to sign you in and link your membership, requests and order history. Your
          business name, ABN, contact number and address help the team review membership, select a hub and
          arrange delivery.
        </p>
      </section>
      <section>
        <h2>Using the service</h2>
        <p>
          Sample decisions, credits, orders, payment references and shipment events help the team fulfil
          requests, reconcile orders and resolve issues. Authorised staff can review records for these tasks.
          Support messages are visible to the team handling your request.
        </p>
      </section>
      <section>
        <h2>On your device</h2>
        <p>
          The browser stores your sign-in session and preferences. Sign out on shared devices. The label
          reader processes a selected image on your device. It checks the code against your sample history. It
          does not send the photo to Lotwise.
        </p>
      </section>
      <section>
        <h2>Service providers</h2>
        <p>
          Cloudflare delivers the app. Supabase handles authentication and account records. Delivery providers
          need recipient and shipment details. Opening supplier videos can connect your browser to an external
          video provider.
        </p>
      </section>
      <section>
        <h2>Access and removal</h2>
        <p>
          Review your <a href="/account">account</a>, <a href="/support">request a correction</a> or{" "}
          <a href="/delete-account">request account deletion</a>. Order, dispute and financial records may
          need to be retained separately. This page describes the current preview. The final retention
          schedule and operator disclosures are pending review.
        </p>
      </section>
    </Help>
  ),
});
