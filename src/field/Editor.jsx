import React, { useState } from "react";
import { ArrowLeft, Plus, Upload, Check, Download, ChevronRight } from "lucide-react";
import { companyFields, productFields, newProduct, kinds, complete } from "./model.js";
import { statuses } from "./words.js";

const required = new Set([
  "legal",
  "site",
  "categories",
  "consent",
  "name",
  "category",
  "price",
  "moq",
  "tag",
]);
const tabs = [
  ["Company", "Şirket"],
  ["Products", "Ürünler"],
  ["Files", "Dosyalar"],
  ["Review", "İnceleme"],
];
function Fields({ labels, data, change, t }) {
  return Object.entries(labels).map(([key, pair]) => {
    const props = {
      value: data[key] || "",
      maxLength: 2000,
      name: key,
      onChange: (e) => change({ [key]: e.target.value }),
    };
    const long = ["terms", "consent", "notes", "otherSites", "licences"].includes(key);
    return (
      <label key={key} className={long ? "wide" : ""}>
        {t(...pair)}
        {required.has(key) && " *"}
        {long ? (
          <textarea {...props} />
        ) : (
          <input {...props} inputMode={["moq", "pack", "increment"].includes(key) ? "numeric" : "text"} />
        )}
      </label>
    );
  });
}

