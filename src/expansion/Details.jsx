import React from "react";
import { TrendingUp } from "lucide-react";

const labels = {
  label: ["Private label", "Özel marka"],
  packaging: ["Packaging", "Ambalaj"],
  variant: ["Variant", "Varyant"],
  oem: ["OEM", "OEM"],
  odm: ["ODM", "ODM"],
  restock: ["Restock", "Stok yenile"],
  retain: ["Keep in range", "Katalogda tut"],
  rotate: ["Rotate out", "Katalogdan çıkar"],
  weekly: ["Weekly", "Haftalık"],
  monthly: ["Monthly", "Aylık"],
  seasonal: ["Seasonal", "Mevsimlik"],
  transit: ["In transit", "Yolda"],
  qc: ["Quality check", "Kalite kontrolü"],
  passed: ["Passed QC", "Kontrolü geçti"],
  blocked: ["Blocked", "Bloke"],
  ready: ["Australian ready stock", "Avustralya’da hazır stok"],
  samples: ["Australian sample available", "Avustralya’da numune var"],
  direct: ["China direct order", "Çin’den doğrudan sipariş"],
  request: ["Sample request available", "Numune talebi açık"],
  incoming: ["Restocking in progress", "Stok yenileniyor"],
  rising: ["Rising", "Artıyor"],
  flat: ["Unchanged", "Sabit"],
  falling: ["Falling", "Azalıyor"],
  profile: ["Supplier profile", "Tedarikçi profili"],
  description: ["Product description", "Ürün açıklaması"],
  material: ["Specification change", "Teknik değişiklik"],
  approve: ["Approved", "Onaylandı"],
  refer: ["Verification needed", "Doğrulama gerekiyor"],
  return: ["Returned", "İade edildi"],
  pending: ["Awaiting review", "İnceleme bekliyor"],
};
export const label = (t, k) => t(...labels[k]);
export const money = (cents) => (cents < 0 ? "−" : "") + "A$" + (Math.abs(cents) / 100).toFixed(2);
export const date = (x) =>
  new Date(x).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
const values = (form) => Object.fromEntries(new FormData(form));

