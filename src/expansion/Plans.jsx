import React, { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Facts, money, date, label } from "./Details.jsx";

function Summary({ t, scenarios }) {
  if (!scenarios.length) return null;
  return (
    <section className="ex-report">
      <h2>{t("Saved cash comparison", "Kayıtlı nakit karşılaştırması")}</h2>
      <p>
        {t(
          "The full purchase counts up front. Unsold units have no cash value here. These are your assumptions only.",
          "Alımın tamamı başta ödenir. Satılmayan ürünler nakit getirmez. Yalnızca sizin varsayımlarınız kullanılır.",
        )}
      </p>
      <div className="ex-pair">
        {scenarios.map((s, i) => (
          <div key={i} className="ex-panel">
            <strong>
              {t("Scenario", "Senaryo")} {i + 1}
            </strong>
            <Facts
              rows={[
                [t("Opening cash needed", "Gerekli başlangıç tutarı"), money(s.opening)],
                [t("Sales income", "Satış geliri"), money(s.revenue)],
                [t("Selling costs", "Satış giderleri"), money(s.selling)],
                [t("Cash remaining after costs", "Giderlerden sonra kalan"), money(s.net)],
                [t("Unsold units", "Satılmayan adet"), s.unsold],
                [
                  t("Units to break even", "Başabaş satış adedi"),
                  s.breakEven ?? t("Out of reach", "Ulaşılamaz"),
                ],
              ]}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

export function PlanList({ t, items, load }) {
  return (
    <section>
      <h2>{t("Private plans", "Özel planlar")}</h2>
      <p>
        {t(
          "Open a product to compare cash needs or draft a custom design. Only you can see these plans.",
          "Nakit ihtiyacını karşılaştırmak veya özel tasarım hazırlamak için ürün açın. Bu planları yalnızca siz görebilirsiniz.",
        )}
      </p>
      {!items.length && <p className="empty">{t("No saved plans.", "Kayıtlı plan yok.")}</p>}
      {items.map((p) => (
        <button key={p.spec} className="ex-item" onClick={() => load({ tab: "plans", spec: p.spec })}>
          <span>
            <strong>{p.name || p.spec}</strong>
            <small>
              {[
                p.revision || t("No longer listed", "Listeden kaldırıldı"),
                date(p.updated_at),
                p.kind && label(t, p.kind),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {p.scenarios.map((s, i) => (
              <small key={i}>
                {t("Scenario", "Senaryo")} {i + 1} · {t("After costs", "Giderlerden sonra")} {money(s.net)}
              </small>
            ))}
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      ))}
    </section>
  );
}
const fields = [
  ["quantity", "Units to buy", "Alınacak adet"],
  ["sold", "Units expected to sell", "Beklenen satış adedi"],
  ["landed", "Landed cost per unit", "Birim ithalat maliyeti"],
  ["price", "Selling price per unit", "Birim satış fiyatı"],
  ["selling", "Selling cost per unit sold", "Satılan birim başına gider"],
  ["setup", "One-off costs", "Tek seferlik giderler"],
];
export function PlanEditor({ t, item, send }) {
  const original = item.document;
  const [count, change] = useState(original?.scenarios.length ?? 1);
  const b = original?.brief;
  const [kind, choose] = useState(b?.kind || "");
  function save(document) {
    send({ action: "plan", spec: item.spec, version: item.version, document });
  }
  function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k) => form.get(k)?.trim() || null;
    const scenarios = Array.from({ length: count }, (_, i) =>
      Object.fromEntries(
        fields.map(([k], j) => {
          const v = value(k + i);
          return [k, j < 2 ? Number(v) : v?.replace(",", ".")];
        }),
      ),
    );
    const brief = kind
      ? {
          kind,
          requirements: value("requirements"),
          minimum: value("minimum") ? Number(value("minimum")) : null,
          rights: value("rights"),
          confidentiality: value("confidentiality"),
          design: value("design"),
          from: value("from"),
          until: value("until"),
        }
      : null;
    if (
      (original?.scenarios.length > count || (b && !brief)) &&
      !confirm(
        t(
          "Remove omitted sections from this saved plan?",
          "Seçilmeyen bölümler kayıtlı plandan silinsin mi?",
        ),
      )
    )
      return;
    save({ scenarios, brief });
  }
  return (
    <>
      <h1>{t("Private plan", "Özel plan")}</h1>
      <p>{[item.name || item.spec, item.variant, item.revision].filter(Boolean).join(" · ")}</p>
      {original && (
        <p role="status">
          {t("Saved privately", "Özel olarak kaydedildi")} · {date(item.updated_at)}
        </p>
      )}
      {!item.active && (
        <p className="warning">
          {t(
            "This revision is no longer listed. You can read or clear your plan.",
            "Bu sürüm artık listelenmiyor. Planınızı okuyabilir veya silebilirsiniz.",
          )}
        </p>
      )}
      <Summary t={t} scenarios={item.scenarios} />
      <form onSubmit={submit} autoComplete="off">
        <fieldset disabled={!item.active}>
          <h2>{t("Cash assumptions", "Nakit varsayımları")}</h2>
          <p>
            {t(
              "Enter AUD amounts on the same cost basis. Enter zero only for known zero costs. Expected sales cannot exceed units bought.",
              "Aynı maliyet esasına göre AUD girin. Sadece sıfır olduğu bilinen tutarlara sıfır yazın. Satış adedi alım adedini aşamaz.",
            )}
          </p>
          <label>
            {t("Scenarios", "Senaryolar")}
            <select name="count" value={count} onChange={(e) => change(Number(e.target.value))}>
              <option value="0">{t("Custom brief only", "Yalnızca özel talep")}</option>
              <option value="1">1</option>
              <option value="2">2</option>
            </select>
          </label>
          <div className="ex-pair">
            {[0, 1].map((i) => (
              <fieldset key={i} className="ex-panel" hidden={i >= count} disabled={i >= count}>
                <legend>
                  {t("Scenario", "Senaryo")} {i + 1}
                </legend>
                <div className="ex-inputs">
                  {fields.map(([k, en, tr], j) => (
                    <label key={k}>
                      {t(en, tr)}
                      <input
                        name={k + i}
                        required
                        defaultValue={original?.scenarios[i]?.[k] ?? ""}
                        {...(j < 2
                          ? { type: "number", min: j === 0 ? 1 : 0, max: 1000000, inputMode: "numeric" }
                          : {
                              inputMode: "decimal",
                              pattern: "(0|[1-9][0-9]{0,5})([.,][0-9]{1,2})?",
                              maxLength: 9,
                            })}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          <h2>{t("Custom product brief", "Özel ürün talebi")}</h2>
          <p>
            {t(
              "Record references only. This draft stays private and grants no rights. Leave unknown terms blank.",
              "Yalnızca referansları girin. Bu özel taslak herhangi bir hak tanımaz. Bilinmeyen koşulları boş bırakın.",
            )}
          </p>
          <label>
            {t("Customisation", "Özelleştirme")}
            <select name="kind" value={kind} onChange={(e) => choose(e.target.value)} required={!count}>
              <option value="">{t("None", "Yok")}</option>
              {["label", "packaging", "variant", "oem", "odm"].map((k) => (
                <option key={k} value={k}>
                  {label(t, k)}
                </option>
              ))}
            </select>
          </label>
          <fieldset disabled={!kind} hidden={!kind}>
            <label>
              {t("Requirements", "Gereksinimler")}
              <textarea
                name="requirements"
                required
                minLength={2}
                maxLength={240}
                defaultValue={b?.requirements}
              />
            </label>
            <div className="grid">
              <label>
                {t("Minimum order quantity", "Asgari sipariş adedi")}
                <input name="minimum" type="number" min={1} max={1000000} defaultValue={b?.minimum ?? ""} />
              </label>
              {[
                ["rights", "Rights reference", "Hak belgesi"],
                ["confidentiality", "Confidentiality terms", "Gizlilik koşulları"],
                ["design", "Signed design reference", "İmzalı tasarım referansı"],
              ].map(([k, en, tr]) => (
                <label key={k}>
                  {t(en, tr)}
                  <input name={k} minLength={2} maxLength={240} defaultValue={b?.[k] ?? ""} />
                </label>
              ))}
              <label>
                {t("Term start", "Başlangıç tarihi")}
                <input name="from" type="date" defaultValue={b?.from ?? ""} />
              </label>
              <label>
                {t("Term end", "Bitiş tarihi")}
                <input name="until" type="date" defaultValue={b?.until ?? ""} />
              </label>
            </div>
            <p>
              {t(
                "Enter both term dates or leave both blank.",
                "İki tarihi de girin ya da ikisini de boş bırakın.",
              )}
            </p>
          </fieldset>
          {item.active && <button className="primary">{t("Save private plan", "Özel planı kaydet")}</button>}
        </fieldset>
      </form>
      {original && (
        <button
          className="plain"
          onClick={() => {
            if (
              confirm(
                t(
                  "Delete all scenarios and the private brief for this revision?",
                  "Bu sürümün tüm senaryoları ve özel talebi silinsin mi?",
                ),
              )
            )
              save(null);
          }}
        >
          {t("Clear private plan", "Özel planı sil")}
        </button>
      )}
    </>
  );
}
