import React from "react";

function Metric({ label, count, target }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>
        {count} <span>/ {target}</span>
      </strong>
      <progress max={target} value={Math.min(count, target)} aria-label={label} />
    </div>
  );
}

export default function Progress({ t, overview, online, reviewer }) {
  if (!online || !overview)
    return <p>{t("Reconnect to see synced totals.", "Eşitlenen toplamları görmek için bağlanın.")}</p>;
  const { progress: p, reserved } = overview;
  const remaining = Math.floor(((67108864 - reserved) * 10) / 1048576) / 10;
  return (
    <section className="coverage">
      <h2>{t("Launch progress", "Açılış hedefleri")}</h2>
      <p>
        {reviewer
          ? t(
              "All privately accepted visits in staging.",
              "Test ortamında özel olarak onaylanan tüm ziyaretler.",
            )
          : t(
              "Only accepted visits you can access count here.",
              "Yalnızca erişebildiğiniz onaylı ziyaretler sayılır.",
            )}
      </p>
      <div className="metrics">
        <Metric
          label={t("Categories covered", "Tamamlanan kategoriler")}
          count={p.covered}
          target={p.targets.categories}
        />
        <Metric label={t("Suppliers", "Tedarikçiler")} count={p.suppliers} target={p.targets.suppliers} />
        <Metric label={t("Products", "Ürünler")} count={p.products} target={p.targets.products} />
      </div>
      <details>
        <summary>{t("Category breakdown", "Kategori dökümü")}</summary>
        <p>
          {t(
            "A category needs three suppliers with at least three distinct models each. A supplier counts once across all categories.",
            "Her kategori için en az üçer farklı model sunan üç tedarikçi gerekir. Aynı tedarikçi toplamda bir kez sayılır.",
          )}
        </p>
        <p>
          {t("Accepted visits", "Onaylı ziyaretler")} · {p.accepted} / {p.visits}
          <br />
          {t("Suppliers with three or more models", "En az üç modeli olan tedarikçiler")} · {p.selected} /{" "}
          {p.suppliers}
        </p>
        {(p.unlinked > 0 || p.missing > 0 || p.ambiguous > 0 || p.repeated > 0) && (
          <p className="warning">
            {t("Excluded from totals", "Toplam dışında")}
            <br />
            {t("Visits without a supplier link", "Tedarikçisiz ziyaretler")} · {p.unlinked}
            <br />
            {t("Missing model code or category", "Model kodu veya kategori eksik")} · {p.missing}
            <br />
            {t("Models in conflicting categories", "Kategori çakışması olan modeller")} · {p.ambiguous}
            <br />
            {t("Repeat records", "Yinelenen kayıtlar")} · {p.repeated}
          </p>
        )}
        {p.categories.length ? (
          <ul>
            {p.categories.map((c) => (
              <li key={c.name}>
                <div>
                  <strong>{c.name}</strong>
                  <small>{c.covered ? t("Covered", "Tamamlandı") : t("In progress", "Devam ediyor")}</small>
                </div>
                <div>
                  {c.qualified} / 3 {t("qualifying suppliers", "uygun tedarikçi")}
                  <small>
                    {c.products} {t(c.products === 1 ? "product" : "products", "ürün")} · {c.suppliers}{" "}
                    {t(c.suppliers === 1 ? "supplier" : "suppliers", "tedarikçi")}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("No accepted models with a category yet.", "Henüz kategorisi olan onaylı model yok.")}</p>
        )}
      </details>
      <div className="capacity">
        {!overview.reviewer && <span>{t("No reviewer assigned", "İncelemeci atanmadı")}</span>}
        <span>
          {t("Shared storage left", "Kalan ortak alan")} · {remaining} / 64 MiB
        </span>
      </div>
    </section>
  );
}
