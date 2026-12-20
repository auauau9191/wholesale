import { useRef } from "react";
import { ArrowUpRight, Search, Ship } from "lucide-react";
import { Go } from "./Go";

const pageSize = 10;
const groups = [
  ["", "All orders"],
  ["processing", "Before shipment"],
  ["shipping", "Shipped"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
  ["unknown", "Status unavailable"],
];

function When({ value, exact = false }) {
  if (!value) return "Date unavailable";
  const dayOnly = value.length === 10;
  const options = dayOnly
    ? { dateStyle: "medium", timeZone: "UTC" }
    : { dateStyle: "medium", ...(exact ? { timeStyle: "short" } : {}) };
  return <time dateTime={value}>{new Date(value).toLocaleString("en-AU", options)}</time>;
}

function quantity(n) {
  return n ? n.toLocaleString("en-AU") + (n === 1 ? " unit" : " units") : "Quantity unavailable";
}

function Freight({ order, unavailable }) {
  const leg = order.shipment;
  if (!leg) {
    const messages = {
      cancelled: "This order is cancelled. There is no active delivery estimate.",
      delivered: "Delivery recorded. See the order history for any recorded delivery date.",
      shipping:
        !order.route || order.route === "Direct delivery"
          ? "Dispatch is recorded. No further delivery update is available."
          : unavailable
            ? "Shipment updates are temporarily unavailable. Refresh to try again."
            : "Dispatch is recorded. Container tracking has not been confirmed.",
      processing: "There is no recorded dispatch for this order.",
      unknown: "Shipment status is unavailable.",
    };
    return <p>{messages[order.group]}</p>;
  }
  return (
    <div className="mp-freight">
      <h3>
        <Ship size={25} aria-hidden="true" />
        {leg.label}
      </h3>
      <dl>
        <div>
          <dt>Container</dt>
          <dd>{leg.reference}</dd>
        </div>
        {leg.etd && (
          <div>
            <dt>Estimated departure</dt>
            <dd>
              <When value={leg.etd} />
            </dd>
          </div>
        )}
        {leg.eta && (
          <div>
            <dt>Estimated arrival at {leg.hub} hub</dt>
            <dd>
              <When value={leg.eta} />
            </dd>
          </div>
        )}
      </dl>
      {leg.estimatePassed ? (
        <p>The estimated arrival date has passed. We’re waiting for a new freight update.</p>
      ) : (
        <p>These updates cover freight to {leg.hub}. Customer delivery is recorded separately.</p>
      )}
    </div>
  );
}

function OrderDetail({ order, unavailable }) {
  if (!order)
    return (
      <section className="mp-page">
        <Go view="orders">← All orders</Go>
        <h1>Order unavailable</h1>
        <p>Check the reference in your order history.</p>
      </section>
    );
  return (
    <div className="mp-detail mp-order-detail">
      <section className="mp-page">
        <Go view="orders">← All orders</Go>
        <h1>
          Order <i>{order.number}</i>
        </h1>
        <h2>{order.product?.name || order.productId || "Archived product"}</h2>
        {order.product && (
          <Go view="product" id={order.productId}>
            View current listing →
          </Go>
        )}
        <dl>
          <div>
            <dt>Placed</dt>
            <dd>
              <When value={order.placed} />
            </dd>
          </div>
          <div>
            <dt>Product code</dt>
            <dd>{order.productId || "Unavailable"}</dd>
          </div>
          <div>
            <dt>Ordered revision</dt>
            <dd>{order.revision || "Unavailable"}</dd>
          </div>
          <div>
            <dt>Colour</dt>
            <dd>{order.colour || "Unlisted"}</dd>
          </div>
          <div>
            <dt>Quantity</dt>
            <dd>{quantity(order.quantity)}</dd>
          </div>
          <div>
            <dt>Delivery route</dt>
            <dd>{order.route || "Unconfirmed"}</dd>
          </div>
        </dl>
      </section>
      <section className="mp-page mp-stock">
        <h2>{order.label}</h2>
        <Freight order={order} unavailable={unavailable} />
        <h3>Order history</h3>
        {order.timeline.length ? (
          <ol className="mp-events">
            {order.timeline.map(({ label, at }, index) => (
              <li key={index}>
                <strong>{label}</strong>
                <When value={at} exact />
              </li>
            ))}
          </ol>
        ) : (
          <p>No dated events are recorded yet.</p>
        )}
        <p className="mp-source">
          Times are local to your device. Updates come from Lotwise records, with no live carrier connection.
        </p>
      </section>
    </div>
  );
}

export function Orders({ history, search, products, filters, setFilters }) {
  const results = useRef(null);
  if (history.isPending || history.isError)
    return (
      <section className="mp-page">
        <h1>
          My <i>orders</i>
        </h1>
        {history.isError ? (
          <>
            <p role="alert">Order history is temporarily unavailable.</p>
            <button onClick={() => history.refetch()}>Try again</button>
          </>
        ) : (
          <>
            <p role="status">Loading your orders…</p>
            <div className="mp-bars" aria-hidden="true" />
          </>
        )}
      </section>
    );
  const { orders, trackingUnavailable } = history.data;
  const catalogue = new Map(products.map((p) => [p.id, p]));
  // Keep the purchased revision and colour even if the live listing changed.
  const rows = orders.map((row) => {
    const product = catalogue.get(row.productId);
    return { ...row, product: product && product.supplier === row.supplier ? product : null };
  });
  if (search.view === "order")
    return (
      <OrderDetail
        order={rows.find((r) => r.unique && r.number === search.id)}
        unavailable={trackingUnavailable}
      />
    );
  const { q, group, page } = filters;
  const terms = q.trim().toLowerCase().split(/\s+/);
  const matches = rows.filter((o) => {
    const fields = [o.number, o.productId, o.product?.name, o.colour, o.shipment?.reference, o.route]
      .join(" ")
      .toLowerCase();
    return (!group || o.group === group) && terms.every((t) => fields.includes(t));
  });
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(page, pages);
  const offset = (current - 1) * pageSize;
  function turn(next) {
    setFilters({ ...filters, page: next });
    results.current.focus();
    results.current.scrollIntoView({ block: "start" });
  }
  return (
    <section className="mp-page">
      <Go>← Catalogue</Go>
      <h1>
        My <i>orders</i>
      </h1>
      <p>Track recorded shipments and review past orders. Open an order for its full history.</p>
      <div className="mp-filters mp-order-filters">
        <label>
          <span>Find an order</span>
          <span className="mp-search">
            <Search aria-hidden="true" size={20} />
            <input
              type="search"
              value={q}
              placeholder="Order, product or container"
              onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })}
            />
          </span>
        </label>
        <label>
          <span>Order status</span>
          <select value={group} onChange={(e) => setFilters({ ...filters, group: e.target.value, page: 1 })}>
            {groups.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => setFilters({ q: "", group: "", page: 1 })}>Clear filters</button>
      </div>
      {trackingUnavailable && (
        <p role="alert">Shipment updates are temporarily unavailable. Refresh to try again.</p>
      )}
      <div className="mp-summary" tabIndex={-1} ref={results}>
        <p role="status">
          {matches.length
            ? offset +
              1 +
              "–" +
              Math.min(offset + pageSize, matches.length) +
              " of " +
              matches.length +
              (matches.length === 1 ? " order" : " orders")
            : "No orders"}
        </p>
        <span>Newest first</span>
      </div>
      {!matches.length && (
        <p className="mp-empty">
          {orders.length ? "Try a different search or clear the filters." : "Your orders will appear here."}
        </p>
      )}
      <ul className="mp-orders">
        {matches.slice(offset, offset + pageSize).map((order, i) => (
          <li key={order.number + "-" + i}>
            <div>
              <small>
                <When value={order.placed} />
              </small>
              <h2>
                {order.unique ? (
                  <Go view="order" id={order.number}>
                    {order.number}
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </Go>
                ) : (
                  order.number || "Reference unavailable"
                )}
              </h2>
              {!order.unique && <p>Reference needs review</p>}
            </div>
            <div>
              <strong>{order.product?.name || order.productId || "Archived product"}</strong>
              <small>{[order.colour, order.revision].filter(Boolean).join(" · ")}</small>
            </div>
            <p>{quantity(order.quantity)}</p>
            <div>
              <strong>{order.label}</strong>
              <small>{order.shipment?.label || order.route || "Route unconfirmed"}</small>
              {order.shipment?.estimatePassed && <small>Awaiting an updated estimate</small>}
            </div>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav className="mp-pagination" aria-label="Order pages">
          <button disabled={current === 1} onClick={() => turn(current - 1)}>
            ← Previous
          </button>
          <span>
            {current} / {pages}
          </span>
          <button disabled={current === pages} onClick={() => turn(current + 1)}>
            Next →
          </button>
        </nav>
      )}
    </section>
  );
}
