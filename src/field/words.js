export const statuses = {
  draft: ["Draft", "Taslak"],
  submitted: ["Awaiting review", "İnceleme bekliyor"],
  returned: ["Returned", "İade edildi"],
  accepted: ["Accepted privately", "Özel olarak onaylandı"],
  save: ["Saved", "Kaydedildi"],
  submit: ["Submitted", "Gönderildi"],
  return: ["Returned", "İade edildi"],
  accept: ["Accepted", "Onaylandı"],
};
export const errors = {
  mismatch: ["The passwords don’t match. Enter them again.", "Parolalar eşleşmiyor. Tekrar girin."],
  password: ["Choose a different password and try again.", "Farklı bir parola seçip tekrar deneyin."],
  invite: [
    "This invitation has expired or was already used. Sign in or ask for a new invitation.",
    "Bu davetin süresi dolmuş veya davet zaten kullanılmış. Giriş yapın ya da yeni bir davet isteyin.",
  ],
  setup: [
    "Staging is not configured. Check the Worker bindings.",
    "Test ortamı hazır değil. Worker ayarlarını kontrol edin.",
  ],
  session: [
    "Sign in again to sync. Your saved drafts stay on this device.",
    "Eşitlemek için tekrar giriş yapın. Kayıtlı taslaklar cihazda kalır.",
  ],
  denied: ["This account has no access to this action.", "Bu hesabın bu işlem için yetkisi yok."],
  retry: ["Connection interrupted. Reconnect and retry.", "Bağlantı kesildi. Bağlanıp tekrar deneyin."],
  conflict: [
    "Someone else saved changes. Your local copy is separate. Compare it with the server before replacing it.",
    "Başka biri değişiklik kaydetti. Yerel kopyayı değiştirmeden önce sunucuyla karşılaştırın.",
  ],
  tag: [
    "This sample tag is already in use. Check the physical label.",
    "Bu numune etiketi kullanımda. Fiziksel etiketi kontrol edin.",
  ],
  invalid: [
    "Check required fields, dates, whole numbers and tag format.",
    "Zorunlu alanları, tarihleri, tam sayıları ve etiketleri kontrol edin.",
  ],
  reviewer: [
    "No independent reviewer is available. Your draft is editable. Use Sync draft.",
    "Bağımsız incelemeci yok. Taslağınızı düzenleyebilir ve eşitleyebilirsiniz.",
  ],
  identity: [
    "Supplier details need another check. Refresh the visit and check the registration document.",
    "Tedarikçi bilgilerini tekrar kontrol edin. Ziyareti yenileyip kayıt belgesini inceleyin.",
  ],
  partner: ["Enter another active operator’s code.", "Başka bir aktif görevlinin kodunu girin."],
  duplicate: ["This file is already attached.", "Dosya zaten eklendi."],
  storage: [
    "Local storage unavailable or full. Keep the originals and free up space.",
    "Depolama alanı yetersiz. Orijinalleri saklayın ve yer açın.",
  ],
  integrity: [
    "File verification failed. Keep the original and check the copy.",
    "Dosya doğrulanamadı. Orijinali saklayın ve kopyayı kontrol edin.",
  ],
  quota: [
    "The shared 64 MiB test limit is full. Keep originals. Your draft is still on this device.",
    "Ortak 64 MiB test sınırı doldu. Orijinalleri saklayın. Taslak cihazınızda.",
  ],
  unreadable: [
    "The device could not read this file. Keep the original, copy it to local storage and try again.",
    "Cihaz dosyayı okuyamadı. Orijinali saklayın, dosyayı cihaza kopyalayıp yeniden deneyin.",
  ],
  size: ["Choose a non-empty file up to 64 MiB.", "En fazla 64 MiB boyutunda, boş olmayan bir dosya seçin."],
  replace: ["Replace the rejected evidence before approval.", "Onaydan önce reddedilen dosyayı değiştirin."],
};
