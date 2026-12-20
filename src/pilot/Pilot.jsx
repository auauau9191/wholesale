import React, { useEffect, useRef, useState } from "react";
import { RefreshCw, ChevronRight } from "lucide-react";
import { pilotAudit, pilotBoard, recordPilot } from "../services/field/api.js";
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
  const terms = review?.freight?.conditions;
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
          {t("Postcode", "Posta kodu")} {q.postcode} · {date(item.issued)} →{" "}
          {date(q.validUntil ?? item.expires)}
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
            {freight.exclusions && (
              <>
                <br />
                {t("Excludes", "Hariç")} · {freight.exclusions}
              </>
            )}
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
        {terms && (
          <div className="pilot-totals">
            <p>
              {t("Signed agreement", "İmzalı sözleşme")} · {terms.signedRef} · {t("Version", "Sürüm")}{" "}
              {terms.revision}
              <br />
              {date(terms.updated)} → {date(terms.validUntil)}
            </p>
            {[
              [t("Rate changes", "Fiyat değişiklikleri"), terms.priceChanges],
              [t("Service fees", "Hizmet ücretleri"), terms.serviceFees],
              [t("Liability", "Sorumluluk"), terms.liability],
              [t("Insurance", "Sigorta"), terms.insurance],
              [t("Damage claims", "Hasar talepleri"), terms.damageClaims],
              [t("Loss claims", "Kayıp talepleri"), terms.lossClaims],
              [t("Delay notices", "Gecikme bildirimi"), terms.delays],
              [t("Tracking", "Takip"), terms.tracking],
              [t("Disputes", "Uyuşmazlıklar"), terms.disputeProcess],
              [t("Service levels", "Hizmet düzeyleri"), terms.serviceLevels],
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{value}</b>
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
      ) : action === "invoice" ? (
        <>
          <input type="hidden" name="invoice" value={item.finance.invoices[0].id} />
          <p>
            {t("Next invoice", "Sıradaki fatura")} · {item.finance.invoices[0].id} ·{" "}
            {date(item.finance.invoices[0].verifiedAt)}
          </p>
        </>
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
      <button className={action === "cancel" ? "" : "primary"}>{word(t, action)}</button>
    </form>
  );
}

function Finance({ item, t, record, busy, download }) {
  const { pending, notices } = item.finance;
  const s = item.settlement;
  const due = { ...s.outstanding, refund: s.refundDue, recovery: s.recoveryDue };
  return (
    <div className="pilot-finance">
      <div className="pilot-totals">
        {item.actions
          .filter((a) => payments.includes(a))
          .map((a) => (
            <div key={a}>
              <span>
                {word(t, a)}
                <small>{t("Still to match", "Eşleştirilecek tutar")}</small>
              </span>
              <b>{money(due[a])}</b>
            </div>
          ))}
      </div>
      {s.pendingInvoices > 0 && (
        <p className="warning">
          {t("Invoices awaiting review", "İnceleme bekleyen faturalar")} · {s.pendingInvoices}
        </p>
      )}
      {s.disputes > 0 && (
        <p className="warning">
          {t("Open disputes", "Açık itirazlar")} · {s.disputes}
        </p>
      )}
      {pending.length > 0 && (
        <ol aria-label={t("Unmatched transfers", "Eşleşmeyen transferler")}>
          {pending.map((p) => (
            <li key={p.id}>
              <div className="between">
                <strong>{p.id}</strong>
                <b>
                  {p.currency === "AUD" && Number.isSafeInteger(Number(p.amount))
                    ? money(p.amount)
                    : p.currency + " " + p.amount + " " + t("minor units", "alt birim")}
                </b>
              </div>
              <small>
                {word(t, p.kind)} · {date(p.verifiedAt)}
              </small>
              <small>{word(t, p.reason)}</small>
              {p.match && (
                <button type="button" disabled={busy} onClick={() => record(p.match)}>
                  {p.match.partial
                    ? t("Match partial payment", "Kısmi ödemeyi eşleştir")
                    : t("Match transfer", "Transferi eşleştir")}{" "}
                  · {p.id}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {notices.length > 0 && (
        <details className="pilot-block" open>
          <summary>{t("Provider notices", "Sağlayıcı bildirimleri")}</summary>
          <ol>
            {notices.map((n) => (
              <li key={n.id}>
                <strong>
                  {word(t, n.kind)} · {n.id}
                </strong>
                <small>{[n.target, n.evidence, date(n.verified_at)].filter(Boolean).join(" · ")}</small>
              </li>
            ))}
          </ol>
        </details>
      )}
      <button type="button" disabled={busy} onClick={download}>
        {t("Download reconciliation (JSON)", "Mutabakatı indir (JSON)")}
      </button>
    </div>
  );
}

function Order({ t, item, record, busy, download }) {
  const steps = item.actions.filter((a) => !payments.includes(a));
  const financeFirst = !!(item.finance && item.acceptedAt);
  const quote = (
    <section>
      <Quote {...{ t, item }} />
    </section>
  );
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
          : t("Valid until", "Geçerlilik") + " · " + date(item.quote.validUntil ?? item.expires)}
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
          {item.localOrder.returned && (
            <>
              <br />
              {t("Return inspection", "İade kontrolü")} · {item.localOrder.inspection} ·{" "}
              {stage(t, "restocked")} · {item.localOrder.restocked} · {stage(t, "quarantined")} ·{" "}
              {item.localOrder.quarantined}
            </>
          )}
        </p>
      )}
      <div className="pilot-columns">
        {!financeFirst && quote}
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
              {item.finance && <Finance {...{ item, t, record, busy, download }} />}
              {s.rightsPending && (
                <p className="warning">
                  {t("Check sample rights before closing.", "Kapatmadan önce numune haklarını inceleyin.")}
                </p>
              )}
            </>
          )}
          {steps.length > 0 && (
            <fieldset disabled={busy}>
              <h2>{t("Available steps", "İşlemler")}</h2>
              {steps.map((a) => (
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
        {financeFirst && quote}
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
  const [attention, filter] = useState(false);
  const flagged = data?.orders.filter((o) => o.finance?.attention);
  const onlyFlagged = attention && data?.role === "finance";
  function go(value) {
    choose(value);
    fail("");
    window.scrollTo(0, 0);
  }
  async function run(command, exporting = false) {
    if (lock.current || !online) return;
    lock.current = true;
    work(true);
    fail("");
    try {
      if (exporting) {
        const audit = await pilotAudit(item.ref);
        const href = URL.createObjectURL(
          new Blob([JSON.stringify(audit, null, 2)], { type: "application/json" }),
        );
        const link = document.createElement("a");
        link.href = href;
        link.download = "Lotwise-test-" + audit.snapshot.ref + "-v" + audit.snapshot.version + ".json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(href), 30000);
        return;
      }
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
        <Order
          key={item.ref + "-" + item.version + "-" + item.seq}
          {...{ item, t, busy }}
          record={run}
          download={() => run(null, true)}
        />
      ) : (
        <>
          <h1>{t("Order pilot", "Sipariş provası")}</h1>
          {data.role === "finance" && (
            <button
              type="button"
              aria-pressed={onlyFlagged}
              className="pilot-filter"
              onClick={() => filter(!onlyFlagged)}
            >
              {onlyFlagged
                ? t("Show all quotes", "Tüm teklifleri göster")
                : t("Needs attention", "İnceleme gerekiyor")}{" "}
              · {onlyFlagged ? data.orders.length : flagged.length}
            </button>
          )}
          {onlyFlagged && !flagged.length && (
            <p>{t("No exceptions to review.", "İncelenecek istisna yok.")}</p>
          )}
          {!data.orders.length && (
            <p className="empty">{t("No test quotes yet.", "Henüz test teklifi yok.")}</p>
          )}
          {(onlyFlagged ? flagged : data.orders).map((row) => (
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
                  {row.finance?.attention && (
                    <small className="warning">{word(t, row.finance.attention)}</small>
                  )}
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
