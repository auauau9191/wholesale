import { useReleaseFeatures } from "@/services/releaseFeatures";
import { createFileRoute } from "@tanstack/react-router";
import { Help } from "@/components/access/Help";
import Requests from "@/components/access/Requests";
export const Route = createFileRoute("/delete-account")({
  head: () => ({ meta: [{ title: "Delete your account · Lotwise" }] }),
  component: DeleteAccount,
});
function DeleteAccount() {
  const { requests } = useReleaseFeatures();
  if (!requests)
    return (
      <Help
        slug="delete-account"
        title="Account deletion"
        note="Online deletion requests are currently unavailable."
      >
        <section>
          <h2>Account help</h2>
          <p>
            Removing the app from a device leaves the account active. Visit <a href="/support">Support</a> for
            help with signing in.
          </p>
        </section>
      </Help>
    );
  return (
    <Help
      slug="delete-account"
      title="Delete your account"
      note="Request removal of your Lotwise sign-in, profile and associated personal data."
    >
      <section>
        <h2>Before you submit</h2>
        <p>
          Save the documents you need. The team will review your identity, open deliveries and any records
          needed for accounting or disputes. You can withdraw a pending request here. Your account stays
          available during review.
        </p>
        <p>
          This request does not cancel open orders, issue refunds or cancel an external subscription. Removing
          the app from your device does not delete your account.
        </p>
      </section>
      <Requests deletion />
    </Help>
  );
}
