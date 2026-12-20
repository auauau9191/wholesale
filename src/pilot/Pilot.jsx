import React, { useEffect, useRef, useState } from "react";
import { RefreshCw, ChevronRight } from "lucide-react";
import { pilotBoard, recordPilot } from "../services/field/api.js";
import { word, stage, problem } from "./words.js";
import "./pilot.css";

const aud = new Intl.NumberFormat("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => (n == null ? "—" : "A$" + aud.format(n / 100));
const date = (x) => new Date(x).toLocaleString();
const payments = ["deposit", "balance", "supplierDeposit", "supplierBalance", "refund", "recovery"];
const localName = (t, local) =>
  local ? t("Australian stock", "Avustralya stoku") : t("China production", "Çin üretimi");

function Quote({ item, t }) {
  const { quote: q, review, freight } = item;
  if (q.issues.includes("terms")) return <p className="warning">{word(t, "terms")}</p>;
  return (
    <>
      <div className="pilot-overview">
        <div>
          <span>{t("Total cash cost", "Toplam nakit maliyet")}</span>
          <strong>{money(q.cash)}</strong>
        </div>
        <div>
          <span>{t("Per unit", "Birim başına")}</span>
          <strong>{money(q.perUnit)}</strong>
        </div>
      </div>
      <div className="pilot-totals">
        <div>
          <span>{t("Payable to Lotwise", "Lotwise’a ödenecek")}</span>
          <b>{money(q.payable)}</b>
        </div>
        <div>
          <span>{word(t, "direct")}</span>
          <b>{money(q.direct)}</b>
        </div>
        {!q.local && (
          <>
            <div>
              <span>{word(t, "deposit")}</span>
              <b>{money(q.deposit)}</b>
            </div>
            <div>
              <span>{word(t, "balance")}</span>
              <b>{money(q.balance)}</b>
            </div>
          </>
        )}
        {q.credit > 0 && (
          <>
            <div>
              <span>{t("Reviewed GST credit", "İncelenen GST indirimi")}</span>
              <b>{money(q.credit)}</b>
            </div>
            <div>
              <span>{t("After reviewed credit", "İndirim sonrası")}</span>
              <b>{money(q.afterCredit)}</b>
            </div>
          </>
        )}
      </div>
      {q.issues.length > 0 && <p className="warning">{q.issues.map((k) => word(t, k)).join(" · ")}</p>}
      <details className="pilot-block" open>
        <summary>{t("Itemised charges", "Maliyet kalemleri")}</summary>
        <div className="pilot-totals">
          {q.lines.map((line) => (
            <div key={line.key}>
              <span>
                {word(t, line.key)}
                {line.payee && <small>{word(t, line.payee)}</small>}
              </span>
              <b>{money(line.cents)}</b>
            </div>
          ))}
        </div>
        {!q.local && (
          <p>
            {t(
              "The supplier pays a 5% goods commission from its balance",
              "Tedarikçi, ürün tutarının %5’ini bakiyesinden komisyon olarak öder",
            )}{" "}
            · {money(q.commission)}
          </p>
        )}
      </details>
      <details className="pilot-block">
        <summary>{t("Offer and fulfilment", "Teklif ve teslimat")}</summary>
        <p>
          {item.written || "—"} · {q.priceList} · {item.supplier} · {item.spec}
          <br />
          {t("Sample", "Numune")} · {item.tag} {item.batch && " · " + item.batch}
          <br />
          {t("Minimum", "Asgari")} {q.moq} · {t("Increment", "Artış")} {q.increment}
          <br />
          {t("Postcode", "Posta kodu")} {q.postcode} · {date(item.issued)} → {date(item.expires)}
        </p>
        {freight && (
          <p>
            {freight.from} → {freight.to} · {freight.method} · {freight.load} · {freight.term}
            <br />
            {t("Estimated days", "Tahmini gün")} · {freight.deliveryDays}
            <br />
            {t("Updated", "Güncellendi")} · {date(freight.updated)}
            <br />
            {t("Valid until", "Geçerlilik")} · {date(freight.validUntil)}
            <br />
            {t("Includes", "Dahil")} · {freight.included}
            <br />
            {t("Extras", "Ek ücretler")} · {freight.extras}
          </p>
        )}
        {review?.freight && (
          <div className="pilot-totals">
            <p>
              {review.freight.partner} · {review.freight.agreement} · {review.freight.benchmark.source}
            </p>
            {[
              [t("Minimum", "En düşük"), "minimum"],
              [t("Average", "Ortalama"), "average"],
              [t("Contract", "Sözleşme"), "contract"],
              [t("Ceiling", "Üst limit"), "ceiling"],
            ].map(([label, k]) => (
              <div key={k}>
                <span>{label}</span>
                <b>{money(review.freight.benchmark[k])}</b>
              </div>
            ))}
          </div>
        )}
        {review?.customs && (
          <p>
            {review.customs.classification} · {review.customs.origin} · {review.customs.originEvidence}
            <br />
            {review.customs.brokerReview} · {date(review.customs.updated)} → {date(review.customs.validUntil)}
            <br />
            {review.customs.preference} · {review.customs.standards} · {review.customs.biosecurity}
            <br />
            {review.customs.restrictions} · {review.customs.documents}
          </p>
        )}
      </details>
    </>
  );
}

function Step({ action, t, item, onRecord }) {
  const amount = {
    deposit: item.quote.deposit,
    balance: item.quote.balance,
    supplierDeposit: item.quote.supplierDeposit,
    supplierBalance: item.quote.supplierBalance,
    refund: item.settlement.refundDue,
    recovery: item.settlement.recoveryDue,
  }[action];
  const reference = (name, text) => (
    <label>
      {text}
      <input
        name={name}
        required
        minLength={2}
        maxLength={48}
        pattern="[A-Z0-9\x2D]{2,48}"
        autoCapitalize="characters"
        autoComplete="off"
      />
    </label>
  );
  const comment = (name, text) => (
    <label>
      {text}
      <input name={name} required minLength={2} maxLength={180} />
    </label>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onRecord({ action, ...Object.fromEntries(new FormData(e.currentTarget)) });
      }}
    >
      {action === "accept" ? (
        <p>
          {t(
            "Accepting freezes the listed charges, sample and revision. This rehearsal cannot take payment.",
            "Kabul ile kalemler, numune ve sürüm sabitlenir. Bu provada ödeme alınmaz.",
          )}
        </p>
      ) : payments.includes(action) ? (
        reference("proof", t("Verified transfer reference", "Doğrulanmış transfer referansı"))
      ) : action === "invoice" ? (
        reference("invoice", t("Verified invoice reference", "Doğrulanmış fatura referansı"))
      ) : action === "approveRate" ? (
        <>
          {comment("reason", t("Carrier’s reason for increase", "Taşıyıcının artış gerekçesi"))}
          {comment("alternative", t("Alternative considered", "İncelenen alternatif"))}
        </>
      ) : (
        <>
          {action === "inspect" && (
            <>
              {reference("report", t("Inspection report reference", "Kontrol raporu referansı"))}
              <label>
                {t("Outcome", "Sonuç")}
                <select required name="outcome" defaultValue="">
                  <option value="">{t("Select result", "Sonuç seçin")}</option>
                  <option value="pass">{word(t, "pass")}</option>
                  <option value="fail">{word(t, "fail")}</option>
                </select>
              </label>
            </>
          )}
          {comment("note", t("Evidence or reason", "Kanıt veya gerekçe"))}
        </>
      )}
      <button className={action === "cancel" ? "" : "primary"}>
        {word(t, action)}
        {amount != null ? " · " + money(amount) : ""}
      </button>
    </form>
  );
}

