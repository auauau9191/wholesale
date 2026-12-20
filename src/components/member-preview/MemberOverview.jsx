import { Bookmark } from "lucide-react";
import { Go } from "./Go";

const date = (value) => new Date(value).toLocaleDateString("en-AU", { dateStyle: "medium", timeZone: "UTC" });

export function SaveProduct({ item, saved }) {
  const included = saved.items.includes(item);
  return (
    <button
      className="mp-save"
      aria-label={"Save " + item.name + " to shortlist"}
      aria-pressed={included}
      onClick={() => saved.toggle(item.id)}
    >
      <Bookmark aria-hidden="true" size={18} fill={included ? "currentColor" : "none"} />
      {included ? "Saved" : "Save"}
    </button>
  );
}

function Models({ items, saved }) {
  return (
    <ul className="mp-models">
      {items.map((item) => (
        <li key={item.id}>
          <div>
            <small>
              {item.category} · {item.id}
            </small>
            <h2>
              <Go view="product" id={item.id}>
                {item.name}
              </Go>
            </h2>
          </div>
          <SaveProduct item={item} saved={saved} />
        </li>
      ))}
    </ul>
  );
}

export function Shortlist({ saved }) {
  return (
    <section className="mp-page">
      <Go>← Catalogue</Go>
      <h1>
        My <i>shortlist</i>
      </h1>
      <p>Saved for this visit. Reloading or leaving the preview clears this list.</p>
      <div className="mp-tools">
        <p role="status">{saved.items.length} saved</p>
        {saved.items.length > 0 && <button onClick={saved.clear}>Clear shortlist</button>}
      </div>
      {saved.items.length ? (
        <Models items={saved.items} saved={saved} />
      ) : (
        <p className="mp-empty">Choose Save on a product page to keep it here.</p>
      )}
    </section>
  );
}

export function Supplier({ supplier, products, saved }) {
  if (!supplier)
    return (
      <section className="mp-page">
        <Go>← Catalogue</Go>
        <h1>Supplier unavailable</h1>
      </section>
    );
  const items = products.filter((p) => p.supplier === supplier.code);
  return (
    <div className="mp-detail mp-profile">
      <section className="mp-page">
        <Go>← Catalogue</Go>
        <h1>
          Supplier <i>{supplier.code}</i>
        </h1>
        <dl>
          <div>
            <dt>Business type</dt>
            <dd>{supplier.type ? supplier.type.replaceAll("_", " ") : "Unlisted"}</dd>
          </div>
          <div>
            <dt>Visit recorded</dt>
            <dd>{supplier.visit ? date(supplier.visit) : "Unconfirmed"}</dd>
          </div>
          <div>
            <dt>Filming recorded</dt>
            <dd>{supplier.filmed ? date(supplier.filmed) : "Unconfirmed"}</dd>
          </div>
        </dl>
        <h2>Recorded visit checks</h2>
        {supplier.checks.length ? (
          <ul className="mp-checks">
            {supplier.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ul>
        ) : (
          <p>No dated visit checks are available for this supplier.</p>
        )}
      </section>
      <section className="mp-page">
        <Go view="saved">My shortlist ({saved.items.length}) →</Go>
        <h2>Listed products</h2>
        <Models items={items} saved={saved} />
      </section>
    </div>
  );
}

function OrderUpdates({ history }) {
  if (history.isPending)
    return (
      <>
        <p role="status">Loading your orders…</p>
        <div aria-hidden="true" className="mp-bars" />
      </>
    );
  if (history.isError)
    return (
      <>
        <p role="alert">Order updates are unavailable.</p>
        <button onClick={() => history.refetch()}>Try again</button>
      </>
    );
  const { orders, trackingUnavailable } = history.data;
  const shipped = orders.filter((o) => o.group === "shipping");
  const alerts = shipped.filter((o) => o.shipment?.estimatePassed);
  return (
    <>
      <Go view="orders">Orders ({orders.length}) →</Go>
      <p>{shipped.length} shipped and awaiting delivery</p>
      {trackingUnavailable && <p role="alert">Shipment updates are temporarily unavailable.</p>}
      {alerts.map((o) => (
        <div key={o.number}>
          <Go view="order" id={o.number}>
            Order {o.number} →
          </Go>
          <p>The {o.shipment.hub} arrival estimate has passed.</p>
        </div>
      ))}
    </>
  );
}

export function Account({ data, history, saved }) {
  const waiting = data.requests.filter((r) => r.awaiting);
  const late = waiting.filter((r) => r.overdue);
  return (
    <div className="mp-detail mp-profile">
      <section className="mp-page">
        <Go>← Catalogue</Go>
        <h1>
          My <i>account</i>
        </h1>
        <dl>
          <div>
            <dt>Membership</dt>
            <dd>Active</dd>
          </div>
          <div>
            <dt>Plan</dt>
            <dd>{data.account.plan || "Unlisted"}</dd>
          </div>
          <div>
            <dt>Paid through</dt>
            <dd>{date(data.account.paidUntil)}</dd>
          </div>
        </dl>
        <Go view="saved">My shortlist ({saved.items.length}) →</Go>
        <p>Saved products stay here until you reload or leave this preview.</p>
      </section>
      <section className="mp-page mp-activity">
        <h2>Updates</h2>
        <Go view="samples">My samples ({data.requests.length}) →</Go>
        <p>
          {waiting.length} awaiting a decision{late.length ? " · " + late.length + " overdue" : ""}
        </p>
        <OrderUpdates history={history} />
      </section>
    </div>
  );
}
