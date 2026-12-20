export const PART = 4 * 1024 * 1024;
export const MAX_FILE = 64 * 1024 ** 2;
export const kinds = {
  registration: ["Registration", "Şirket kaydı"],
  certificate: ["Certificate", "Sertifika"],
  photo: ["Product photo", "Ürün fotoğrafı"],
  factory: ["Factory tour", "Fabrika turu"],
  showroom: ["Showroom", "Showroom"],
  demo: ["Product demo", "Ürün tanıtımı"],
  production: ["Production", "Üretim"],
  equipment: ["Equipment", "Ekipman"],
  packaging: ["Packaging", "Paketleme"],
  qc: ["Quality control", "Kalite kontrol"],
  warehouse: ["Warehouse", "Depo"],
  other: ["Other document", "Diğer belge"],
};

export const companyFields = {
  legal: ["Registered name", "Tescilli şirket adı"],
  trading: ["Trading name", "Ticari ad"],
  registration: ["Registration number", "Kayıt numarası"],
  founded: ["Founded", "Kuruluş tarihi"],
  site: ["Facility visited and address", "Ziyaret edilen tesis ve adres"],
  otherSites: ["Other factories and showrooms", "Diğer fabrikalar ve showroomlar"],
  contact: ["Contact and role", "Yetkili ve görevi"],
  categories: ["All categories, comma separated", "Tüm kategoriler, virgülle ayırın"],
  role: ["Manufacturer or wholesaler", "Üretici veya toptancı"],
  capacity: ["Capacity and product range", "Kapasite ve ürün çeşitliliği"],
  exports: ["Exports and Australian experience", "İhracat ve Avustralya deneyimi"],
  licences: ["Certificates and insurance", "Sertifika ve sigorta"],
  logistics: ["Logistics arrangements", "Lojistik anlaşmaları"],
  terms: ["Commercial terms and follow-up", "Ticari şartlar ve takip"],
  consent: ["Who consented, scope and restrictions", "İzin veren, kapsam ve kısıtlamalar"],
};
export const productFields = {
  name: ["Product name", "Ürün adı"],
  model: ["Supplier model code (SKU)", "Tedarikçi model kodu (SKU)"],
  category: ["Category", "Kategori"],
  tag: ["Physical sample tag", "Fiziksel numune etiketi"],
  variant: ["Variant and revision", "Varyant ve sürüm"],
  material: ["Materials and finish", "Malzeme ve yüzey"],
  dimensions: ["Dimensions (mm)", "Ölçüler (mm)"],
  weight: ["Weight (g)", "Ağırlık (g)"],
  carton: ["Carton dimensions (mm)", "Koli ölçüleri (mm)"],
  pack: ["Units per carton", "Koli içi adet"],
  moq: ["Minimum order", "Minimum sipariş"],
  increment: ["Order increment", "Sipariş artışı"],
  price: ["Wholesale tiers and currency", "Toptan fiyatlar ve para birimi"],
  port: ["Trade term and port", "Teslim şekli ve liman"],
  lead: ["Lead time (days)", "Üretim süresi (gün)"],
  label: ["Private label options", "Özel marka seçenekleri"],
  notes: ["Certificates and sample notes", "Sertifika ve numune notları"],
};
export const newProduct = () => {
  const id = crypto.randomUUID();
  return { id, unitId: crypto.randomUUID(), tag: "LW-" + id.slice(0, 8).toUpperCase() };
};
export function newVisit() {
  const date = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  return {
    id: crypto.randomUUID(),
    version: 0,
    status: "draft",
    history: [],
    body: {
      date,
      supplierId: crypto.randomUUID(),
      facilityId: crypto.randomUUID(),
      type: "factory",
      partner: "",
      company: {},
      products: [newProduct()],
      files: [],
      missing: "",
    },
  };
}
export function complete(body) {
  const has = (s) => Boolean(s?.trim());
  return (
    [body.company.legal, body.company.site, body.company.categories, body.company.consent, body.date].every(
      has,
    ) &&
    body.products.length > 0 &&
    body.products.every(
      (p) => [p.name, p.category, p.tag, p.price].every(has) && /^[1-9][0-9]*$/.test(p.moq),
    ) &&
    (body.files.length > 0 || has(body.missing))
  );
}
