import React, { useState, useEffect, useRef } from "react";
import { Camera, Printer, ScanBarcode } from "lucide-react";
import { normaliseBarcode, spacedBarcode } from "../../warehouse/barcodes.js";
import { stockLabels } from "../services/field/api.js";

const states = {
  sealed: ["Sealed master · Never dispatch", "Mühürlü referans · Gönderilemez"],
  free: ["Free sample · Unclaimed", "Ücretsiz numune · Ayrılmadı"],
  claimed: ["Free sample · Claimed", "Ücretsiz numune · Ayrıldı"],
  sent: ["Free sample · Dispatched", "Ücretsiz numune · Gönderildi"],
  transit: ["Batch in transit", "Parti yolda"],
  qc: ["Batch under inspection", "Parti kontrolde"],
  blocked: ["Batch blocked", "Parti bloke"],
  passed: ["Batch passed QC", "Parti kontrolden geçti"],
};
function CameraReader({ t, finish, stop }) {
  const video = useRef(null);
  useEffect(() => {
    let ended = false,
      stream,
      timer,
      deadline;
    const element = video.current;
    function release() {
      ended = true;
      clearTimeout(timer);
      clearTimeout(deadline);
      stream?.getTracks().forEach((track) => track.stop());
      element.srcObject = null;
    }
    function close(reason) {
      if (ended) return;
      release();
      stop(reason);
    }
    const onHide = () => {
      if (document.hidden) close("");
    };
    const leave = () => close("");
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", leave);
    deadline = setTimeout(() => close("timeout"), 45000);
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (ended) return release();
        stream.getVideoTracks()[0]?.addEventListener("ended", () => close("camera"));
        element.srcObject = stream;
        await element.play();
        const { decode } = await import("./readBarcode.js");
        const read = () => {
          if (ended) return;
          try {
            const value = element.readyState >= 2 && decode(element, true);
            if (value) {
              release();
              finish(value);
              return;
            }
            timer = setTimeout(read, 220);
          } catch {
            close("camera");
          }
        };
        read();
      } catch {
        close("camera");
      }
    })();
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", leave);
      release();
    };
  }, []);
  return (
    <>
      <div className="stock-camera">
        <video ref={video} muted playsInline autoPlay aria-label={t("Barcode camera", "Barkod kamerası")} />
      </div>
      <p>
        {t(
          "Centre one horizontal barcode. Keep both white edges in view.",
          "Tek bir yatay barkodu ortalayın. İki beyaz kenar da görünsün.",
        )}
      </p>
      <button onClick={() => stop("")}>{t("Stop camera", "Kamerayı kapat")}</button>
    </>
  );
}

const messages = {
  camera: [
    "Camera unavailable. Allow camera access or use a photo or the number below.",
    "Kamera açılamadı. Kamera izni verin, fotoğraf seçin veya numarayı girin.",
  ],
  timeout: [
    "Camera stopped. Try again with the label in focus.",
    "Kamera durdu. Etiketi odaklayıp tekrar deneyin.",
  ],
  unreadable: [
    "No barcode found. Try a clear photo of one label or enter the number.",
    "Barkod bulunamadı. Tek bir etiketin net fotoğrafını seçin veya numarayı girin.",
  ],
  invalid: ["Check the 16 digits printed below the barcode.", "Barkodun altındaki 16 haneyi kontrol edin."],
};
export default function Scan({ t, execute, busy, open, print, clear }) {
  const [live, camera] = useState(false);
  const [matched, result] = useState(null);
  const [error, fail] = useState("");
  const [value, type] = useState("");
  const [loading, decoding] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const reset = () => {
    clear();
    result(null);
    fail("");
  };
  function search(raw) {
    reset();
    camera(false);
    const barcode = normaliseBarcode(raw);
    if (!barcode) {
      fail("invalid");
      return;
    }
    type("");
    return execute(async () => {
      const { labels } = await stockLabels({ barcode });
      result(labels[0]);
    });
  }
  async function photo(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    reset();
    type("");
    decoding(true);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      const { decode } = await import("./readBarcode.js");
      await image.decode();
      const scanned = decode(image);
      if (active.current) {
        if (scanned) await search(scanned);
        else fail("unreadable");
      }
    } catch {
      if (active.current) fail("unreadable");
    } finally {
      URL.revokeObjectURL(url);
      if (active.current) decoding(false);
    }
  }
  return (
    <div>
      <p>
        {t(
          "Look up a batch, master or free sample. Scanning leaves stock unchanged.",
          "Bir parti, referans veya ücretsiz numuneyi bulun. Tarama stoğu değiştirmez.",
        )}
      </p>
      {matched && (
        <section className="scan-result" aria-live="polite">
          <strong>
            {matched.hub} · {t(...states[matched.state])}
          </strong>
          <h2>{matched.tag || matched.batch}</h2>
          <p>
            {matched.product_code} · {matched.name} · {matched.variant} · {matched.revision}
            <br />
            {matched.spec} · {spacedBarcode(matched.barcode)}
          </p>
          {!matched.eligible && (
            <p className="warning">
              {t("Inactive specification. Do not dispatch.", "Şartname etkin değil. Göndermeyin.")}
            </p>
          )}
          {matched.kind === "batch" && (
            <p>
              {t("Ready to sell", "Satışa hazır")} · {matched.available}
            </p>
          )}
          <div className="row">
            <button disabled={busy} className="primary" onClick={() => open(matched.batch)}>
              {t("Open batch", "Partiyi aç")}
            </button>
            {matched.state !== "sent" && (
              <button disabled={busy} onClick={() => print(matched.batch, matched.barcode)}>
                <Printer />
                {t("View label", "Etiketi gör")}
              </button>
            )}
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="warning">
          {t(...messages[error])}
        </p>
      )}
      {live ? (
        <CameraReader
          t={t}
          finish={search}
          stop={(reason) => {
            camera(false);
            fail(reason);
          }}
        />
      ) : (
        <fieldset disabled={busy || loading}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              search(value);
            }}
          >
            <label>
              {t("Scanner or label number", "Okuyucu veya etiket numarası")}
              <input
                name="barcode"
                value={value}
                inputMode="numeric"
                maxLength={24}
                autoComplete="off"
                placeholder="0000 0000 0000 0000"
                required
                onChange={(e) => {
                  reset();
                  type(e.target.value);
                }}
              />
            </label>
            <div className="row">
              <button className="primary">
                <ScanBarcode />
                {t("Look up", "Ara")}
              </button>
              <button
                type="button"
                onClick={() => {
                  reset();
                  type("");
                  camera(true);
                }}
              >
                <Camera />
                {t("Start camera", "Kamerayı aç")}
              </button>
            </div>
          </form>
          <label>
            {t("Read a photo of one label", "Tek etiket fotoğrafını oku")}
            <input
              type="file"
              name="barcode-photo"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              onChange={photo}
            />
          </label>
        </fieldset>
      )}
      <small>
        {t(
          "Photos and camera frames stay on this device. Only the barcode number is sent for lookup.",
          "Fotoğraf ve kamera görüntüleri bu cihazda kalır. Sorgu için yalnızca barkod numarası gönderilir.",
        )}
      </small>
    </div>
  );
}
