import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import JsBarcode from "jsbarcode";
import { spacedBarcode } from "../../warehouse/barcodes.js";
import { stockLabels } from "../services/field/api.js";

const kinds = {
  batch: ["Batch · Check QC", "Parti · Kontrol et"],
  master: ["Sealed master · Do not send", "Mühürlü referans · Gönderme"],
  sample: ["Free sample · Check claim", "Ücretsiz numune · Hakkı kontrol et"],
};

function Barcode({ value }) {
  const target = {};
  JsBarcode(target, value, { format: "CODE128C", displayValue: false });
  const bits = target.encodings[0].data;
  // 12 blank modules at each edge. Render black bars as vector paths
  // so printer background graphics and screen resolution do not matter.
  let path = "";
  for (const run of bits.matchAll(/1+/g)) {
    path += "M" + (12 + run.index) + " 0h" + run[0].length + "v36h-" + run[0].length + "Z";
  }
  return (
    <svg
      role="img"
      aria-label={"Code 128 · " + value}
      viewBox={"0 0 " + (bits.length + 24) + " 36"}
      preserveAspectRatio="none"
    >
      <path d={path} fill="black" />
    </svg>
  );
}

function Sticker({ item, t }) {
  const id = item.tag || item.batch;
  return (
    <div className="stock-sticker" data-kind={item.kind}>
      <div>
        <b>{t(...kinds[item.kind])}</b>
        <b>{item.hub}</b>
      </div>
      <strong className={id.length > 28 ? "long-code" : ""}>{id}</strong>
      <div>
        {item.product_code} · {item.name}
      </div>
      <div>
        {item.variant} · {item.revision} · {item.spec}
      </div>
      <Barcode value={item.barcode} />
      <span>{spacedBarcode(item.barcode)}</span>
    </div>
  );
}

// Explicit page groups avoid clipped last rows and extra blank pages.
function Pages({ items, roll, t }) {
  const perPage = roll ? 1 : 18;
  return createPortal(
    <div className="stock-print">
      <style>{roll ? "@page{size:62mm 40mm;margin:0}" : "@page{size:A4 portrait;margin:0}"}</style>
      {Array.from({ length: Math.ceil(items.length / perPage) }, (_, i) => (
        <div key={i} className={roll ? "stock-roll" : "stock-sheet"}>
          {items.slice(i * perPage, (i + 1) * perPage).map((item) => (
            <Sticker key={item.barcode} item={item} t={t} />
          ))}
        </div>
      ))}
    </div>,
    document.body,
  );
}

export default function Labels({ t, sheet, execute, busy, submit }) {
  const [pick, select] = useState(sheet.focus || "all");
  const [roll, choose] = useState(false);
  const [offset, move] = useState(0);
  const [reason, note] = useState("");
  const list = sheet.labels.filter((l) => l.state !== "sent");
  const items = list.filter((l) => pick === "all" || pick === l.kind || pick === l.barcode);
  const item = items[offset];
  const one = items.length === 1;
  async function print() {
    // Check for retirement or dispatch since opening the preview.
    const { labels } = await stockLabels({ batch: sheet.batch });
    const current = new Set(labels.filter((l) => l.state !== "sent").map((l) => l.barcode));
    if (items.some((l) => !current.has(l.barcode))) throw new Error("barcode");
    window.print();
  }
  if (!item)
    return (
      <p role="alert">
        {t("Reopen the batch for current labels.", "Güncel etiketler için partiyi tekrar açın.")}
      </p>
    );
  return (
    <fieldset className="label-editor" disabled={busy}>
      <div className="grid">
        <label>
          {t("Labels to print", "Yazdırılacak etiketler")}
          <select
            name="print-label"
            value={pick}
            onChange={(e) => {
              select(e.target.value);
              move(0);
              note("");
            }}
          >
            <option value="all">
              {t("All current labels", "Tüm geçerli etiketler")} · {list.length}
            </option>
            {list.some((l) => l.kind === "sample") && (
              <option value="sample">{t("Free samples only", "Yalnızca ücretsiz numuneler")}</option>
            )}
            {list.map((l) => (
              <option key={l.barcode} value={l.barcode}>
                {l.tag || l.batch} · {t(...kinds[l.kind])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Paper", "Kâğıt")}
          <select
            name="paper"
            value={roll ? "roll" : "a4"}
            onChange={(e) => choose(e.target.value === "roll")}
          >
            <option value="a4">{t("A4 · 18 per sheet", "A4 · Sayfada 18 adet")}</option>
            <option value="roll">{t("Roll · 62 × 40 mm", "Rulo · 62 × 40 mm")}</option>
          </select>
        </label>
      </div>
      <div className="sticker-preview">
        <Sticker item={item} t={t} />
        {!one && (
          <div className="row">
            <button disabled={offset === 0} onClick={() => move(offset - 1)}>
              {t("Previous", "Önceki")}
            </button>
            <span>
              {offset + 1} / {items.length}
            </span>
            <button disabled={offset === items.length - 1} onClick={() => move(offset + 1)}>
              {t("Next", "Sonraki")}
            </button>
          </div>
        )}
      </div>
      <p>
        {t(
          "Print at 100% with headers and footers off. Each label measures 62 × 40 mm. Remove old stickers before applying a new one.",
          "Üst ve alt bilgileri kapatıp %100 ölçekte yazdırın. Etiket boyutu 62 × 40 mm. Yeni etiketi yapıştırmadan önce eskisini çıkarın.",
        )}
      </p>
      <button className="primary" onClick={() => execute(print)}>
        <Printer />
        {t("Print labels", "Etiketleri yazdır")} · {items.length}
      </button>
      {one && (
        <details className="block">
          <summary>{t("Replace a lost or damaged label", "Kayıp veya hasarlı etiketi yenile")}</summary>
          <p>
            {t(
              "This retires the old barcode permanently. The stock ID and quantity stay the same.",
              "Eski barkod kalıcı olarak iptal edilir. Stok kimliği ve miktarı değişmez.",
            )}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit({ action: "relabel", batch: item.batch, barcode: item.barcode, note: reason });
            }}
          >
            <label>
              {t("Reason for replacement", "Yenileme gerekçesi")}
              <input
                required
                maxLength={140}
                name="label-note"
                value={reason}
                onChange={(e) => note(e.target.value)}
              />
            </label>
            <button disabled={!reason.trim()}>
              {t("Retire and replace barcode", "Barkodu iptal et ve yenile")}
            </button>
          </form>
        </details>
      )}
      <Pages items={items} t={t} roll={roll} />
    </fieldset>
  );
}