export function Facts({ rows }) {
  return (
    <dl className="ex-facts">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Research({ t, data }) {
  const { prices, range, trends } = data;
  return (
    <>
      <h2>{t("Australian price comparison", "Avustralya fiyat karşılaştırması")}</h2>
      <p>
        {t(
          "One matching unit delivered to 4000, including GST. Illustrative prices only.",
          "4000 posta koduna teslim edilen eşdeğer tek ürün, GST dahil. Yalnızca örnek fiyatlar.",
        )}
      </p>
      {range ? (
        <strong className="ex-range">
          {money(range.low)} – {money(range.high)}
        </strong>
      ) : (
        <p className="empty">
          {t(
            "Two current comparable sources are needed.",
            "İki güncel ve karşılaştırılabilir kaynak gerekiyor.",
          )}
        </p>
      )}
      {prices.map((p) => (
        <div className="ex-observation" key={p.label + p.observed_at}>
          <div className="between">
            {p.label}
            <b>{money(p.price_cents)}</b>
          </div>
          <small>
            {date(p.observed_at)} · {t("Valid until", "Geçerlilik")} {date(p.expires_at)}
          </small>
        </div>
      ))}
      <h2>{t("Australian search interest", "Avustralya arama ilgisi")}</h2>
      {!trends.length && <p className="empty">{t("No current comparison.", "Güncel karşılaştırma yok.")}</p>}
      {trends.map((p) => (
        <div className="ex-observation" key={p.label + p.observed_at}>
          <div className="between">
            <b>{label(t, p.movement)}</b>
            <strong>
              {p.previous_week} → {p.current_week}
            </strong>
          </div>
          <p>
            {t(
              "Search index over two consecutive weeks. Sales are measured separately.",
              "İki ardışık haftanın arama endeksi. Satışlar ayrı ölçülür.",
            )}
          </p>
          <small>
            {p.label} · {date(p.observed_at)} · {t("Valid until", "Geçerlilik")} {date(p.expires_at)}
          </small>
        </div>
      ))}
    </>
  );
}

function Proposal({ t, item, send }) {
  return (
    <form
      className="ex-editor"
      onSubmit={(e) => {
        e.preventDefault();
        const { kind, body } = values(e.currentTarget);
        send({
          action: "propose",
          kind,
          body,
          spec: kind === "profile" ? null : item.spec,
          base:
            kind === "profile" ? item.profile_version : kind === "description" ? item.description_version : 0,
        });
      }}
    >
      <h2>{t("Propose an update", "Güncelleme öner")}</h2>
      <p>
        {t(
          "Changes need independent review. A specification change also needs fresh verification.",
          "Güncellemeler bağımsız inceleme gerektirir. Teknik değişiklikler ayrıca yeniden doğrulanır.",
        )}
      </p>
      <label>
        {t("Change type", "Değişiklik türü")}
        <select name="kind">
          {["description", "profile", "material"].map((k) => (
            <option key={k} value={k}>
              {label(t, k)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Proposed text", "Önerilen metin")}
        <textarea name="body" required minLength={2} maxLength={600} rows={4} />
      </label>
      <button className="primary">{t("Send for review", "İncelemeye gönder")}</button>
    </form>
  );
}

export function Details({ t, item: d, role, send, load }) {
  return (
    <>
      <h1>{d.name}</h1>
      <p>
        {d.category} · {d.display_name} · {d.supplier}
        <br />
        {d.product_code} · {d.model} · {d.variant} · {d.revision}
      </p>
      {d.alert && (
        <p className="ex-signal">
          <TrendingUp />
          {t("Search interest rose for this saved product.", "Kaydedilen bu ürüne arama ilgisi arttı.")}
        </p>
      )}
      {role !== "supplier" && (
        <button
          className="ex-open"
          onClick={() => load({ tab: role === "buyer" ? "plans" : "portfolio", spec: d.spec })}
        >
          {role === "buyer"
            ? t("Open private plan", "Özel planı aç")
            : t("Compare batches", "Partileri karşılaştır")}
        </button>
      )}
      <div className="ex-columns">
        <section>
          <h2>{t("Australian stock", "Avustralya stoku")}</h2>
          <Facts
            rows={[
              [t("Ready to sell", "Satışa hazır"), d.ready],
              [t("Free samples", "Ücretsiz numuneler"), d.samples],
              [t("In transit", "Yolda"), d.incoming],
            ]}
          />
          <p>
            {d.statuses.map((k) => label(t, k)).join(" · ") ||
              t("No active supply route", "Aktif tedarik yolu yok")}
          </p>
          {d.profile && (
            <>
              <h2>{label(t, "profile")}</h2>
              <p>{d.profile}</p>
            </>
          )}
          {d.description && (
            <>
              <h2>{label(t, "description")}</h2>
              <p>{d.description}</p>
            </>
          )}
          {role === "buyer" && (
            <form
              key={d.privateNote.version}
              className="ex-editor"
              onSubmit={(e) => {
                e.preventDefault();
                send({
                  action: "save",
                  spec: d.spec,
                  saved: true,
                  note: values(e.currentTarget).note,
                  version: d.privateNote.version,
                });
              }}
            >
              <h2>{t("Private shortlist", "Özel listem")}</h2>
              <label>
                {t("Note visible only to you", "Yalnızca sizin görebildiğiniz not")}
                <textarea rows={3} name="note" defaultValue={d.privateNote.note} maxLength={600} />
              </label>
              <div className="row">
                <button className="primary">
                  {d.saved ? t("Save note", "Notu kaydet") : t("Save to shortlist", "Listeye ekle")}
                </button>
                {d.saved && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          t(
                            "Remove this product and delete your note?",
                            "Ürün listeden kaldırılsın ve notunuz silinsin mi?",
                          ),
                        )
                      )
                        send({
                          action: "save",
                          spec: d.spec,
                          saved: false,
                          note: "",
                          version: d.privateNote.version,
                        });
                    }}
                  >
                    {t("Remove", "Kaldır")}
                  </button>
                )}
              </div>
            </form>
          )}
          {role === "review" && (
            <>
              <h2>{t("Stock requests", "Stok talepleri")}</h2>
              {d.demand ? (
                <Facts
                  rows={[
                    [t("Requests", "Talepler"), d.demand.requests],
                    [t("Shipped", "Sevk edildi"), d.demand.served],
                    [t("Unmet", "Karşılanmadı"), d.demand.unmet],
                  ]}
                />
              ) : (
                <p>{t("Insufficient data for a private summary.", "Gizlilik için yeterli veri yok.")}</p>
              )}
              <p>
                {t(
                  "A shipment counts against one linked request. Views and saved products are excluded.",
                  "Bir sevkiyat yalnızca bağlı olduğu talebi karşılar. Görüntülemeler ve kaydedilen ürünler dahil değildir.",
                )}
              </p>
            </>
          )}
        </section>
        <section>
          {role === "supplier" ? (
            <Proposal {...{ t, item: d, send }} />
          ) : (
            <Research t={t} data={d.research} />
          )}
        </section>
      </div>
    </>
  );
}

export function Changes({ t, items, send }) {
  return (
    <div>
      {!items.length && <p className="empty">{t("No updates submitted.", "Gönderilen güncelleme yok.")}</p>}
      {items.map((p) => (
        <article key={p.id} className="ex-change">
          <div className="between">
            <h2>{label(t, p.kind)}</h2>
            <strong>{label(t, p.outcome || "pending")}</strong>
          </div>
          <p>
            {[p.display_name, p.name || p.spec, p.revision, date(p.created_at)].filter(Boolean).join(" · ")}
          </p>
          <div className="ex-proposal">{p.body}</div>
          {p.reason && (
            <p>
              {date(p.recorded_at)} · {p.reason}
            </p>
          )}
          {p.can_review && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const outcome = e.nativeEvent.submitter?.value;
                if (outcome)
                  send({ action: "decide", proposal: p.id, outcome, reason: values(e.currentTarget).reason });
              }}
            >
              <label>
                {t("Review reason", "İnceleme gerekçesi")}
                <input name="reason" required minLength={2} maxLength={240} />
              </label>
              <div className="row">
                {p.current &&
                  (p.kind === "material" ? (
                    <button className="primary" value="refer">
                      {t("Refer for verification", "Doğrulamaya ilet")}
                    </button>
                  ) : (
                    <button className="primary" value="approve">
                      {t("Approve text", "Metni onayla")}
                    </button>
                  ))}
                <button value="return">{t("Return for changes", "Düzeltme iste")}</button>
              </div>
            </form>
          )}
        </article>
      ))}
    </div>
  );
}
