import React, { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Facts, money, date, label } from "./Details.jsx";

function Batches({ t, batches }) {
  return (
    <div className="ex-pair">
      {batches.map((b) => (
        <article className="ex-panel" key={b.code}>
          <strong>{b.code}</strong>
          <Facts
            rows={[
              [
                t("Opening cash", "Başlangıç tutarı"),
                b.cash === null ? t("Incomplete", "Eksik") : money(b.cash),
              ],
              [
                t("Cost per sale unit", "Satış birimi maliyeti"),
                b.perReady === null ? "—" : money(b.perReady),
              ],
              [
                t("Wholesale per unit", "Birim toptan fiyatı"),
                b.wholesale === null ? "—" : money(b.wholesale),
              ],
              [t("Planned margin", "Planlanan marj"), b.margin === null ? "—" : b.margin.toFixed(2) + "%"],
              [t("Ready now", "Hazır stok"), b.available],
              [t("Held", "Ayrılan"), b.held],
              [t("In transit", "Yolda"), b.incoming],
              [t("Free samples", "Ücretsiz numuneler"), b.free],
              [
                t("Net shipped units", "Net sevk adedi"),
                b.shipped ?? t("Insufficient data", "Veri yetersiz"),
              ],
            ]}
          />
          {b.positions.map((p) => (
            <div className="ex-location" key={p.code}>
              <small>
                {p.hub} · {p.code}
              </small>
              <div className="between">
                <span>{label(t, p.stage)}</span>
                <b>
                  {t("Allocated", "Ayrılan adet")} · {p.quantity}
                </b>
              </div>
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
export function ReviewList({ t, items, load }) {
  return (
    <section>
      <h2>{t("Stock reviews", "Stok incelemeleri")}</h2>
      <p>
        {t(
          "Pending reviews appear first. Open a catalogue product to start a review.",
          "Önce bekleyen incelemeler gösterilir. İnceleme başlatmak için katalogdan ürün açın.",
        )}
      </p>
      {!items.length && <p className="empty">{t("No stock reviews yet.", "Henüz stok incelemesi yok.")}</p>}
      {items.map((r) => (
        <button key={r.id} className="ex-item" onClick={() => load({ tab: "portfolio", spec: r.spec })}>
          <span>
            <strong>
              {r.name || r.spec} · {label(t, r.intent)}
            </strong>
            <small>
              {date(r.created_at)} · {label(t, r.cycle)} · {label(t, r.outcome || "pending")}
            </small>
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      ))}
    </section>
  );
}

function Recommendation({ t, result, send }) {
  const [intent, select] = useState("retain");
  const [contact, include] = useState(false);
  function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (k) => form.get(k)?.trim() || null;
    send({
      action: "recommend",
      spec: result.spec,
      stamp: result.stamp,
      version: result.items[0]?.version ?? 0,
      proposal: {
        cycle: get("cycle"),
        intent,
        quantity: intent === "restock" ? Number(get("quantity")) : null,
        reason: get("reason"),
        contact: contact
          ? {
              reference: get("reference"),
              contacted: get("contacted"),
              responded: get("responded"),
              offer: get("offer"),
              terms: get("terms"),
            }
          : null,
      },
    });
  }
  return (
    <form onSubmit={submit} autoComplete="off">
      <h2>{t("Propose a stock decision", "Stok kararı öner")}</h2>
      <div className="grid">
        <label>
          {t("Review cycle", "İnceleme dönemi")}
          <select name="cycle">
            {["weekly", "monthly", "seasonal"].map((k) => (
              <option value={k} key={k}>
                {label(t, k)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Recommendation", "Öneri")}
          <select name="intent" value={intent} onChange={(e) => select(e.target.value)}>
            {["retain", "restock", "rotate"].map((k) => (
              <option value={k} key={k}>
                {label(t, k)}
              </option>
            ))}
          </select>
        </label>
        {intent === "restock" && (
          <label>
            {t("Units to restock", "Tedarik adedi")}
            <input type="number" required name="quantity" min={1} max={1000000} />
          </label>
        )}
        <label className="wide">
          {t("Reason", "Gerekçe")}
          <textarea name="reason" required minLength={2} maxLength={240} />
        </label>
      </div>
      <label>
        {t("Supplier contact", "Tedarikçi görüşmesi")}
        <select
          name="contact"
          value={contact ? "yes" : "no"}
          onChange={(e) => include(e.target.value === "yes")}
        >
          <option value="no">{t("No record", "Kayıt yok")}</option>
          <option value="yes">{t("Include contact record", "Görüşme kaydı ekle")}</option>
        </select>
      </label>
      {contact && (
        <div className="grid">
          <label>
            {t("Contact reference", "Görüşme referansı")}
            <input name="reference" required minLength={2} maxLength={240} />
          </label>
          <label>
            {t("Offer reference", "Teklif referansı")}
            <input name="offer" minLength={2} maxLength={240} />
          </label>
          <label>
            {t("Contact date", "Görüşme tarihi")}
            <input name="contacted" required type="date" />
          </label>
          <label>
            {t("Response date", "Yanıt tarihi")}
            <input name="responded" type="date" />
          </label>
          <label className="wide">
            {t("Terms discussed", "Görüşülen koşullar")}
            <input name="terms" minLength={2} maxLength={240} />
          </label>
        </div>
      )}
      <button className="primary">{t("Request independent review", "Bağımsız inceleme iste")}</button>
    </form>
  );
}

export function StockReview({ t, result, send }) {
  const { listing, batches, items, spec, page } = result;
  return (
    <>
      <h1>{t("Batch comparison", "Parti karşılaştırması")}</h1>
      <p>
        {listing
          ? [listing.name, listing.variant, listing.revision].join(" · ")
          : spec + " · " + t("No longer listed", "Listeden kaldırıldı")}
      </p>
      <p>
        {t(
          "Costs belong to the original purchase. Planned margin assumes all sale units sell. Net shipments exclude returns and require five buyers.",
          "Maliyetler ilk alıma aittir. Planlanan marj, satış stokunun tamamının satılacağını varsayar. Net sevkiyat iadeleri hariç tutar ve beş alıcı gerektirir.",
        )}
      </p>
      {!batches.length && <p className="empty">{t("No batches recorded.", "Parti kaydı yok.")}</p>}
      <Batches {...{ t, batches }} />
      <p className="warning">
        {t(
          "Rehearsal only. Decisions do not place orders, move stock or change listings.",
          "Yalnızca prova. Kararlar sipariş oluşturmaz, stok taşımaz ve kataloğu değiştirmez.",
        )}
      </p>
      {page === 1 && listing && (!items.length || items[0].outcome) && (
        <Recommendation key={result.stamp} {...{ t, result, send }} />
      )}
      <h2>{t("Review history", "İnceleme geçmişi")}</h2>
      {!items.length && <p className="empty">{t("No proposals yet.", "Henüz öneri yok.")}</p>}
      {items.map((r) => {
        const p = r.proposal,
          c = p.contact;
        return (
          <article key={r.id} className="ex-change">
            <div className="between">
              <strong>
                {label(t, p.intent)} {p.quantity ?? ""} · {label(t, p.cycle)}
              </strong>
              <b>{label(t, r.outcome || "pending")}</b>
            </div>
            <p>
              {date(r.created_at)} · {p.reason}
            </p>
            {c && (
              <Facts
                rows={[
                  [t("Contact", "Görüşme"), c.reference + " · " + c.contacted],
                  [
                    t("Response", "Yanıt"),
                    c.responded
                      ? c.responded + " · " + r.days + " " + t("days", "gün")
                      : t("Waiting", "Bekliyor"),
                  ],
                  [t("Offer", "Teklif"), c.offer ?? "—"],
                  [t("Terms", "Koşullar"), c.terms ?? "—"],
                ]}
              />
            )}
            <details className="ex-coverage">
              <summary>{t("Batches when proposed", "Öneri anındaki partiler")}</summary>
              <Batches t={t} batches={r.snapshot} />
            </details>
            {r.outcome && (
              <p>
                {date(r.recorded_at)} · {r.reason}
              </p>
            )}
            {!r.outcome && !r.current && (
              <p className="warning">
                {t(
                  "Stock or listing changed. Return this proposal for a fresh review.",
                  "Stok veya ürün kaydı değişti. Yeniden inceleme için öneriyi geri gönderin.",
                )}
              </p>
            )}
            {r.canDecide && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const outcome = e.nativeEvent.submitter?.value;
                  if (outcome)
                    send({
                      action: "assess",
                      spec,
                      recommendation: r.id,
                      outcome,
                      reason: new FormData(e.currentTarget).get("decision"),
                    });
                }}
              >
                <label>
                  {t("Decision reason", "Karar gerekçesi")}
                  <input name="decision" required minLength={2} maxLength={240} />
                </label>
                <div className="row">
                  {r.current && (
                    <button className="primary" value="approve">
                      {t("Approve proposal", "Öneriyi onayla")}
                    </button>
                  )}
                  <button value="return">{t("Return proposal", "Öneriyi geri gönder")}</button>
                </div>
              </form>
            )}
          </article>
        );
      })}
    </>
  );
}
