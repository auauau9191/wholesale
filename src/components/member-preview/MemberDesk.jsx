import { Go } from "./Go";
import { Orders } from "./Orders";
import { Account, SaveProduct, Shortlist, Supplier } from "./MemberOverview";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Plus, Search } from "lucide-react";

const limit = 4;
const pageSize = 12;
const number = (n) => n.toLocaleString("en-AU");
const date = (value) =>
  new Date(value).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const quantity = (item) => (item.moq ? number(item.moq) + (item.moq === 1 ? " unit" : " units") : "Unlisted");
const lead = (item) => (item.days ? item.days + (item.days === 1 ? " day" : " days") : "Unlisted");
const sample = (item) =>
  item.samples
    ? number(item.samples) + (item.samples === 1 ? " sample" : " samples")
    : "No confirmed samples";
const evidence = (item) =>
  item.spec
    ? item.revision + " · signed " + date(item.spec.signed)
    : (item.revision ? item.revision + " · " : "") + "Signature unconfirmed";

function ProductLink({ item }) {
  return (
    <Go view="product" id={item.id}>
      {item.name}
      <ArrowUpRight aria-hidden="true" size={19} />
    </Go>
  );
}

function Toggle({ item, selection }) {
  const selected = selection.items.includes(item);
  const full = !selected && selection.items.length >= limit;
  return (
    <button
      className="mp-toggle"
      aria-pressed={selected}
      disabled={full}
      aria-label={"Compare " + item.name + " " + item.id}
      onClick={() => selection.toggle(item.id)}
    >
      {selected ? <Check aria-hidden="true" size={17} /> : <Plus aria-hidden="true" size={17} />}
      {selected ? "Added" : full ? "List full" : "Compare"}
    </button>
  );
}

function Intro({ products }) {
  const suppliers = new Set(products.map((p) => p.supplier)).size;
  const available = products.filter((p) => p.samples).length;
  return (
    <div className="mp-intro">
      <div>
        <p>
          {number(products.length)} {products.length === 1 ? "product" : "products"} &nbsp; / &nbsp;{" "}
          {suppliers} {suppliers === 1 ? "supplier" : "suppliers"}
        </p>
        <h1>
          The <i>catalogue</i>
        </h1>
        <p>
          Compare production times, order minimums and signed specifications. Check which samples are in
          Australia.
        </p>
      </div>
      <figure>
        <img
          alt=""
          src="/media/images/hub-orange-racking-800.jpg"
          srcSet="/media/images/hub-orange-racking-800.jpg 800w, /media/images/hub-orange-racking.jpg 1600w"
          sizes="(min-width: 800px) 50vw, 100vw"
        />
        <div className="mp-label">
          <strong>{number(available)}</strong> {available === 1 ? "product" : "products"} with samples
        </div>
        <figcaption>Illustrative photograph</figcaption>
      </figure>
    </div>
  );
}

const initial = { q: "", code: "", ready: false, page: 1 };