function Order({ t, item, record, busy }) {
  const s = item.settlement;
  return (
    <>
      <div className="between">
        <h1>{item.ref}</h1>
        <strong>{stage(t, s.stage)}</strong>
      </div>
      <p>
        {item.name || item.spec} · {item.variant} · {item.revision} · {item.quote.quantity}{" "}
        {t("units", "adet")}
        <br />
        {localName(t, item.quote.local)} · {t("Version", "Sürüm")} {item.version} · {item.buyer}
        <br />
        {item.acceptedAt
          ? t("Accepted", "Kabul edildi") + " · " + date(item.acceptedAt)
          : t("Valid until", "Geçerlilik") + " · " + date(item.expires)}
      </p>
      {item.quote.excess > 0 && item.review && (
        <p className="warning">
          {t("Above freight ceiling", "Navlun limiti aşımı")} · {money(item.quote.excess)}
        </p>
      )}
      {item.localOrder && (
        <p>
          {t("Warehouse order", "Depo siparişi")} · {item.localOrder.ref}
          {s.stage === "held" && " · " + date(item.localOrder.expires)}
        </p>
      )}
      <div className="pilot-columns">
        <section>
          <Quote {...{ t, item }} />
        </section>
        <section>
          {item.acceptedAt && (
            <>
              <h2>{t("Settlement", "Mutabakat")}</h2>
              <div className="pilot-totals">
                {[
                  "received",
                  "remaining",
                  "sent",
                  "scheduled",
                  "voided",
                  "refundDue",
                  "refunded",
                  "recoveryDue",
                  "recovered",
                ]
                  .filter((k) => s[k] != null && (s[k] || k === "received" || k === "remaining"))
                  .map((k) => (
                    <div key={k}>
                      <span>{word(t, k)}</span>
                      <b>{money(s[k])}</b>
                    </div>
                  ))}
              </div>
              {s.unmatched > 0 && (
                <p className="warning">
                  {t("Unmatched transfers", "Eşleşmeyen transferler")} · {s.unmatched}
                </p>
              )}
              {s.rightsPending && (
                <p className="warning">
                  {t("Check sample rights before closing.", "Kapatmadan önce numune haklarını inceleyin.")}
                </p>
              )}
            </>
          )}
          {item.actions.length > 0 && (
            <fieldset disabled={busy}>
              <h2>{t("Available steps", "İşlemler")}</h2>
              {item.actions.map((a) => (
                <Step key={a} action={a} t={t} item={item} onRecord={record} />
              ))}
            </fieldset>
          )}
          <h2>{t("Order history", "Sipariş geçmişi")}</h2>
          {!item.events.length && <p>{t("No decisions recorded yet.", "Henüz karar kaydedilmedi.")}</p>}
          <ol>
            {item.events.map((e, i) => (
              <li key={i}>
                <strong>
                  {word(t, e.action)} {e.attempt && "#" + e.attempt} {e.outcome && " · " + word(t, e.outcome)}
                  {e.matched !== undefined &&
                    " · " + (e.matched ? t("Matched", "Eşleşti") : t("Mismatch", "Uyuşmazlık"))}
                </strong>
                {e.differences?.map((d, index) => (
                  <small className="warning" key={index}>
                    {d.key && word(t, d.key) + " · "}
                    {word(t, d.reason)}
                    {d.reason === "changedAmount" && " · " + money(d.expected) + " → " + money(d.actual)}
                  </small>
                ))}
                <small>
                  {[
                    date(e.at),
                    e.actor,
                    e.report,
                    e.note,
                    e.reason,
                    e.alternative,
                    e.proof,
                    e.invoice,
                    e.cents && money(e.cents),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}

export default function Pilot({ t, online, back, expired }) {
  const [data, show] = useState(null),
    [ref, choose] = useState(null),
    [busy, work] = useState(false),
    [error, fail] = useState("");
  const lock = useRef(false),
    retry = useRef(null);
  const item = data?.orders.find((row) => row.ref === ref);
  function go(value) {
    choose(value);
    fail("");
    window.scrollTo(0, 0);
  }
  async function run(command) {
    if (lock.current || !online) return;
    lock.current = true;
    work(true);
    fail("");
    try {
      if (command) {
        const input = { ref: item.ref, version: item.version, seq: item.seq, data: command };
        const body = JSON.stringify(input);
        if (retry.current?.body !== body) retry.current = { body, id: crypto.randomUUID() };
        await recordPilot({ ...input, requestId: retry.current.id });
      }
      show(await pilotBoard());
      retry.current = null;
      window.scrollTo(0, 0);
    } catch (e) {
      if (["session", "denied"].includes(e.message)) expired();
      if (e.message === "pilot") show(null);
      fail(e.message);
      window.scrollTo(0, 0);
    } finally {
      lock.current = false;
      work(false);
    }
  }
  useEffect(() => {
    if (online) run();
    else show(null);
  }, [online]);
  return (
    <section className="pilot">
      <div className="between">
        <button className="plain" disabled={busy} onClick={() => (ref ? go(null) : back())}>
          ← {ref ? t("All quotes", "Tüm teklifler") : t("Factory visits", "Fabrika ziyaretleri")}
        </button>
        <button disabled={busy || !online} onClick={() => run()}>
          <RefreshCw />
          {t("Refresh", "Yenile")}
        </button>
      </div>
      <p className="pilot-kicker">
        {data && word(t, data.role) + " · "}
        {t("Simulated orders only. No money moves.", "Yalnızca test siparişleri. Para transferi yapılmaz.")}
      </p>
      {error && (
        <p role="alert" className="error">
          {problem(t, error)}
        </p>
      )}
      {!online ? (
        <p>{t("Reconnect to view quotes.", "Teklifler için internete bağlanın.")}</p>
      ) : !data ? (
        busy && <div className="loading" aria-busy="true" />
      ) : item ? (
        <Order key={item.ref + "-" + item.version + "-" + item.seq} {...{ item, t, busy }} record={run} />
      ) : (
        <>
          <h1>{t("Order pilot", "Sipariş provası")}</h1>
          {!data.orders.length && (
            <p className="empty">{t("No test quotes yet.", "Henüz test teklifi yok.")}</p>
          )}
          {data.orders.map((row) => (
            <button disabled={busy} className="entry" key={row.ref} onClick={() => go(row.ref)}>
              <span>
                <strong>
                  {row.ref} · {row.name || row.spec}
                </strong>
                <small>
                  {localName(t, row.quote.local)} · {row.quote.quantity} × {row.variant} · {row.revision}
                </small>
              </span>
              <span>
                <span className="pilot-amount">
                  {money(row.quote.cash)}
                  <small>{stage(t, row.settlement.stage)}</small>
                </span>
                <ChevronRight />
              </span>
            </button>
          ))}
        </>
      )}
    </section>
  );
}
