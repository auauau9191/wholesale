import { useEffect } from "react";
import { watchMemberSession } from "@/services/memberPreview";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import DataBlock from "@/components/shell/DataBlock";
import OrderStatusChip from "@/components/orders/OrderStatusChip";
import OrderSummary from "@/components/orders/OrderSummary";
import OrderLines from "@/components/orders/OrderLines";
import OrderTimeline from "@/components/orders/OrderTimeline";
import PaymentInstructions from "@/components/orders/PaymentInstructions";
import CreditsUnlocked from "@/components/orders/CreditsUnlocked";
import useAppSettings from "@/hooks/useAppSettings";
import { statusOf } from "@/lib/orderStatus";
import { fetchMyOrder } from "@/services/orderService";

export const Route = createFileRoute("/_authed/_app/orders_/$orderNo")({
  head: ({ params }) => ({ meta: [{ title: `Order ${params.orderNo} · Lotwise` }] }),
  component: OrderDetailPage,
});

function OrderDetailPage() {
  const { orderNo } = Route.useParams();
  const { user } = Route.useRouteContext();
  useEffect(() => watchMemberSession(() => location.reload()), []);
  const { data: settings } = useAppSettings();
  const { data: order, isLoading, error } = useQuery({
    queryKey: ["my-orders", user.id, orderNo],
    gcTime: 0,
    queryFn: () => fetchMyOrder(orderNo),
  });

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2">
        <Link to="/orders" aria-label="Back to orders" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control hover:bg-pill-grey">
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="tabular text-title font-medium tracking-[-0.01em]">Order {orderNo}</h1>
            {order ? <OrderStatusChip status={order.status} /> : null}
          </div>
          {order ? (
            <p className="mt-1 text-body text-app-meta">
              {order.product_name}
              {order.colour ? ` · ${order.colour}` : ""}. {statusOf(order.status).label}.
            </p>
          ) : null}
        </div>
      </div>

      {isLoading ? <DataBlock state="loading" /> : null}
      {error ? <DataBlock state="error" note={error.message} /> : null}
      {!isLoading && !error && !order ? <DataBlock title="We can't find that order." note="It may belong to another account." /> : null}

      {order?.trackingUnavailable && <p role="status">Shipment details are temporarily unavailable.</p>}
      {order?.shipment && <section className="border border-edge bg-sheet p-5">
        <h2 className="text-lead font-medium">{order.shipment.label}</h2>
        <p>{order.shipment.reference} · {order.shipment.hub} hub</p>
        {order.shipment.etd && <p>Estimated departure {order.shipment.etd}</p>}
        {order.shipment.eta && <p>{order.shipment.estimatePassed
          ? "The previous arrival estimate has passed. Waiting for an update."
          : "Estimated arrival " + order.shipment.eta}</p>}
      </section>}
      {order ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-5">
            {order.credits_granted ? <CreditsUnlocked credits={settings?.order_sample_credits ?? 2} /> : null}
            {order.status === "deposit_pending" ? <PaymentInstructions order={order} /> : null}
            <OrderSummary order={order} />
            <section className="rounded-card border border-edge bg-sheet p-5">
              <OrderLines quote={order} commissionRate={settings?.supplier_commission_rate} showSplit />
            </section>
          </div>
          <OrderTimeline entries={order.timeline} />
        </div>
      ) : null}
    </div>
  );
}