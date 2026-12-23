import { useReleaseFeatures } from "@/services/releaseFeatures";
import { createFileRoute } from "@tanstack/react-router";
import { Help } from "@/components/access/Help";

export const Route = createFileRoute("/terms")({
  head: () => ({ meta: [{ title: "Membership and orders · Lotwise" }] }),
  component: Terms,
});
function Terms() {
  const { draftTerms } = useReleaseFeatures();
  if (!draftTerms)
    return (
      <Help slug="terms" title="Membership and orders" note="The membership terms are under review.">
        <section>
          <h2>Help with your account</h2>
          <p>
            Check your <a href="/account">membership</a> or{" "}
            <a href="/support">get help with an existing order</a>.
          </p>
        </section>
      </Help>
    );
  return (
    <Help
      slug="terms"
      title="Membership and orders"
      note="A guide to the current preview. Final business terms are pending approval."
    >
      <section>
        <h2>Membership</h2>
        <p>
          Use an account you control and accurate details for your business. Applications go to the team for
          review. Check the selected plan, renewal price and sample allowance before submitting.
        </p>
      </section>
      <section>
        <h2>Samples</h2>
        <p>
          Review the product, colour, specification and available credits before requesting a sample. Record
          your decision in <a href="/samples">My samples</a>. A sample decision does not by itself place a
          bulk order.
        </p>
      </section>
      <section>
        <h2>Quotes and orders</h2>
        <p>
          Catalogue estimates illustrate likely costs. Confirm the final specification, quantity, included
          charges, validity and payment schedule with the team. Do not transfer funds using preview figures or
          missing bank instructions.
        </p>
      </section>
      <section>
        <h2>Questions and disputes</h2>
        <p>
          Check <a href="/orders">order history</a> and <a href="/support">contact support</a> with the
          relevant reference. Leave out passwords and bank details.
        </p>
      </section>
    </Help>
  );
}
