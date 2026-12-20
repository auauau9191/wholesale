import React, { useEffect, useRef, useState } from "react";
import { Bookmark, ChevronRight, RefreshCw, TrendingUp } from "lucide-react";
import { expansionAction, expansionPage } from "../services/field/api.js";
import { Details, Changes, label } from "./Details.jsx";
import { PlanEditor, PlanList } from "./Plans.jsx";
import { StockReview, ReviewList } from "./Portfolio.jsx";
import "./expansion.css";

function issue(t, error) {
  const copy = {
    stale: [
      "This record changed. Refresh and review it again.",
      "Kayıt değişti. Yenileyip tekrar inceleyin.",
    ],
    access: ["Your assignment does not allow this action.", "Bu işlem için yetkiniz yok."],
    missing: ["This product is no longer listed.", "Bu ürün artık listede değil."],
    pending: ["A proposal is already waiting for review.", "İnceleme bekleyen bir öneri var."],
    invalid: ["Check the required fields.", "Gerekli alanları kontrol edin."],
    verification: ["A new verification is required.", "Yeni doğrulama gerekiyor."],
  };
  return t(
    ...(copy[error] || [
      "Could not load the latest records. Try again.",
      "Güncel kayıtlar alınamadı. Tekrar deneyin.",
    ]),
  );
}
function Catalogue({ t, result, query, load }) {
  const { summary: s, items, role } = result;
  return (
    <>
      <div className="ex-metrics">
        {[
          [t("Categories", "Kategoriler"), s.category_count],
          [t("Suppliers", "Tedarikçiler"), s.suppliers],
          [t("Products", "Ürünler"), s.products],
        ].map(([text, n]) => (
          <div key={text}>
            <span>{text}</span>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      {role === "review" && (
        <details className="ex-coverage">
          <summary>
            {t("Categories meeting launch target", "Açılış hedefine ulaşan kategoriler")} · {s.covered} / 40
          </summary>
          <p>
            {t(
              "Each needs three suppliers with at least three selected models each.",
              "Her kategoride en az üçer seçili modeli olan üç tedarikçi gerekir.",
            )}
          </p>
          {s.categories.map((c) => (
            <div className="between" key={c.category}>
              {c.category}
              <b>{c.qualified} / 3</b>
            </div>
          ))}
        </details>
      )}
      <form
        key={JSON.stringify(query)}
        className="ex-filter"
        onSubmit={(e) => {
          e.preventDefault();
          load({ ...Object.fromEntries(new FormData(e.currentTarget)), saved: query.saved || "0" });
        }}
      >
        <label>
          {t("Category", "Kategori")}
          <select name="category" defaultValue={query.category || ""}>
            <option value="">{t("All categories", "Tüm kategoriler")}</option>
            {s.categories.map((c) => (
              <option key={c.category} value={c.category}>
                {c.category} ({c.products})
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Product or supplier", "Ürün veya tedarikçi")}
          <input type="search" name="search" maxLength={120} defaultValue={query.search || ""} />
        </label>
        <button className="primary">{t("Filter", "Filtrele")}</button>
      </form>
      <div className="between">
        <h2>
          {t("Matching products", "Eşleşen ürünler")} · {s.matches}
        </h2>
        {(query.search || query.category) && (
          <button className="plain" type="button" onClick={() => load({ saved: query.saved || "0" })}>
            {t("Clear filters", "Filtreleri temizle")}
          </button>
        )}
      </div>
      {!items.length && <p className="empty">{t("No matching products.", "Eşleşen ürün yok.")}</p>}
      {items.map((i) => (
        <button className="ex-item" key={i.spec} onClick={() => load({ spec: i.spec })}>
          <span>
            <strong>{i.name}</strong>
            <small>
              {i.display_name} · {i.variant} · {i.revision}
            </small>
            <small>
              {i.statuses.map((k) => label(t, k)).join(" · ") ||
                t("No active supply route", "Aktif tedarik yolu yok")}
            </small>
            {i.alert && (
              <span className="ex-signal">
                <TrendingUp />
                {t("Search interest rising", "Arama ilgisi artıyor")}
              </span>
            )}
          </span>
          <span className="row">
            {i.saved && <Bookmark aria-label={t("Saved", "Kaydedildi")} />}
            <ChevronRight aria-hidden="true" />
          </span>
        </button>
      ))}
    </>
  );
}

export default function Expansion({ t, back, expired, online }) {
  const [result, show] = useState(null),
    [query, select] = useState({}),
    [busy, work] = useState(false),
    [error, fail] = useState("");
  const previous = useRef({}),
    attempt = useRef(null),
    sequence = useRef(0);
  const changes = query.tab === "changes",
    plans = query.tab === "plans",
    portfolio = query.tab === "portfolio",
    saved = query.saved === "1",
    detail = !!query.spec;
  const page = query.page || 1;
  async function load(next, command) {
    const serial = ++sequence.current;
    work(true);
    fail("");
    try {
      if (command) {
        const key = JSON.stringify(command);
        if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
        await expansionAction(
          ["save", "plan"].includes(command.action) ? command : { ...command, id: attempt.current.id },
        );
      }
      const res = await expansionPage(next);
      if (serial !== sequence.current) return;
      if (next.spec && !detail) previous.current = query;
      show(res);
      select(next);
      attempt.current = null;
      window.scrollTo(0, 0);
    } catch (e) {
      if (serial !== sequence.current) return;
      if (["session", "denied"].includes(e.message)) {
        expired();
        return;
      }
      if (!command || ["access", "missing"].includes(e.message)) show(null);
      fail(e.message);
    } finally {
      if (serial === sequence.current) work(false);
    }
  }
  useEffect(() => {
    if (online) load(query);
    else {
      show(null);
      work(false);
    }
    return () => {
      sequence.current++;
    };
  }, [online]);
  const send = (command) => {
    const next =
      command.action === "propose"
        ? { tab: "changes" }
        : command.action === "plan" && !command.document
          ? { tab: "plans" }
          : query;
    return load(next, command);
  };
  const tab = saved ? "saved" : query.tab || "catalogue";
  const tabs = [
    ["catalogue", t("Catalogue", "Katalog")],
    ...(result?.role === "buyer"
      ? [
          ["saved", t("My shortlist", "Listem")],
          ["plans", t("My plans", "Planlarım")],
        ]
      : [["changes", t("Supplier updates", "Tedarikçi güncellemeleri")]]),
    ...(result?.role === "review" ? [["portfolio", t("Stock reviews", "Stok incelemeleri")]] : []),
  ];
  return (
    <section className="expansion">
      <div className="between">
        <button
          className="plain"
          disabled={busy}
          onClick={() => (detail && online && result ? load(previous.current) : back())}
        >
          ←{" "}
          {detail && online && result
            ? t("Back to list", "Listeye dön")
            : t("Factory visits", "Fabrika ziyaretleri")}
        </button>
        <button disabled={!online || busy} onClick={() => load(result ? query : {})}>
          <RefreshCw />
          {t("Refresh", "Yenile")}
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {issue(t, error)}
        </p>
      )}
      {!online ? (
        <p>{t("Reconnect to view the catalogue.", "Kataloğu görmek için internete bağlanın.")}</p>
      ) : !result ? (
        busy && <div className="loading" aria-busy="true" />
      ) : (
        <fieldset disabled={busy} aria-busy={busy}>
          {detail ? (
            plans ? (
              <PlanEditor
                key={query.spec + "-" + result.items[0].version}
                t={t}
                item={result.items[0]}
                send={send}
              />
            ) : portfolio ? (
              <StockReview {...{ t, result, send }} />
            ) : (
              <Details t={t} item={result.items[0]} role={result.role} send={send} load={load} />
            )
          ) : (
            <>
              <h1>{t("Launch catalogue", "Açılış kataloğu")}</h1>
              <p>
                {result.role === "supplier"
                  ? t(
                      "Your selected products. Proposed changes require review.",
                      "Seçili ürünleriniz. Önerilen değişiklikler incelenir.",
                    )
                  : t(
                      "Selected products and current warehouse availability.",
                      "Seçili ürünler ve güncel depo durumu.",
                    )}
              </p>
              <nav
                className={tabs.length === 3 ? "ex-three" : undefined}
                aria-label={t("Catalogue views", "Katalog görünümleri")}
              >
                {tabs.map(([key, text]) => (
                  <button
                    key={key}
                    aria-current={key === tab ? "page" : undefined}
                    onClick={() =>
                      load(key === "catalogue" ? {} : key === "saved" ? { saved: "1" } : { tab: key })
                    }
                  >
                    {text}
                  </button>
                ))}
              </nav>
              {plans ? (
                <PlanList t={t} items={result.items} load={load} />
              ) : portfolio ? (
                <ReviewList t={t} items={result.items} load={load} />
              ) : changes ? (
                <Changes {...{ t, items: result.items, send }} />
              ) : (
                <Catalogue {...{ t, result, query, load }} />
              )}
            </>
          )}
          {(page > 1 || result.more || result.pages > 1) && (
            <div className="between ex-pages">
              <button disabled={page <= 1} onClick={() => load({ ...query, page: page - 1 })}>
                {t("Previous", "Önceki")}
              </button>
              <span>
                {t("Page", "Sayfa")} {page}
                {result.pages !== undefined && " / " + result.pages}
              </span>
              <button
                disabled={result.pages === undefined ? !result.more : page >= result.pages}
                onClick={() => load({ ...query, page: page + 1 })}
              >
                {t("Next", "Sonraki")}
              </button>
            </div>
          )}
        </fieldset>
      )}
    </section>
  );
}
