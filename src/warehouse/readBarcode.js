import Code128Reader from "@zxing/library/esm/core/oned/Code128Reader";
import RGBLuminanceSource from "@zxing/library/esm/core/RGBLuminanceSource";
import GlobalHistogramBinarizer from "@zxing/library/esm/core/common/GlobalHistogramBinarizer";
import BinaryBitmap from "@zxing/library/esm/core/BinaryBitmap";

const reader = new Code128Reader();

// Read only the centre band of the camera preview. A still photo can also
// be sideways. Raw pixels never need to leave this browser.
export function decode(source, live = false) {
  const w = source.videoWidth || source.naturalWidth;
  const h = source.videoHeight || source.naturalHeight;
  if (!w || !h) return null;
  const height = live ? Math.min(h, Math.round(w / 3)) : h;
  const scale = Math.min(1, (live ? 1280 : 2000) / Math.max(w, height));
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  for (const rotated of live ? [false] : [false, true]) {
    canvas.width = Math.max(1, Math.round((rotated ? height : w) * scale));
    canvas.height = Math.max(1, Math.round((rotated ? w : height) * scale));
    if (rotated) {
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(source, 0, (h - height) / 2, w, height, 0, 0, w * scale, height * scale);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const image = new RGBLuminanceSource(new Int32Array(pixels.data.buffer), canvas.width, canvas.height);
    try {
      return reader.decode(new BinaryBitmap(new GlobalHistogramBinarizer(image))).getText();
    } catch {
      // A frame with no complete barcode is normal while focusing.
    }
  }
  return null;
}
