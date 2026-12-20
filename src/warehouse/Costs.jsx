import React, { useState } from "react";
import { estimateBatch } from "../services/field/api.js";

// Format supplied integer cents without losing precision on portfolio totals.
export function money(amount) {
  if (amount === null) return "—";
  const cents = BigInt(amount);
  return "A$" + (cents / 100n).toLocaleString("en-AU") + "." + String(cents % 100n).padStart(2, "0");
}
const labels = {
  master: ["Master unit cost", "Referans birim maliyeti"],
  sample: ["Free sample unit cost", "Ücretsiz numune birim maliyeti"],
  ready: ["Saleable unit cost", "Satılabilir ürün birim maliyeti"],
  freight: ["Freight", "Nakliye"],
  duty: ["Customs duty", "Gümrük vergisi"],
  gst: ["Import GST", "İthalat GST"],
  storage: ["Warehouse", "Depolama"],
  other: ["Other charges", "Diğer giderler"],
  wholesale: ["Wholesale per unit", "Birim toptan fiyat"],
};
function cash(v) {
  if (v === "") return null;
  const [whole, fraction = ""] = v.replace(",", ".").split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function Breakdown({ t, result }) {
  return (
    <div className="investment">
      {result.missing.length > 0 && (
        <p className="warning">
          {t("Missing inputs", "Eksik bilgiler")} · {result.missing.map((k) => t(...labels[k])).join(", ")}
        </p>
      )}
      <dl>
        {[
          [t("Purchase cost", "Alış maliyeti"), money(result.purchases)],
          [t("Opening cash including GST", "GST dahil ilk yatırım"), money(result.cash)],
          [t("Cash per saleable unit", "Satılabilir birim başına yatırım"), money(result.perReady)],
          [t("Estimated wholesale revenue", "Tahmini toptan gelir"), money(result.revenue)],
          [
            t("Estimated cash margin", "Tahmini nakit marjı"),
            result.margin === null ? "—" : result.margin + "%",
          ],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p>
        {t(
          "Assumes all saleable units sell. Opening cash includes masters, free samples and all entered charges. No GST credit is assumed.",
          "Tüm satış stokunun satıldığı varsayılır. İlk yatırım referansları, ücretsiz numuneleri ve girilen giderleri içerir. GST indirimi varsayılmaz.",
        )}
      </p>
    </div>
  );
}

export default function Costs({ t, existing, board, execute, submit, busy }) {
  const [estimate, setEstimate] = useState(null);
  const hubs = board.scope === "ALL" ? ["BNE", "SYD"] : [board.scope];
  const save = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget));
    const costs = Object.fromEntries(Object.keys(labels).map((k) => [k, cash(v["cost-" + k])]));
    const q = existing || v;
    const payload = { master: Number(q.master), samples: Number(q.samples), ready: Number(q.ready), costs };
    if (e.nativeEvent.submitter?.value === "preview")
      return execute(async () => setEstimate(await estimateBatch(payload)));
    if (existing) return submit({ action: "cost", batch: existing.code, costs });
    submit({
      action: "plan",
      spec: v.spec,
      hub: v.hub,
      batch: v.batch,
      shipment: v.shipment,
      origin: v.origin,
      ...payload,
    });
  };
  return (
    <form onSubmit={save} onChange={() => setEstimate(null)}>
      <fieldset disabled={busy}>
        {!existing && (
          <>
            <div className="grid">
              <label className="wide">
                {t("Signed specification", "İmzalı şartname")}
                <select name="spec" required defaultValue="">
                  <option value="">{t("Select product and revision", "Ürün ve sürüm seçin")}</option>
                  {board.specs.map((s) => (
                    <option value={s.ref} key={s.ref}>
                      {s.product_code} · {s.name} · {s.variant} · {s.revision} · {s.ref}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Batch code", "Parti kodu")}
                <input
                  name="batch"
                  required
                  pattern="[A-Za-z0-9\-]{2,32}"
                  maxLength={32}
                  placeholder="BNE-001"
                />
              </label>
              <label>
                {t("Receiving hub", "Teslim deposu")}
                <select name="hub">
                  {hubs.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
              </label>
              <label>
                {t("Shipment or container", "Sevkiyat veya konteyner")}
                <input name="shipment" maxLength={140} required />
              </label>
              <label>
                {t("Origin", "Menşei")}
                <input name="origin" required maxLength={140} />
              </label>
            </div>
            <h2>{t("Incoming quantities", "Gelen miktarlar")}</h2>
            <div className="quantities">
              {[
                [t("Sealed master", "Referans"), "master", 1],
                [t("Free samples", "Ücretsiz numune"), "samples", 500],
                [t("Saleable units", "Satış stoku"), "ready", 1000000],
              ].map(([name, k, max]) => (
                <label key={k}>
                  {name}
                  <input
                    type="number"
                    min="0"
                    max={max}
                    step="1"
                    required
                    name={k}
                    inputMode="numeric"
                    defaultValue="0"
                  />
                </label>
              ))}
            </div>
          </>
        )}
        <h2>{t("Opening investment", "İlk yatırım")}</h2>
        <p>
          {t(
            "Enter AUD per unit for products and AUD per batch for charges. Use 0 for no charge. Leave unknown amounts blank.",
            "Ürünler için birim, giderler için parti başına AUD girin. Ücretsizse 0 yazın. Bilinmeyen tutarları boş bırakın.",
          )}
        </p>
        <div className="grid">
          {Object.entries(labels).map(([key, label]) => {
            const value = existing?.costs[key];
            return (
              <label key={key}>
                {t(...label)}
                <input
                  name={"cost-" + key}
                  type="text"
                  placeholder="0.00"
                  inputMode="decimal"
                  maxLength="10"
                  pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
                  defaultValue={value == null ? "" : (value / 100).toFixed(2)}
                  readOnly={value != null}
                />
              </label>
            );
          })}
        </div>
        {estimate && <Breakdown t={t} result={estimate} />}
        <div className="row">
          <button
            value="preview"
            formNoValidate
            onClick={(e) => {
              const fields = e.currentTarget.form.querySelectorAll(
                'input[name^="cost-"],input[type="number"]',
              );
              for (const input of fields)
                if (!input.reportValidity()) {
                  e.preventDefault();
                  break;
                }
            }}
          >
            {t("Calculate", "Hesapla")}
          </button>
          <button className="primary" value="save">
            {existing
              ? t("Complete costs", "Maliyetleri tamamla")
              : t("Record incoming batch", "Gelen partiyi kaydet")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