function Catalogue({ products, selection, filters, setFilters, saved }) {
  const { q, code, ready, page } = filters;
  const change = (patch) => setFilters({ ...filters, ...patch, page: 1 });
  const categories = [...new Map(products.map((p) => [p.code, p.category]))].sort((a, b) =>
    a[1].localeCompare(b[1]),
  );
  const terms = q.toLowerCase().trim().split(/\s+/);
  const matches = products.filter((p) => {
    if ((code && p.code !== code) || (ready && !p.samples)) return false;
    const haystack = [p.name, p.id, p.supplier, p.category, ...p.colours, p.spec?.materials]
      .join(" ")
      .toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const results = useRef(null);
  function turn(next) {
    setFilters({ ...filters, page: next });
    results.current.focus();
    results.current.scrollIntoView({ block: "start" });
  }
  return (
    <>
      <Intro products={products} />
      <section className="mp-page" aria-label="Browse products">
        <div className="mp-filters">
          <label>
            <span>Find a product</span>
            <span className="mp-search">
              <Search aria-hidden="true" size={20} />
              <input
                type="search"
                value={q}
                placeholder="Name, colour or code"
                onChange={(e) => change({ q: e.target.value })}
              />
            </span>
          </label>
          <label>
            <span>Category</span>
            <select value={code} onChange={(e) => change({ code: e.target.value })}>
              <option value="">All categories</option>
              {categories.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="mp-check">
            <input type="checkbox" checked={ready} onChange={(e) => change({ ready: e.target.checked })} />
            With samples
          </label>
          <button onClick={() => setFilters(initial)}>Clear filters</button>
        </div>
        <div className="mp-summary" tabIndex={-1} ref={results}>
          <p role="status">
            {matches.length
              ? start +
                1 +
                "–" +
                Math.min(start + pageSize, matches.length) +
                " of " +
                number(matches.length) +
                " products"
              : "No products"}
          </p>
          <Go view="saved">My shortlist ({saved.items.length}) →</Go>
          <Go view="compare">
            Compare {selection.items.length} of {limit} →
          </Go>
        </div>
        {selection.items.length === limit && (
          <p role="status">Comparison full. Remove a product to add another.</p>
        )}
        {!matches.length && (
          <p className="mp-empty">
            {products.length
              ? "Try a different search or clear the filters."
              : "There are no published products for this account yet."}
          </p>
        )}
        <ul className="mp-products">
          {matches.slice(start, start + pageSize).map((item) => (
            <li key={item.id}>
              <div>
                <small>
                  {item.category} · {item.id}
                </small>
                <h2>
                  <ProductLink item={item} />
                </h2>
              </div>
              <p>
                <small>Minimum order</small>
                {quantity(item)}
              </p>
              <p>
                <small>Production</small>
                {lead(item)}
              </p>
              <p>
                <small>{item.spec ? "Signed " + item.revision : "Signature unconfirmed"}</small>
                <span>{sample(item)}</span>
              </p>
              <Toggle item={item} selection={selection} />
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav className="mp-pagination" aria-label="Product pages">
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
    </>
  );
}

function Facts({ item }) {
  const facts = [
    ["Supplier", item.supplier + (item.type ? " · " + item.type.replaceAll("_", " ") : "")],
    ["Visit recorded", item.visit && date(item.visit)],
    ["Minimum order", quantity(item)],
    ["Production", lead(item)],
    ["Colours", item.colours.join(", ")],
    ["Specification", evidence(item)],
    ["Materials", item.spec?.materials],
    ["Dimensions (mm)", item.spec?.dimensions],
    ["Weight", item.spec?.weight && number(item.spec.weight) + " g"],
    ["Finish", item.spec?.finish],
    ["Packaging", item.spec?.packaging],
  ];
  return (
    <dl>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || "Unlisted"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Listing({ item, selection, saved }) {
  if (!item)
    return (
      <div className="mp-page">
        <h1>Product unavailable</h1>
        <Go>Return to catalogue</Go>
      </div>
    );
  return (
    <div className="mp-detail">
      <section className="mp-page">
        <Go>← Catalogue</Go>
        <h1>{item.name}</h1>
        <p>
          {item.category} · {item.id}
        </p>
        <div className="mp-tools">
          <SaveProduct item={item} saved={saved} />
          <Go view="saved">My shortlist ({saved.items.length}) →</Go>
        </div>
        <div className="mp-tools">
          <Toggle item={item} selection={selection} />
          <Go view="compare">Compare ({selection.items.length}) →</Go>
        </div>
        <Go view="supplier" id={item.supplier}>
          Supplier {item.supplier} and visit checks →
        </Go>
        <Facts item={item} />
      </section>
      <section className="mp-stock mp-page">
        <p>Australian sample stock</p>
        <h2>{sample(item)}</h2>
        {item.availability.length > 0 ? (
          <>
            <dl>
              {item.availability.map(({ hub, colour, count }) => (
                <div key={hub + ":" + colour}>
                  <dt>
                    {hub === "BNE" ? "Brisbane" : "Sydney"} · {colour}
                  </dt>
                  <dd>{number(count)}</dd>
                </div>
              ))}
            </dl>
            <p>
              The recorded quality check matches {item.revision}. Stock can change. No units are reserved
              here.
            </p>
          </>
        ) : (
          <p>
            {item.spec
              ? "No units currently meet the sample checks for this revision."
              : "A current signed specification with a document reference is needed to confirm stock."}
          </p>
        )}
        <Go view="samples">My samples →</Go>
      </section>
    </div>
  );
}

function Comparison({ selection }) {
  return (
    <section className="mp-page">
      <Go>← Catalogue</Go>
      <h1>
        Compare <i>products</i>
      </h1>
      <div className="mp-tools">
        <p role="status">
          {selection.items.length} of {limit} selected for this session
        </p>
        {selection.items.length > 0 && <button onClick={selection.clear}>Clear comparison</button>}
      </div>
      {!selection.items.length ? (
        <p className="mp-empty">Choose Compare beside a product in the catalogue to see its details here.</p>
      ) : (
        <div className="mp-columns">
          {selection.items.map((item) => (
            <article key={item.id}>
              <header>
                <small>{item.id}</small>
                <h2>
                  <ProductLink item={item} />
                </h2>
                <p>{sample(item)}</p>
                <button aria-label={"Remove " + item.name} onClick={() => selection.toggle(item.id)}>
                  Remove
                </button>
              </header>
              <Facts item={item} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Samples({ requests }) {
  const [onlyDue, setOnlyDue] = useState(false);
  const shown = onlyDue ? requests.filter((r) => r.awaiting) : requests;
  return (
    <section className="mp-page">
      <Go>← Catalogue</Go>
      <h1>
        My <i>samples</i>
      </h1>
      <div className="mp-tools">
        <p role="status">
          {shown.length} {shown.length === 1 ? "request" : "requests"}
        </p>
        <label className="mp-check">
          <input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} />
          Awaiting my decision
        </label>
      </div>
      {!shown.length && (
        <p className="mp-empty">
          {onlyDue ? "No samples are waiting for a decision." : "Your sample history will appear here."}
        </p>
      )}
      <ul className="mp-requests">
        {shown.map((r, i) => (
          <li key={r.number + "-" + i}>
            <div>
              <small>
                {r.number} · {r.productId}
              </small>
              <h2>
                {r.name ? <ProductLink item={{ id: r.productId, name: r.name }} /> : "Archived product"}
              </h2>
            </div>
            <div>
              <strong>{r.status}</strong>
              {r.awaiting && (
                <p>
                  {r.due
                    ? (r.overdue ? "Decision overdue since " : "Decision due ") + date(r.due)
                    : "Awaiting your decision"}
                </p>
              )}
            </div>
            <div>
              {r.dispatched && <p>Sent {date(r.dispatched)}</p>}
              {r.delivered && <p>Delivered {date(r.delivered)}</p>}
              {r.tracking && (
                <p>
                  {r.carrier || "Tracking"} · {r.tracking}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MemberDesk({ data, search, history, refreshing, refresh, logout }) {
  const [orderFilters, setOrderFilters] = useState({ q: "", group: "", page: 1 });
  const [bookmarks, setBookmarks] = useState([]);
  const [ids, setIds] = useState([]);
  const [filters, setFilters] = useState(initial);
  const { view, id } = search;
  const { products, requests } = data;
  const saved = {
    items: products.filter((p) => bookmarks.includes(p.id)),
    toggle: (id) =>
      setBookmarks((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id])),
    clear: () => setBookmarks([]),
  };
  const ordersChecked = ["orders", "order", "account"].includes(view) && history.data && !history.isError;
  const main = useRef(null);
  useEffect(() => {
    main.current.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [view, id]);
  const items = ids.map((key) => products.find((p) => p.id === key)).filter(Boolean);
  const selection = {
    items,
    clear: () => setIds([]),
    toggle: (key) => {
      const current = items.map((item) => item.id);
      setIds(current.includes(key) ? current.filter((v) => v !== key) : [...current, key].slice(0, limit));
    },
  };
  return (
    <>
      <header className="mp-header">
        <Go className="mp-brand">Lotwise</Go>
        <nav aria-label="Member">
          <Go aria-current={["catalogue", "product"].includes(view) ? "page" : undefined}>Catalogue</Go>
          <Go view="compare" aria-current={view === "compare" ? "page" : undefined}>
            Compare ({items.length})
          </Go>
          <Go view="samples" aria-current={view === "samples" ? "page" : undefined}>
            My samples
          </Go>
          <Go view="orders" aria-current={["order", "orders"].includes(view) ? "page" : undefined}>
            Orders
          </Go>
        </nav>
        <button onClick={logout}>Sign out</button>
      </header>
      <aside className="mp-context" aria-label="Preview status">
        <Go view="account" aria-current={view === "account" ? "page" : undefined}>
          My account
        </Go>
        <span>{data.demo ? "Demo · " : ""}Read-only preview</span>
        <button onClick={refresh} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </aside>
      <main ref={main} tabIndex={-1}>
        {view === "catalogue" && <Catalogue {...{ products, selection, filters, setFilters, saved }} />}
        {view === "account" && <Account {...{ data, history, saved }} />}
        {view === "supplier" && (
          <Supplier supplier={data.suppliers.find((s) => s.code === id)} {...{ products, saved }} />
        )}
        {view === "saved" && <Shortlist saved={saved} />}
        {view === "product" && (
          <Listing item={products.find((p) => p.id === id)} selection={selection} saved={saved} />
        )}
        {view === "compare" && <Comparison selection={selection} />}
        {view === "samples" && <Samples requests={requests} />}
        {["orders", "order"].includes(view) && (
          <Orders {...{ history, search, products }} filters={orderFilters} setFilters={setOrderFilters} />
        )}
      </main>
      <footer>
        {ordersChecked ? "Orders checked " : "Catalogue checked "}
        {new Date(ordersChecked ? history.data.checkedAt : data.checkedAt).toLocaleString("en-AU", {
          dateStyle: "medium",
          timeStyle: "short",
        })}{" "}
        · Local time
      </footer>
    </>
  );
}
