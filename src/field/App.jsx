import React, { useEffect, useRef, useState } from "react";
import { Plus, RefreshCw, ChevronRight, WifiOff } from "lucide-react";
import { newVisit } from "./model.js";
import { errors, statuses } from "./words.js";
import Warehouse from "../warehouse/Warehouse.jsx";
import Progress from "./Progress.jsx";
import Editor from "./Editor.jsx";
import * as api from "../services/field/api.js";
import * as local from "../services/field/storage.js";

const Expansion = React.lazy(() => import("../expansion/Expansion.jsx"));
const Pilot = React.lazy(() => import("../pilot/Pilot.jsx"));

function merge(server, drafts) {
  const map = new Map(drafts.map((v) => [v.id, v]));
  server.forEach((v) => {
    if (!map.has(v.id)) map.set(v.id, v);
  });
  return [...map.values()];
}

export default function App() {
  const [lang, language] = useState(localStorage.getItem("field-lang") || "en");
  const t = (en, tr) => (lang === "tr" ? tr : en);
  const [online, network] = useState(navigator.onLine);
  const [ready, installed] = useState(false);
  const [showExpansion, expand] = useState(false);
  const [showPilot, pilot] = useState(false);
  const [showWarehouse, warehouse] = useState(false);
  const [overview, setOverview] = useState(null);
  const [staff, user] = useState(null);
  const [invite, setInvite] = useState(() => new URLSearchParams(location.hash.slice(1)).get("invite"));
  const [rows, setRows] = useState([]);
  const [server, remote] = useState([]);
  const [current, open] = useState("");
  const [busy, working] = useState(true);
  const [error, fail] = useState("");
  const [progress, report] = useState("");
  const [saved, stored] = useState("");
  const [links, urls] = useState({});
  const lock = useRef(false);
  const sequence = useRef(0);
  const v = rows.find((r) => r.id === current);
  const prev = server.find((r) => r.id === current);

  function release() {
    Object.values(links).forEach((url) => URL.revokeObjectURL(url));
    urls({});
  }
  function navigate(id) {
    release();
    open(id);
    fail("");
    stored("");
    window.scrollTo(0, 0);
  }
  function update(visit) {
    setRows((old) => [visit, ...old.filter((r) => r.id !== visit.id)]);
  }
  async function edit(visit) {
    const draft = { ...visit, dirty: true };
    update(draft);
    const seq = ++sequence.current;
    stored("saving");
    try {
      await local.save(staff.id, draft);
      if (seq === sequence.current) stored("saved");
    } catch {
      if (seq === sequence.current) {
        stored("failed");
        fail("storage");
      }
    }
  }

  function step(name, done, count) {
    report(name + " · " + done + " / " + count);
  }
  async function run(task) {
    if (lock.current) return;
    lock.current = true;
    working(true);
    fail("");
    try {
      await task();
    } catch (e) {
      const code = Object.hasOwn(errors, e.message)
        ? e.message
        : e.name === "QuotaExceededError"
          ? "storage"
          : "retry";
      fail(code);
      if (code === "session" || code === "denied") {
        release();
        warehouse(false);
        pilot(false);
        expand(false);
        setOverview(null);
        user(null);
        setRows([]);
        remote([]);
        open("");
        localStorage.removeItem("field-identity");
      }
      window.scrollTo(0, 0);
    } finally {
      working(false);
      report("");
      lock.current = false;
    }
  }
  async function refresh(identity, records) {
    const response = records ?? (await api.list());
    if (response.staff.id !== identity.id) throw new Error("session");
    setOverview(response.overview);
    const data = response.visits;
    const previous = await local.listDrafts(identity.id);
    const drafts = previous.filter((r) => r.dirty);
    remote(data);
    setRows(merge(data, drafts));
    // Keep the last editable server copy on this assigned device. A newer local
    // draft always wins locally until its owner resolves any conflict.
    const editable = data.filter(
      (r) => identity.role === "operator" && ["draft", "returned"].includes(r.status),
    );
    for (const r of previous) {
      if (!r.dirty && !editable.some((x) => x.id === r.id)) await local.forget(identity.id, r.id);
    }
    for (const r of editable) if (!drafts.some((x) => x.id === r.id)) await local.save(identity.id, r);
    return drafts;
  }
  async function send(identity, draft) {
    try {
      await api.sync(identity.id, draft, step);
      // A lost response or a failed refresh keeps the same request ID for retry.
      const data = await api.list();
      await local.forget(identity.id, draft.id);
      await refresh(identity, data);
      stored("");
      release();
    } catch (e) {
      if (
        identity.role === "reviewer" &&
        ["invalid", "replace", "integrity", "conflict", "identity"].includes(e.message)
      ) {
        await local.forget(identity.id, draft.id);
        await refresh(identity);
      } else if (e.message === "reviewer") {
        const copy = { ...draft, pending: undefined, dirty: true };
        await local.save(identity.id, copy);
        update(copy);
        await refresh(identity);
      } else if (e.message === "conflict") await refresh(identity);
      throw e;
    }
  }
  async function connect(email, password, ticket) {
    const cached = api.offlineUser();
    if (!email && !ticket && !cached) return;
    if (!email && !ticket && cached) {
      user(cached);
      setRows(await local.listDrafts(cached.id));
      if (!navigator.onLine) return;
    }
    const data = await api.login(email, password, ticket);
    setInvite(null);
    user(data.staff);
    const drafts = await refresh(data.staff, data);
    for (const draft of drafts) if (draft.pending) await send(data.staff, draft);
  }
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(() => installed(true))
        .catch(() => installed(false));
    }
    const on = () => network(true);
    const off = () => network(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    if (invite) {
      history.replaceState(null, "", location.pathname + location.search);
      working(false);
    } else run(() => connect());
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  const previous = useRef(online);
  useEffect(() => {
    if (online && !previous.current && busy) return;
    if (online && !previous.current && staff && !busy) {
      run(async () => {
        const data = await api.login();
        if (data.staff.id !== staff.id) throw new Error("session");
        const drafts = await refresh(staff, data);
        for (const draft of drafts) if (draft.pending) await send(staff, draft);
      });
    }
    previous.current = online;
  }, [online, busy, staff]);
  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem("field-lang", lang);
  }, [lang]);

  function queue(action, extra) {
    run(async () => {
      const draft = { ...v, dirty: true, pending: { action, requestId: crypto.randomUUID(), ...extra } };
      await local.save(staff.id, draft);
      update(draft);
      stored("saved");
      if (navigator.onLine) await send(staff, draft);
      window.scrollTo(0, 0);
    });
  }
  function upload(file, props) {
    run(async () => {
      const meta = await local.capture(staff.id, file, props, v.body.files, (done, total) =>
        step(file.name, done, total),
      );
      await edit({
        ...v,
        local: [...(v.local || []), meta.id],
        body: { ...v.body, files: [...v.body.files, meta] },
      });
    });
  }
  function resolve() {
    if (
      !confirm(
        t(
          "Replace your local changes with the server version?",
          "Yerel değişiklikler sunucu sürümüyle değiştirilsin mi?",
        ),
      )
    )
      return;
    run(async () => {
      await local.forget(staff.id, v.id);
      update(prev);
      stored("");
      release();
      fail("");
    });
  }

  return (
    <div className="frame">
      <header>
        <div className="brand">
          Lotwise <span>{t("Field", "Saha")}</span>
        </div>
        <div className="row">
          <button className="plain" onClick={() => language(lang === "en" ? "tr" : "en")}>
            {lang === "en" ? "Türkçe" : "English"}
          </button>
          {staff && (
            <button className="plain" disabled={busy || !online} onClick={() => run(api.logout)}>
              {t("Sign out", "Çıkış")}
            </button>
          )}
        </div>
      </header>
      <main className={staff ? "signed-in" : "access"}>
        <div className="between strip">
          <span>{t("Staging · Test data only", "Test ortamı · Yalnızca test verisi")}</span>
          <span>
            {!online && <WifiOff />}
            {!online
              ? t("Offline", "Çevrimdışı")
              : (showWarehouse && staff?.warehouse) ||
                  (showPilot && staff?.pilot) ||
                  (showExpansion && staff?.expansion)
                ? t("Online only", "İnternet gerekli")
                : ready
                  ? t("Offline ready", "Çevrimdışı hazır")
                  : t("Online", "Çevrimiçi")}
          </span>
        </div>
        {error && (
          <p className="error" role="alert">
            {t(...errors[error])}
          </p>
        )}
        {progress && (
          <div className="progress" role="status">
            {progress}
          </div>
        )}
        {!staff ? (
          busy ? (
            <div className="loading" aria-busy="true" />
          ) : (
            <form
              className="login"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                if (invite && f.get("password") !== f.get("confirm")) {
                  fail("mismatch");
                  return;
                }
                run(() => connect(f.get("email"), f.get("password"), invite));
              }}
            >
              {invite ? (
                <>
                  <h1>{t("Set your password", "Parolanızı belirleyin")}</h1>
                  <p>
                    {t(
                      "Choose a unique password of at least 12 characters for Lotwise Field staging.",
                      "Lotwise Saha test ortamı için en az 12 karakterden oluşan benzersiz bir parola seçin.",
                    )}
                  </p>
                  <label>
                    {t("New password", "Yeni parola")}
                    <input
                      type="password"
                      required
                      minLength={12}
                      autoComplete="new-password"
                      name="password"
                    />
                  </label>
                  <label>
                    {t("Confirm password", "Parolayı doğrulayın")}
                    <input
                      type="password"
                      required
                      minLength={12}
                      autoComplete="new-password"
                      name="confirm"
                    />
                  </label>
                  <button className="primary" disabled={!online}>
                    {t("Set password and sign in", "Parolayı belirle ve giriş yap")}
                  </button>
                  <button type="button" className="plain" onClick={() => location.replace("/")}>
                    {t("Back to sign in", "Giriş ekranına dön")}
                  </button>
                </>
              ) : (
                <>
                  <h1>{t("Factory visits", "Fabrika ziyaretleri")}</h1>
                  <p>
                    {t(
                      "Sign in on your assigned device. Drafts and files stay on this device for offline work.",
                      "Size ayrılan cihazda giriş yapın. Taslaklar ve dosyalar çevrimdışı çalışma için cihazda kalır.",
                    )}
                  </p>
                  <label>
                    {t("Staff email", "Personel e-postası")}
                    <input type="email" required autoComplete="username" name="email" />
                  </label>
                  <label>
                    {t("Password", "Parola")}
                    <input type="password" required autoComplete="current-password" name="password" />
                  </label>
                  <button className="primary" disabled={!online}>
                    {t("Sign in", "Giriş yap")}
                  </button>
                </>
              )}
            </form>
          )
        ) : showExpansion && staff.expansion ? (
          <React.Suspense fallback={<div className="loading" aria-busy="true" />}>
            <Expansion
              key={staff.id}
              t={t}
              online={online}
              back={() => expand(false)}
              expired={() =>
                run(async () => {
                  throw new Error("session");
                })
              }
            />
          </React.Suspense>
        ) : showPilot && staff.pilot ? (
          <React.Suspense fallback={<div className="loading" aria-busy="true" />}>
            <Pilot
              key={staff.id}
              t={t}
              online={online}
              back={() => pilot(false)}
              expired={() =>
                run(async () => {
                  throw new Error("session");
                })
              }
            />
          </React.Suspense>
        ) : showWarehouse && staff.warehouse ? (
          <Warehouse
            key={staff.id}
            t={t}
            online={online}
            back={() => warehouse(false)}
            expired={() =>
              run(async () => {
                throw new Error("session");
              })
            }
          />
        ) : v ? (
          <Editor
            key={v.id}
            overview={overview}
            {...{ staff, t, upload, links, queue, busy, resolve, edit }}
            visit={v}
            remote={prev}
            back={() => navigate("")}
            saved={
              saved === "saving"
                ? t("Saving…", "Kaydediliyor…")
                : saved === "failed"
                  ? t("Unsaved", "Kaydedilmedi")
                  : v.dirty
                    ? t("Saved on device", "Cihaza kaydedildi")
                    : t("Synced", "Eşitlendi")
            }
            verify={(f) =>
              run(async () => {
                const url = await api.verify(f, step);
                urls((old) => ({ ...old, [f.id]: url }));
              })
            }
            cancel={() => {
              fail("");
              edit({ ...v, pending: undefined });
            }}
            retry={() => run(() => send(staff, v))}
          />
        ) : (
          <section className="visits">
            <div className="between">
              <div>
                <h1>
                  {staff.role === "reviewer"
                    ? t("Review visits", "Ziyaretleri incele")
                    : t("Factory visits", "Fabrika ziyaretleri")}
                </h1>
                <p>
                  {staff.code} ·{" "}
                  {online
                    ? t("Private records", "Özel kayıtlar")
                    : t("Local drafts only", "Yalnızca yerel taslaklar")}
                </p>
              </div>
              <div className="row">
                {staff.expansion && (
                  <button
                    disabled={busy || !online}
                    onClick={() => {
                      fail("");
                      expand(true);
                    }}
                  >
                    {t("Launch catalogue", "Açılış kataloğu")}
                  </button>
                )}
                {staff.pilot && (
                  <button
                    disabled={busy || !online}
                    onClick={() => {
                      fail("");
                      pilot(true);
                    }}
                  >
                    {t("Order pilot", "Sipariş provası")}
                  </button>
                )}
                {staff.warehouse && (
                  <button
                    disabled={busy || !online}
                    onClick={() => {
                      fail("");
                      warehouse(true);
                    }}
                  >
                    {t("Warehouse", "Depo")}
                  </button>
                )}
                <button disabled={!online || busy} onClick={() => run(() => connect())}>
                  <RefreshCw />
                  {t("Refresh", "Yenile")}
                </button>
                {staff.role === "operator" && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => {
                      const draft = newVisit();
                      navigate(draft.id);
                      edit(draft);
                      navigator.storage?.persist?.().catch(() => {});
                    }}
                  >
                    <Plus />
                    {t("New visit", "Yeni ziyaret")}
                  </button>
                )}
              </div>
            </div>
            <Progress t={t} overview={overview} online={online} reviewer={staff.role === "reviewer"} />
            {busy && <div className="loading" aria-busy="true" />}
            {!rows.length && !busy && (
              <p className="empty">{t("No visits here yet.", "Henüz ziyaret yok.")}</p>
            )}
            {rows.map((r) => (
              <button key={r.id} className="entry" onClick={() => navigate(r.id)} disabled={busy}>
                <span>
                  <strong>
                    {r.supplier && r.supplier + " · "}
                    {r.body.company.legal || t("Unnamed visit", "İsimsiz ziyaret")}
                  </strong>
                  <small>
                    {r.body.date} · {r.body.products.length} {t("products", "ürün")} · {r.body.files.length}{" "}
                    {t("files", "dosya")}
                  </small>
                </span>
                <span>
                  {r.pending
                    ? t("Queued", "Sırada")
                    : r.dirty
                      ? t("On device", "Cihazda")
                      : t(...statuses[r.status])}
                  <ChevronRight />
                </span>
              </button>
            ))}
            {staff.role === "operator" && online && (
              <details>
                <summary>{t("Device storage", "Cihaz depolaması")}</summary>
                <p>
                  {t(
                    "After checking your originals and the reviewer’s receipt, remove cached file parts for completed visits. Keep this app closed in other tabs.",
                    "Orijinalleri ve inceleme kaydını kontrol ettikten sonra tamamlanan ziyaretlerin dosya önbelleğini temizleyin. Diğer sekmeleri kapatın.",
                  )}
                </p>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const records = await api.list();
                      if (records.staff.id !== staff.id) throw new Error("session");
                      const files = records.visits
                        .filter((r) => r.status === "accepted")
                        .flatMap((r) => r.body.files);
                      if (
                        files.length &&
                        confirm(
                          t(
                            "Clear accepted file copies from this device?",
                            "Onaylı dosya kopyaları cihazdan silinsin mi?",
                          ),
                        )
                      ) {
                        for (const f of files) await local.clearFile(staff.id, f.id);
                      }
                    })
                  }
                >
                  {t("Clear accepted files", "Onaylı dosyaları temizle")}
                </button>
              </details>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
