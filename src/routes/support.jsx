import { createFileRoute } from "@tanstack/react-router";
import { Help } from "@/components/access/Help";
import Requests from "@/components/access/Requests";
export const Route = createFileRoute("/support")({
  head: () => ({ meta: [{ title: "How can we help? · Lotwise" }] }),
  component: () => (
    <Help
      slug="support"
      title="How can we help?"
      note="Find a sample, check a delivery or ask the Lotwise team."
    >
      <section>
        <h2>Account access</h2>
        <p>
          <a href="/forgot-password">Reset your password</a> or <a href="/login">sign in</a> to check your
          membership. You can also <a href="/delete-account">request account deletion</a>.
        </p>
      </section>
      <section>
        <h2>Samples and deliveries</h2>
        <p>
          Check tracking and decisions in <a href="/samples">My samples</a>. Open an order in{" "}
          <a href="/orders">My orders</a> for its current status. Check existing requests before trying again
          after a lost connection.
        </p>
      </section>
      <Requests />
    </Help>
  ),
});