export default function Editor({
  visit: v,
  staff,
  t,
  back,
  edit,
  upload,
  verify,
  links,
  queue,
  busy,
  remote,
  overview,
  resolve,
  retry,
  cancel,
  saved,
}) {
  const [tab, setTab] = useState(0);
  const [kind, setKind] = useState("registration");
  const [product, setProduct] = useState("");
  const [note, setNote] = useState("");
  const [decision, confirmIdentity] = useState("");
  const [reject, setReject] = useState("");
  const b = v.body;
  const reviewer = staff.role === "reviewer";
  const readOnly = reviewer || !["draft", "returned"].includes(v.status) || !!v.pending;
  const conflict = remote && remote.version > v.version;
  const editable = !readOnly && !busy;
  const update = (patch) => edit({ ...v, body: { ...b, ...patch } });
  const productName = (p) => p.name || p.tag || t("Unnamed product", "İsimsiz ürün");
  const reference = b.products.find((p) => p.id === product);
  const confirmation = [v.version, v.match].join("/");
  const canLink = v.match === "new" || v.match?.startsWith("S-");
  const lastReturn = v.history.findLast((e) => e.action === "return");
  return (
    <>
      <button className="plain" onClick={back} disabled={busy}>
        <ArrowLeft />
        {t("Visits", "Ziyaretler")}
      </button>
      <h1>{b.company.legal || t("New visit", "Yeni ziyaret")}</h1>
      <p className="meta">
        {v.supplier && v.supplier + " · "}
        {v.candidate && "C-" + v.candidate + " · "}
        {v.owner || staff.code} · {t(...statuses[v.status])} · {saved}
      </p>
      {lastReturn && v.status === "returned" && <p className="warning">{lastReturn.note}</p>}
      {conflict && (
        <div className="warning">
          <p>
            {t("New server version", "Yeni sunucu sürümü")} {remote.version}
          </p>
          <details>
            <summary>{t("Compare server copy", "Sunucu kopyasını karşılaştır")}</summary>
            <pre>{JSON.stringify(remote.body, null, 2)}</pre>
          </details>
          <button type="button" disabled={busy} onClick={resolve}>
            {t("Use server copy", "Sunucu kopyasını kullan")}
          </button>
        </div>
      )}
      {v.pending && (
        <div className="between block">
          <span>{t("Queued for sync", "Eşitleme sırasında")}</span>
          {!busy && (
            <>
              <button onClick={retry}>{t("Retry sync", "Tekrar eşitle")}</button>
              {!reviewer && <button onClick={cancel}>{t("Edit local copy", "Yerel kopyayı düzenle")}</button>}
            </>
          )}
        </div>
      )}
      <nav>
        {tabs.map((label, i) => (
          <button key={i} aria-current={tab === i ? "step" : undefined} onClick={() => setTab(i)}>
            {t(...label)}
          </button>
        ))}
      </nav>
      {tab === 0 && (
        <section>
          <h2>{t("Company and facility", "Şirket ve tesis")}</h2>
          <p>{t("Fields marked * are needed for review.", "İnceleme için * işaretli alanlar gereklidir.")}</p>
          <fieldset disabled={!editable} className="grid">
            <label>
              {t("Visit date", "Ziyaret tarihi")} *
              <input type="date" value={b.date} onChange={(e) => update({ date: e.target.value })} />
            </label>
            <label>
              {t("Facility type", "Tesis türü")}
              <select value={b.type} onChange={(e) => update({ type: e.target.value })}>
                <option value="factory">{t("Factory", "Fabrika")}</option>
                <option value="showroom">Showroom</option>
                <option value="warehouse">{t("Warehouse", "Depo")}</option>
                <option value="other">{t("Other", "Diğer")}</option>
              </select>
            </label>
            <Fields
              labels={companyFields}
              data={b.company}
              change={(patch) => update({ company: { ...b.company, ...patch } })}
              t={t}
            />
            <label className="wide">
              {t("Second operator code, if sharing", "Paylaşım için ikinci görevlinin kodu")}
              <input
                maxLength={32}
                disabled={!!v.owner && v.owner !== staff.code}
                value={b.partner}
                onChange={(e) => update({ partner: e.target.value.toUpperCase() })}
              />
            </label>
          </fieldset>
          <details>
            <summary>{t("Reference numbers", "Referans numaraları")}</summary>
            <p>
              {t("Candidate ID", "Aday kimliği")} · {b.supplierId}
            </p>
            <p>
              {t("Facility", "Tesis")} · {b.facilityId}
            </p>
            <p>
              {t("Visit", "Ziyaret")} · {v.id}
            </p>
          </details>
        </section>
      )}
      {tab === 1 && (
        <section>
          <h2>
            {t("Selected products", "Seçilen ürünler")} · {b.products.length}
          </h2>
          <p>
            {t(
              "Aim for three different products. Match each sample to its physical tag. Use letters, digits and hyphens.",
              "Üç farklı ürün hedefleyin. Her numuneyi fiziksel etiketiyle eşleştirin. Harf, rakam ve kısa çizgi kullanın.",
            )}
          </p>
          <p>
            {t(
              "Use the same supplier model code on repeat visits. Products without a code stay out of launch totals.",
              "Tekrar ziyaretlerde aynı model kodunu kullanın. Kodsuz ürünler açılış toplamlarına eklenmez.",
            )}
          </p>
          {b.products.map((p, i) => (
            <details className="product" key={p.id} open>
              <summary>
                {v.numbers?.[p.id] ? "P-" + v.numbers[p.id] + " · " : i + 1 + ". "}
                {productName(p)}
                {p.name && " · " + p.tag}
              </summary>
              <fieldset disabled={!editable} className="grid">
                <Fields
                  labels={productFields}
                  data={p}
                  t={t}
                  change={(patch) =>
                    update({ products: b.products.map((q) => (q === p ? { ...q, ...patch } : q)) })
                  }
                />
              </fieldset>
              <p>
                {t("Product", "Ürün")} · {p.id}
                <br />
                {t("Sample", "Numune")} · {p.unitId}
              </p>
            </details>
          ))}
          {editable &&
            b.products.length > 1 &&
            !v.numbers?.[b.products.at(-1).id] &&
            !b.files.some((f) => f.product === b.products.at(-1).id) && (
              <button
                onClick={() => {
                  if (
                    confirm(t("Remove the last unsynced product?", "Eşitlenmemiş son ürün kaldırılsın mı?"))
                  ) {
                    setProduct("");
                    update({ products: b.products.slice(0, -1) });
                  }
                }}
              >
                {t("Remove last product", "Son ürünü kaldır")}
              </button>
            )}
          {editable && (
            <button onClick={() => update({ products: [...b.products, newProduct()] })}>
              <Plus />
              {t("Add product", "Ürün ekle")}
            </button>
          )}
        </section>
      )}
      {tab === 2 && (
        <section>
          <h2>
            {t("Private evidence", "Özel belgeler")} · {b.files.length}
          </h2>
          <p>
            {t(
              "64 MiB shared across all test visits. Keep originals on the camera or phone. Leave this screen open until copying finishes.",
              "Tüm test ziyaretleri için toplam 64 MiB. Orijinalleri kamera veya telefonda tutun. Kopyalama bitene kadar ekranı açık bırakın.",
            )}
          </p>
          {!readOnly && (
            <fieldset disabled={busy} className="grid">
              <label>
                {t("Evidence type", "Belge türü")}
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  {Object.entries(kinds).map(([k, l]) => (
                    <option key={k} value={k}>
                      {t(...l)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Link to", "Bağlantı")}
                <select value={product} onChange={(e) => setProduct(e.target.value)}>
                  <option value="">{t("Entire visit", "Tüm ziyaret")}</option>
                  {b.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {productName(p)} · {p.tag}
                    </option>
                  ))}
                </select>
              </label>
              <label className="wide pick">
                <Upload />
                {t("Add a photo, document or DJI file", "Fotoğraf, belge veya DJI dosyası ekle")}
                <input
                  type="file"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    e.target.value = "";
                    if (file)
                      upload(file, { kind, product: product || null, revision: reference?.variant || "" });
                  }}
                />
              </label>
              <label className="wide">
                {t("Missing evidence and reason", "Eksik kanıt ve nedeni")}
                <textarea
                  value={b.missing}
                  maxLength={2000}
                  onChange={(e) => update({ missing: e.target.value })}
                />
              </label>
            </fieldset>
          )}
          {readOnly && b.missing && <p className="warning">{b.missing}</p>}
          {!b.files.length && <p>{t("No files attached.", "Dosya eklenmedi.")}</p>}
          {b.files.map((f) => (
            <div className="file" key={f.id}>
              <strong>{f.name}</strong>
              <p>
                {t(...kinds[f.kind])} ·{" "}
                {f.product ? productName(b.products.find((p) => p.id === f.product)) : t("Visit", "Ziyaret")}{" "}
                {f.revision} · {f.bytes.toLocaleString()} {t("bytes", "bayt")}
              </p>
              <details>
                <summary>SHA-256</summary>
                <p>{f.digest}</p>
              </details>
              <div className="row">
                {v.local?.includes(f.id) ? (
                  <span>{t("On this device", "Bu cihazda")}</span>
                ) : links[f.id] ? (
                  <a href={links[f.id]} download={f.name}>
                    <Download />
                    {t("Verified · Download", "Doğrulandı · İndir")}
                  </a>
                ) : (
                  <button disabled={busy} onClick={() => verify(f)}>
                    <Check />
                    {t("Verify upload", "Yüklemeyi doğrula")}
                  </button>
                )}
                {editable && (
                  <button onClick={() => update({ files: b.files.filter((x) => x !== f) })}>
                    {t("Remove", "Kaldır")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
      )}
      {tab === 3 && (
        <section>
          <h2>{t("Visit receipt", "Ziyaret kaydı")}</h2>
          <p>
            {t("Products", "Ürünler")} · {b.products.length} &nbsp; {t("Files", "Dosyalar")} ·{" "}
            {b.files.length} &nbsp; {t("Version", "Sürüm")} · {v.version}
          </p>
          {!readOnly && (
            <>
              {!complete(b) && (
                <p className="warning">
                  {t(
                    "Fill all required fields, including price and a positive whole MOQ. Add files or explain what is missing.",
                    "Fiyat ve pozitif tam sayı minimum sipariş dâhil zorunlu alanları doldurun. Dosya ekleyin veya eksikleri açıklayın.",
                  )}
                </p>
              )}
              {!overview?.reviewer && (
                <p className="warning">
                  {t(
                    "Use Sync draft until an independent reviewer is available.",
                    "Bağımsız incelemeci atanana kadar Taslağı eşitle seçeneğini kullanın.",
                  )}
                </p>
              )}
              {(!b.company.registration?.trim() ||
                !b.files.some((f) => f.kind === "registration" && !f.product)) && (
                <p>
                  {t(
                    "For approval, enter a registration number and attach a registration document to the entire visit.",
                    "Onay için kayıt numarasını girin ve kayıt belgesini tüm ziyarete ekleyin.",
                  )}
                </p>
              )}
              <button
                className="primary"
                disabled={busy || !overview?.reviewer || !complete(b) || conflict}
                onClick={() => queue("submit")}
              >
                {t("Submit for review", "İncelemeye gönder")}
              </button>
            </>
          )}
          {reviewer && v.status === "submitted" && !v.pending && (
            <>
              <p>
                {t(
                  "Verify and inspect each file first. Acceptance keeps this visit private.",
                  "Önce her dosyayı doğrulayıp inceleyin. Onaylanan ziyaret gizli kalır.",
                )}
              </p>
              <h2>{t("Supplier identity", "Tedarikçi kimliği")}</h2>
              <p>
                {b.company.legal} · {b.company.registration}
              </p>
              {canLink ? (
                <label className="confirm-supplier">
                  <input
                    type="checkbox"
                    checked={decision === confirmation}
                    onChange={(e) => confirmIdentity(e.target.checked ? confirmation : "")}
                  />
                  {v.match === "new"
                    ? t(
                        "I checked the registration document. Create a new supplier.",
                        "Kayıt belgesini kontrol ettim. Yeni tedarikçi oluştur.",
                      )
                    : t(
                        "I checked the registration document. Link this visit to ",
                        "Kayıt belgesini kontrol ettim. Ziyareti şu tedarikçiye bağla ",
                      ) + v.match}
                </label>
              ) : (
                <p className="warning">
                  {v.match === "conflict"
                    ? t(
                        "The registration number and legal name disagree with the register. Return for clarification.",
                        "Kayıt numarası ve şirket adı kayıtlarla uyuşmuyor. Açıklama için iade edin.",
                      )
                    : t(
                        "Return for a registration number and a company registration file linked to the entire visit.",
                        "Kayıt numarası ve tüm ziyarete bağlı şirket kayıt belgesi için iade edin.",
                      )}
                </p>
              )}
              <label>
                {t("Return a file or the whole visit", "Dosya veya ziyaret iadesi")}
                <select value={reject} onChange={(e) => setReject(e.target.value)}>
                  <option value="">{t("Entire visit", "Tüm ziyaret")}</option>
                  {b.files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Review note", "İnceleme notu")}
                <textarea maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="row">
                <button
                  disabled={busy || !note.trim()}
                  onClick={() => queue("return", { note, rejected: reject || undefined })}
                >
                  {t("Return for changes", "Düzeltme iste")}
                </button>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    !canLink ||
                    decision !== confirmation ||
                    !!reject ||
                    !!b.missing.trim() ||
                    !b.files.length ||
                    b.files.some((f) => !links[f.id])
                  }
                  onClick={() =>
                    queue("accept", {
                      note,
                      supplierDecision: v.match,
                      receipts: b.files.map((f) => f.digest),
                    })
                  }
                >
                  {t("Accept privately", "Özel olarak onayla")}
                </button>
              </div>
            </>
          )}
          <h2>{t("History", "Geçmiş")}</h2>
          {!v.history.length && <p>{t("No server receipt yet.", "Henüz sunucu kaydı yok.")}</p>}
          {v.history.map((h) => (
            <div className="file" key={h.version}>
              {t(...statuses[h.action])} · {h.actor}
              <p>
                {new Date(h.at).toLocaleString()} · {h.note}
              </p>
            </div>
          ))}
        </section>
      )}
      <footer className="between">
        {!readOnly && (
          <button disabled={busy || conflict} onClick={() => queue("save")}>
            {t("Sync draft", "Taslağı eşitle")}
          </button>
        )}
        {tab < 3 && (
          <button
            className="primary"
            onClick={() => {
              setTab(tab + 1);
              window.scrollTo(0, 0);
            }}
          >
            {t(...tabs[tab + 1])}
            <ChevronRight />
          </button>
        )}
      </footer>
    </>
  );
}
