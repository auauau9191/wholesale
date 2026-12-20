import React, { useEffect, useState, useRef } from "react";
import { ChevronRight, Plus, RefreshCw, Printer, ScanBarcode } from "lucide-react";
import Scan from "./Scan.jsx";

import { stockLabels, stockAction, stockBoard } from "../services/field/api.js";
import Costs, { Breakdown, money } from "./Costs.jsx";
import "./warehouse.css";

const Labels = React.lazy(() => import("./Labels.jsx"));
const labels = {
  transit: ["In transit", "Yolda"],
  qc: ["QC hold", "Kontrol bekliyor"],
  blocked: ["Blocked", "Bloke"],
  passed: ["QC passed", "Kontrol geçti"],
  held: ["Held", "Ayrıldı"],
  expired: ["Expired", "Süresi doldu"],
  cancelled: ["Cancelled", "İptal edildi"],
  confirmed: ["Confirmed", "Onaylandı"],
  shipped: ["Shipped", "Gönderildi"],
  return_qc: ["Return under inspection", "İade kontrolde"],
  restocked: ["Restocked", "Stoka döndü"],
  quarantined: ["Quarantined", "Karantinada"],
  reconcile: ["Reconciliation required", "Mutabakat gerekli"],
  plan: ["Incoming batch", "Gelen parti"],
  arrive: ["Receive into QC", "Kontrole al"],
  pass: ["Pass QC", "Kontrolü onayla"],
  block: ["Block batch", "Partiyi bloke et"],
  hold: ["Hold stock", "Stok ayır"],
  cancel: ["Cancel hold", "Ayırmayı iptal et"],
  confirm: ["Check payment", "Ödemeyi kontrol et"],
  ship: ["Dispatch order", "Siparişi gönder"],
  return: ["Receive return", "İadeyi al"],
  restock: ["Pass return QC", "İadeyi onayla"],
  quarantine: ["Quarantine", "Karantinaya al"],
  claim: ["Claim free sample", "Numune ayır"],
  sendSample: ["Dispatch sample", "Numuneyi gönder"],
  partial: ["Partial receipt", "Kısmi teslim alma"],
  damage: ["Damage quarantine", "Hasar karantinası"],
  transfer: ["Hub transfer", "Depolar arası sevk"],
  replaceMaster: ["Sealed master replaced", "Mühürlü referans yenilendi"],
  relabel: ["Barcode replaced", "Barkod yenilendi"],
  cost: ["Costs updated", "Maliyetler güncellendi"],
};
const errors = {
  reviewer: [
    "A different authorised reviewer must inspect the new master.",
    "Yeni referansı başka bir yetkili incelemeli.",
  ],
  barcode: [
    "Label unavailable. Check the number, hub and whether a replacement was issued.",
    "Etiket bulunamadı. Numarayı, depoyu ve etiketin yenilenip yenilenmediğini kontrol edin.",
  ],
  warehouse: ["This action needs access to the assigned hub.", "İlgili depoya erişim gerekli."],
  invalid: [
    "Check quantities, codes and amounts. Use letters, digits and hyphens for codes.",
    "Miktar, kod ve tutarları kontrol edin. Kodlarda harf, rakam ve kısa çizgi kullanın.",
  ],
  stock: ["Insufficient available stock. Refresh the batch.", "Yeterli stok yok. Partiyi yenileyin."],
  master: [
    "Check the master. Each exact specification needs one sealed reference.",
    "Referansı kontrol edin. Her şartname için tek mühürlü referans gerekir.",
  ],
  spec: ["Check the exact variant and signed revision.", "Varyantı ve imzalı sürümü kontrol edin."],
  stage: [
    "This action is unavailable at the current stage. Refresh.",
    "Bu aşamada işlem yapılamaz. Yenileyin.",
  ],
  cost: [
    "Complete the missing costs and selling price. Recorded values are fixed.",
    "Eksik maliyet ve satış fiyatını tamamlayın. Kayıtlı değerler sabittir.",
  ],
  duplicate: ["That reference is already in use.", "Bu referans zaten kullanılıyor."],
  right: ["No matching unused sample right was found.", "Uygun kullanılmamış numune hakkı bulunamadı."],
  sample: ["No eligible sample is available.", "Uygun numune yok."],
  payment: ["No verified receipt matches this order.", "Sipariş için doğrulanmış ödeme yok."],
  note: ["Record the inspection result or reason.", "Kontrol sonucunu veya gerekçeyi girin."],
};
const formValues = (e) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};
function Codes({ t, first }) {
  return (
    <>
      <label>
        {first[1]}
        <input required name={first[0]} minLength={2} maxLength={32} />
      </label>
      <label>
        {t("Buyer code", "Alıcı kodu")}
        <input required minLength={2} maxLength={32} name="buyer" />
      </label>
    </>
  );
}
function Order({ o, t, submit }) {
  const [reason, note] = useState("");
  const [amount, quantity] = useState("");
  const inspecting = o.inspection_limit > 0;
  const acts =
    o.paid && ["expired", "cancelled", "held"].includes(o.state)
      ? ["confirm"]
      : { held: ["cancel"], confirmed: ["ship"], shipped: ["return"], return_qc: ["restock", "quarantine"] }[
          o.state
        ] || [];
  return (
    <div className="block">
      <div className="between">
        <strong>
          {o.ref} · {o.buyer}
        </strong>
        <span>{t(...labels[o.state])}</span>
      </div>
      <p>
        {o.qty} {t("units", "adet")} · {money(o.amount)}{" "}
        {o.state === "held" && " · " + t("Until ", "Bitiş ") + new Date(o.expires_at).toLocaleString()}
      </p>
      {o.inspection_version > 0 && (
        <p>
          {t("Under inspection", "Kontrolde")} · {o.inspection_qty} / {t("Restocked", "Stoka dönen")} ·{" "}
          {o.restocked_qty} / {t("Quarantined", "Karantinada")} · {o.quarantined_qty}
        </p>
      )}
      {inspecting && (
        <div className="grid">
          <label>
            {o.state === "shipped"
              ? t("Units received back", "İade alınan adet")
              : t("Units inspected", "Kontrol edilen adet")}{" "}
            · 1–{o.inspection_limit}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={o.inspection_limit}
              value={amount}
              onChange={(e) => quantity(e.target.value)}
            />
          </label>
          <label>
            {t("Return or QC note", "İade veya kontrol notu")}
            <input value={reason} maxLength={140} onChange={(e) => note(e.target.value)} />
          </label>
        </div>
      )}
      <div className="row">
        {acts.map((action) => (
          <button
            key={action}
            disabled={
              inspecting &&
              (!reason.trim() ||
                !Number.isInteger(Number(amount)) ||
                Number(amount) < 1 ||
                Number(amount) > o.inspection_limit)
            }
            onClick={() =>
              submit({
                action,
                order: o.ref,
                ...(inspecting
                  ? { note: reason.trim(), qty: Number(amount), version: o.inspection_version }
                  : {}),
              })
            }
          >
            {t(...labels[action])}
          </button>
        ))}
      </div>
    </div>
  );
}
function Movement({ b, t, submit, action }) {
  const hub = action === "transfer" ? b.transfer_hub : b.hub;
  const limit = action === "partial" ? b.partial_limit : b.available;
  const hints = {
    partial: [
      "Receive saleable units only. Leave at least one for the final receipt with all samples and masters. The new batch goes into QC.",
      "Yalnızca satış birimlerini alın. Tüm numunelerle birlikte son teslimata en az bir satış birimi bırakın. Yeni parti kontrole gider.",
    ],
    damage: [
      "Remove these units from sale immediately and inspect them as a separate batch.",
      "Bu birimleri hemen satıştan kaldırın ve ayrı bir parti olarak kontrol edin.",
    ],
    transfer: [
      "Only send unreserved saleable units. The receiving hub must record arrival and pass QC before sale. Both hubs see the transfer note.",
      "Yalnızca ayrılmamış satış birimlerini gönderin. Alıcı depo satıştan önce teslimatı kaydetmeli ve kontrolü onaylamalıdır. Sevk notu iki depoda da görünür.",
    ],
  };
  return (
    <details className="block">
      <summary>
        {t(...labels[action])} · {hub}
      </summary>
      <p>{t(...hints[action])}</p>
      <form
        onSubmit={(e) => {
          const { child, qty, note } = formValues(e);
          submit({ action, hub, child, qty: Number(qty), batch: b.code, spec: b.spec, note });
        }}
      >
        <div className="grid">
          <label>
            {t("New batch code", "Yeni parti kodu")}
            <input name="child" minLength="2" maxLength="32" required />
          </label>
          <label>
            {t("Saleable units", "Satış birimleri")} · 1–{limit}
            <input name="qty" type="number" inputMode="numeric" min={1} max={limit} required />
          </label>
        </div>
        <label>
          {action === "transfer"
            ? t("Tracking reference and note", "Takip numarası ve not")
            : t("Receipt or inspection note", "Teslimat veya kontrol notu")}
          <input name="note" maxLength={140} required />
        </label>
        <button>
          {action === "transfer"
            ? t("Send to", "Gönder") + " · " + hub
            : t("Separate into QC", "Kontrol için ayır")}
        </button>
      </form>
    </details>
  );
}
function Batch({ b, t, board, submit, execute, busy, print }) {
  const [note, setNote] = useState("");
  const stage = (action) =>
    submit({ batch: b.code, action, ...(action === "arrive" ? { expected: b.incoming } : { note }) });
  return (
    <>
      <p>
        {b.supplier_code} · {b.product_code} · {b.name} · {b.variant} · {b.revision}
        <br />
        {b.origin} → {b.hub} · {b.shipment} · {b.spec}
      </p>
      <div className="between block">
        <strong>{t(...labels[b.stage])}</strong>
        <span>{b.arrived_at && new Date(b.arrived_at).toLocaleString()}</span>
      </div>
      {!b.eligible && (
        <p className="warning">
          {t("This specification is no longer active.", "Bu şartname artık etkin değil.")}
        </p>
      )}
      <p>
        {t("Planned", "Planlanan")} · {b.master} {t("master", "referans")} · {b.samples}{" "}
        {t("free samples", "ücretsiz numune")} · {b.ready} {t("saleable units", "satış birimi")}
      </p>
      {b.movement && (
        <p>
          <strong>
            {t(...labels[b.movement])} · {b.source_batch} → {b.code}
          </strong>
          <br />
          {b.movement_note}
        </p>
      )}
      {b.moved > 0 && (
        <p>
          {t("Units moved to other batches", "Başka partilere ayrılan birimler")} · {b.moved}
        </p>
      )}
      {b.stage === "transit" && (
        <p>
          {t("Saleable units still in transit", "Hâlâ yolda olan satış birimleri")} · {b.incoming}
        </p>
      )}
      <div className="stats">
        {[
          [t("Sealed", "Mühürlü"), b.sealed],
          [t("Free samples", "Ücretsiz numune"), b.free],
          [t("Ready to sell", "Satışa hazır"), b.available],
          [t("On hold", "Ayrılan"), b.held],
        ].map(([k, n]) => (
          <div key={k}>
            {k}
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      <fieldset disabled={busy}>
        <div className="row label-trigger">
          <button onClick={() => print(b.code)}>
            <Printer />
            {t("Barcode labels", "Barkod etiketleri")}
          </button>
        </div>
        {b.partial_limit > 0 && <Movement {...{ b, t, submit }} action="partial" />}
        {b.available > 0 && (
          <>
            <Movement {...{ b, t, submit }} action="transfer" />
            <Movement {...{ b, t, submit }} action="damage" />
          </>
        )}
        {b.stage === "transit" && (
          <button className="primary" onClick={() => stage("arrive")}>
            {b.moved
              ? t("Receive remaining goods into QC", "Kalan ürünleri kontrole al")
              : t(...labels.arrive)}
          </button>
        )}
        {b.stage === "qc" && (
          <>
            <label>
              {t("QC note and master reference", "Kontrol notu ve referans kodu")}
              <input name="note" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="row">
              {["pass", "block"].map((a) => (
                <button
                  key={a}
                  className={a === "pass" ? "primary" : ""}
                  disabled={!note.trim()}
                  onClick={() => stage(a)}
                >
                  {t(...labels[a])}
                </button>
              ))}
            </div>
          </>
        )}
        {b.can_replace_master && (
          <details className="block">
            <summary>{t("Replace sealed master", "Mühürlü referansı yenile")}</summary>
            <p>
              {t(
                "Inspect this new master against the signed specification. This retires the previous master and its barcode at this hub. Both records are retained.",
                "Yeni referansı imzalı şartnameye göre kontrol edin. Bu depodaki önceki referans ve barkodu devre dışı kalır. İki kayıt da korunur.",
              )}
            </p>
            <form onSubmit={(e) => submit({ ...formValues(e), batch: b.code, action: "replaceMaster" })}>
              <label>
                {t("Current master barcode", "Mevcut referansın barkodu")}
                <input required name="barcode" inputMode="numeric" autoComplete="off" maxLength="19" />
              </label>
              <label>
                {t("Reason and inspection reference", "Gerekçe ve kontrol kaydı")}
                <input name="note" required maxLength="140" />
              </label>
              <button>{t("Confirm master replacement", "Referans değişimini onayla")}</button>
            </form>
          </details>
        )}
        {b.units.length > 0 && (
          <details className="block">
            <summary>
              {t("Physical labels", "Fiziksel etiketler")} · {b.units.length}
            </summary>
            {b.units.map((u) => (
              <div className="between block" key={u.tag}>
                <strong>{u.tag}</strong>
                <span>
                  {u.replaced_by
                    ? t("Retired · Replaced by ", "Devre dışı · Yeni referans ") + u.replaced_by
                    : u.kind === "master"
                      ? t("Sealed master · No dispatch", "Mühürlü referans · Gönderilemez")
                      : u.dispatched_at
                        ? t("Dispatched", "Gönderildi")
                        : u.right_ref || t("Free sample", "Ücretsiz numune")}
                </span>
                {u.right_ref && !u.dispatched_at && (
                  <button onClick={() => submit({ action: "sendSample", tag: u.tag })}>
                    {t(...labels.sendSample)}
                  </button>
                )}
              </div>
            ))}
          </details>
        )}
        {b.available > 0 && (
          <details className="block">
            <summary>{t("Reserve ready stock", "Satış stokunu ayır")}</summary>
            <p>
              {t(
                "A test hold lasts 15 minutes. Only a verified receipt can confirm it.",
                "Deneme rezervasyonu 15 dakika sürer. Sadece doğrulanmış ödeme ile onaylanır.",
              )}
            </p>
            <form
              onSubmit={(e) => {
                const values = formValues(e);
                submit({ action: "hold", batch: b.code, spec: b.spec, ...values, qty: Number(values.qty) });
              }}
            >
              <div className="grid">
                <Codes t={t} first={["order", t("Order reference", "Sipariş referansı")]} />
              </div>
              <label>
                {t("Quantity", "Miktar")}
                <input type="number" min={1} max={b.available} name="qty" required />
              </label>
              <button>{t(...labels.hold)}</button>
            </form>
          </details>
        )}
        {b.orders.length > 0 && (
          <section>
            <h2>{t("Orders", "Siparişler")}</h2>
            {b.orders.map((o) => (
              <Order key={o.ref + o.state + o.inspection_version} {...{ o, t, submit }} />
            ))}
          </section>
        )}
        {!b.investment ? (
          <p>
            {t("Opening cost counted on batch", "İlk yatırımın sayıldığı parti")} · {b.purchase_batch}
          </p>
        ) : (
          <details className="block">
            <summary>
              {t("Investment", "Yatırım")} · {money(b.investment.cash)}
            </summary>
            <Breakdown result={b.investment} t={t} />
            {b.investment.missing.length > 0 && (
              <Costs existing={b} {...{ t, board, execute, submit, busy }} />
            )}
          </details>
        )}
        <details className="block">
          <summary>
            {t("Movement history", "Hareket geçmişi")} · {b.history.length}
          </summary>
          {b.history.map((h, i) => (
            <div className="block" key={i}>
              <strong>
                {t(...labels[h.action])} · {h.actor}
              </strong>
              <small>
                {[
                  new Date(h.recorded_at).toLocaleString(),
                  h.result.order,
                  h.result.tag,
                  h.result.child,
                  h.result.hub,
                  h.result.qty,
                  h.result.previousTag,
                  h.result.previous,
                  h.result.barcode,
                  h.note,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
          ))}
        </details>
      </fieldset>
    </>
  );
}

function Inventory({ board, t, open, submit, busy }) {
  const [hub, select] = useState(board.scope);
  const [filter, search] = useState("");
  const batches = board.batches.filter(
    (b) =>
      (hub === "ALL" || b.hub === hub) &&
      [b.code, b.spec, b.name, b.variant, b.shipment]
        .join(" ")
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  );
  const p = board.portfolio;
  return (
    <>
      <section className="stock-capital">
        <div className="between">
          <span>
            {t("Opening investment", "İlk yatırım")} ·{" "}
            {board.scope === "ALL" ? t("Both hubs", "İki depo") : board.scope}
          </span>
          <strong>{money(p.known)}</strong>
        </div>
        {p.missing > 0 && (
          <p className="warning">
            {t("Partial total. Batches missing costs", "Kısmi toplam. Maliyeti eksik partiler")} · {p.missing}
          </p>
        )}
        {p.products.length > 0 && (
          <details>
            <summary>{t("Investment by product", "Ürün bazında yatırım")}</summary>
            {p.products.map((item) => (
              <div className="block between" key={item.code}>
                <span>
                  {item.code} · {item.name}
                  {item.missing > 0 ? " · " + t("Partial", "Kısmi") : ""}
                </span>
                <strong>{money(item.known)}</strong>
              </div>
            ))}
          </details>
        )}
      </section>
      {board.specs.length > 0 && (
        <details className="block">
          <summary>
            {t("Stock by signed specification", "İmzalı şartnameye göre stok")} ·{" "}
            {board.scope === "ALL" ? t("Both hubs", "İki depo") : board.scope}
          </summary>
          {board.specs.map((s) => (
            <div key={s.ref} className="block">
              <strong>
                {s.name} · {s.variant} · {s.revision}
              </strong>
              <p>
                {s.product_code} · {s.ref}
              </p>
              <p>
                {s.available} {t("ready", "hazır")} · {s.free} {t("free samples", "ücretsiz numune")} ·{" "}
                {s.incomingReady} {t("sale units in transit", "yoldaki satış ürünü")}
              </p>
            </div>
          ))}
        </details>
      )}
      <details className="block">
        <summary>{t(...labels.claim)}</summary>
        <p>
          {t(
            "Uses a pre-approved right and the exact signed specification. The buyer’s state determines the preferred hub.",
            "Önceden onaylanan hak ve imzalı şartname kullanılır. Öncelikli depoyu alıcının eyaleti belirler.",
          )}
        </p>
        <form onSubmit={(e) => submit({ action: "claim", ...formValues(e) })}>
          <div className="grid">
            <Codes t={t} first={["right", t("Sample right reference", "Numune hakkı referansı")]} />
          </div>
          <label>
            {t("Specification", "Şartname")}
            <select required name="spec">
              {board.specs.map((s) => (
                <option key={s.ref} value={s.ref}>
                  {s.ref} · {s.name} · {s.variant} · {s.revision}
                </option>
              ))}
            </select>
          </label>
          <button disabled={busy}>{t(...labels.claim)}</button>
        </form>
      </details>
      <div className="stock-search">
        <label>
          {t("Find a batch", "Parti ara")}
          <input type="search" value={filter} onChange={(e) => search(e.target.value)} />
        </label>
        {board.scope === "ALL" && (
          <label>
            {t("Hub", "Depo")}
            <select value={hub} onChange={(e) => select(e.target.value)}>
              <option value="ALL">{t("Both hubs", "İki depo")}</option>
              <option>BNE</option>
              <option>SYD</option>
            </select>
          </label>
        )}
      </div>
      {batches.length === 0 && <p className="empty">{t("No matching batches.", "Eşleşen parti yok.")}</p>}
      {batches.map((b) => (
        <button disabled={busy} key={b.code} className="entry" onClick={() => open(b.code)}>
          <span>
            <strong>
              {b.name} · {b.variant} · {b.revision}
            </strong>
            <small>
              {b.code} · {b.hub} · {t(...labels[b.stage])}
            </small>
          </span>
          <span>
            <span className="stock-counts">
              {b.available} {t("ready", "hazır")}
              <small>
                {b.free} {t("samples", "numune")} · {b.sealed} {t("sealed", "mühürlü")}
              </small>
            </span>
            <ChevronRight />
          </span>
        </button>
      ))}
    </>
  );
}

export default function Warehouse({ t, online, back, expired }) {
  const [sheet, setSheet] = useState(null);
  const [board, show] = useState(null),
    [page, nav] = useState(""),
    [error, fail] = useState(""),
    [busy, working] = useState(false);
  const lock = useRef(false),
    retry = useRef(null);
  const open = (p) => {
    setSheet(null);
    nav(p);
    fail("");
    window.scrollTo(0, 0);
  };
  async function execute(fn) {
    if (lock.current) return;
    lock.current = true;
    working(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      if (["session", "denied"].includes(e.message)) expired();
      else {
        fail(e.message);
        window.scrollTo(0, 0);
      }
    } finally {
      lock.current = false;
      working(false);
    }
  }
  const refresh = () =>
    execute(async () => {
      const next = await stockBoard();
      show(next);
      if (page === "scan" || sheet) open("");
    });
  const openBatch = (code) =>
    execute(async () => {
      const next = await stockBoard();
      show(next);
      if (!next.batches.some((b) => b.code === code)) throw new Error("barcode");
      open(code);
    });
  async function loadSheet(batch, focus) {
    const { labels } = await stockLabels({ batch });
    if (focus && !labels.some((l) => l.barcode === focus && l.state !== "sent")) throw new Error("barcode");
    open(batch);
    setSheet({ batch, focus, labels });
  }
  const print = (batch, focus) => execute(() => loadSheet(batch, focus));
  useEffect(() => {
    if (online) refresh();
  }, [online]);
  const submit = (data) =>
    execute(async () => {
      if (retry.current?.body !== JSON.stringify(data))
        retry.current = { body: JSON.stringify(data), id: crypto.randomUUID() };
      const result = await stockAction(data, retry.current.id);
      const next = await stockBoard();
      retry.current = null;
      show(next);
      if (data.action === "relabel") await loadSheet(result.batch, result.barcode);
      else if (result.child && next.batches.some((x) => x.code === result.child)) open(result.child);
      else open(result.batch);
    });
  const b = board?.batches.find((x) => x.code === page);
  return (
    <section className="stock">
      <div className="between">
        <button
          disabled={busy}
          className="plain"
          onClick={() => (sheet ? open(sheet.batch) : page ? open("") : back())}
        >
          ←{" "}
          {sheet
            ? t("Back to batch", "Partiye dön")
            : page
              ? t("All batches", "Tüm partiler")
              : t("Factory visits", "Fabrika ziyaretleri")}
        </button>
        {!sheet && page !== "scan" && (
          <button disabled={busy || !online} onClick={refresh}>
            <RefreshCw />
            {t("Refresh", "Yenile")}
          </button>
        )}
      </div>
      <div className="between stock-title">
        <h1>
          {sheet
            ? t("Barcode labels", "Barkod etiketleri")
            : page === "scan"
              ? t("Scan a label", "Etiket tara")
              : b
                ? b.code
                : page === "new"
                  ? t("Plan a batch", "Parti planla")
                  : t("Australian warehouse", "Avustralya deposu")}
        </h1>
        {!page && board && online && (
          <div className="row">
            <button disabled={busy} onClick={() => open("scan")}>
              <ScanBarcode />
              {t("Scan label", "Etiket tara")}
            </button>
            <button className="primary" disabled={busy || !board.specs.length} onClick={() => open("new")}>
              <Plus />
              {t("New batch", "Yeni parti")}
            </button>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {t(
            ...(errors[error] || [
              "Refresh and check the latest record before retrying.",
              "Tekrar denemeden önce kaydı yenileyip kontrol edin.",
            ]),
          )}
        </p>
      )}
      {!online ? (
        <p>{t("Reconnect to see stock.", "Stok için internete bağlanın.")}</p>
      ) : !board ? (
        busy && <div className="loading" aria-busy="true" />
      ) : sheet ? (
        <React.Suspense fallback={<div className="loading" aria-busy="true" />}>
          <Labels key={sheet.focus || sheet.batch} {...{ t, sheet, busy, submit, execute }} />
        </React.Suspense>
      ) : page === "scan" ? (
        <Scan {...{ t, execute, busy, print }} open={openBatch} clear={() => fail("")} />
      ) : page === "new" ? (
        <Costs {...{ board, t, submit, execute, busy }} />
      ) : b ? (
        <Batch key={b.code + b.history.length} {...{ t, b, board, submit, execute, busy, print }} />
      ) : (
        <>
          {!board.specs.length && (
            <p>
              {t(
                "No accepted products with signed specifications yet.",
                "İmzalı şartnamesi olan onaylı ürün henüz yok.",
              )}
            </p>
          )}
          <Inventory {...{ board, t, open, submit, busy }} />
        </>
      )}
    </section>
  );
}
