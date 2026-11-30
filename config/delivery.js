// config/delivery.js
// Single source of truth for delivery prices, area detection and the Paystack fee.
// The storefront reads this list from GET /coustomer/delivery-zones, and checkout
// ALWAYS re-detects the area and recalculates prices here, so they can't be changed
// by the customer.

// Zones are checked IN THIS ORDER — more specific areas first
// (e.g. "Ibeju-Lekki" before "Lekki", "Iyana Ipaja" before "Ipaja", "Sangotedo" before "Sango").
// fee: price in Naira. fee: null => "our delivery team will contact you".
// states: which states the area belongs to (default: Lagos only). Border areas like
// Sango, Mowe, Ibafo and Akute are in Ogun State but still on our Lagos price list.
const DELIVERY_ZONES = [
  { id: "outskirts", label: "Sangotedo / Ibeju-Lekki / Ikate / Akute / Epe / Lakowe / Mowe / Ibafo", fee: null, states: ["lagos", "ogun"],
    keywords: ["sangotedo", "ibeju lekki", "ibeju", "ikate", "akute", "epe", "lakowe", "mowe", "ibafo", "awoyaya", "abijo"] },
  { id: "abule-egba", label: "Abule Egba / Iyana Ipaja / Ayobo", fee: 6000,
    keywords: ["abule egba", "iyana ipaja", "ayobo"] },
  { id: "alagbado", label: "Alagbado / Alakuko / Iju Ishaga", fee: 7000,
    keywords: ["alagbado", "alakuko", "iju ishaga", "iju"] },
  { id: "ajah", label: "Ajah / Chevron / Osapa", fee: 7000,
    keywords: ["ajah", "chevron", "osapa"] },
  { id: "berger", label: "Ojodu Berger", fee: 5500,
    keywords: ["ojodu berger", "ojodu", "berger"] },
  { id: "festac", label: "Amuwo Odofin / Festac / Ago / Okota / Mile 2", fee: 7000,
    keywords: ["amuwo odofin", "amuwo", "festac", "ago palace", "ago", "okota", "mile 2"] },
  { id: "gbagada", label: "Bariga / Gbagada", fee: 2000,
    keywords: ["bariga", "gbagada"] },
  { id: "satellite", label: "Satellite Town / Suru-Alaba / Mazamaza", fee: 7000,
    keywords: ["satellite town", "satellite", "satelite", "suru alaba", "mazamaza"] },
  { id: "surulere", label: "Ajao / Oshodi / Surulere / Lawanson / Orile / Itire / Apapa", fee: 5000,
    keywords: ["ajao estate", "ajao", "oshodi", "surulere", "lawanson", "orile", "itire", "apapa"] },
  { id: "ikotun", label: "Ikotun / Ejigbo / Egbeda / Ipaja", fee: 5000,
    keywords: ["ikotun", "ejigbo", "egbeda", "ipaja"] },
  { id: "lasu", label: "LASU / Iba / Igando", fee: 7000,
    keywords: ["lasu", "iba", "igando"] },
  { id: "mushin", label: "Ojuelegba / Ladipo / Ebute Metta / Mushin", fee: 4000,
    keywords: ["ojuelegba", "ladipo", "ebute metta", "ebute meta", "ebutte metta", "ebutte", "mushin"] },
  { id: "ilupeju", label: "Onipanu / Alagomeji / Fadeyi / Palmgrove / Ilupeju", fee: 3500,
    keywords: ["onipanu", "alagomeji", "fadeyi", "palmgrove", "palmgroove", "palm grove", "ilupeju"] },
  { id: "yaba", label: "Oyingbo / Costain / Yaba", fee: 4500,
    keywords: ["oyingbo", "costain", "yaba"] },
  { id: "maryland", label: "Alapere / Maryland / Ketu / Magodo / Ojota / Ogudu", fee: 4500,
    keywords: ["alapere", "maryland", "ketu", "magodo", "ojota", "ogudu"] },
  { id: "ikeja", label: "Ogba / Ikeja / Agege", fee: 5000,
    keywords: ["ogba", "ikeja", "agege", "alausa", "opebi", "allen avenue", "oregun"] },
  { id: "lekki", label: "Ikoyi / Lekki / Victoria Island", fee: 5500,
    keywords: ["ikoyi", "lekki", "victoria island", "oniru", "banana island"] },
  { id: "ikorodu", label: "Ikorodu Garage", fee: 7000,
    keywords: ["ikorodu"] },
  { id: "sango", label: "Sango Garage", fee: 7000, states: ["lagos", "ogun"],
    keywords: ["sango"] },
  // Fallbacks (no keywords): chosen automatically when nothing above matches
  { id: "lagos-other", label: "Another area in Lagos", fee: null, keywords: [] },
  { id: "interstate", label: "Outside Lagos (interstate)", fee: null, keywords: [] },
];

const PICKUP_LABEL = "Pickup — Gbagada, Lagos";

function findZone(id) {
  return DELIVERY_ZONES.find((z) => z.id === id) || null;
}

// Roads named after OTHER places ("Lekki-Epe Expressway" runs through Lekki/Ajah, not Epe;
// "Ikorodu Road" runs through Fadeyi/Maryland/Ojota). They're removed before matching
// so the real area in the address decides the price.
const ROAD_NAMES = [
  "lekki epe expressway", "lekki epe express way", "lekki epe road",
  "ikorodu road", "ikorodu rd", "agege motor road", "agege motor rd", "apapa road", "apapa rd",
  "oshodi apapa expressway", "apapa oshodi expressway", "badagry expressway",
  "ikotun egbeda road", "lagos ibadan expressway", "lagos abeokuta expressway", "abeokuta expressway",
  "ikorodu ikeja road", "ikeja road", "ogudu road", "yaba road",
];

function normalize(text) {
  let t = " " + String(text || "")
    .toLowerCase()
    .replace(/mile2\b/g, "mile 2")
    .replace(/\bv\.\s?i\b\.?/g, " victoria island ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim() + " ";
  for (const road of ROAD_NAMES) t = t.split(" " + road + " ").join(" ");
  return t;
}

/*
 * Works out the delivery zone from the address the customer typed.
 *   1. a known Lagos area (or a border area like Sango/Mowe) anywhere in the address -> that zone
 *   2. otherwise, state is not Lagos (or another state/city is named)              -> interstate
 *   3. otherwise                                                                     -> lagos-other
 * Zones 1-with-fee:null, lagos-other and interstate are "team will contact you".
 */
// "Lagos State", "lagos", "" -> "lagos"; "FCT Abuja" -> "fct abuja"; "Ogun State" -> "ogun"
function normalizeState(state) {
  const s = normalize(state).trim().replace(/ state$/, "");
  return s || "lagos"; // no state given: assume Lagos
}

function detectZone({ street = "", street2 = "", city = "", state = "" } = {}) {
  // The state comes FIRST: "Ikeja, Ekiti State" is interstate, not Ikeja.
  const st = normalizeState(state);
  const text = normalize([street, street2, city].join(" "));
  for (const zone of DELIVERY_ZONES) {
    const zoneStates = zone.states || ["lagos"];
    if (!zoneStates.includes(st)) continue;
    for (const kw of zone.keywords) {
      if (text.includes(" " + kw + " ")) return zone;
    }
  }
  return findZone(st === "lagos" ? "lagos-other" : "interstate");
}

/*
 * Paystack (Nigeria, local cards/transfers/USSD): 1.5% + ₦100,
 * the ₦100 is waived for transactions under ₦2,500, and the fee is capped at ₦2,000.
 * We "gross up" so that after Paystack takes its fee the store receives the full
 * principal (items + delivery). Rounded UP to the next whole Naira.
 */
function paystackFeeFor(principal) {
  principal = Number(principal) || 0;
  if (principal <= 0) return 0;
  let gross = principal / 0.985;
  if (gross >= 2500) gross = (principal + 100) / 0.985;
  let fee = gross - principal;
  if (fee > 2000) fee = 2000;
  return Math.ceil(fee);
}

module.exports = { DELIVERY_ZONES, ROAD_NAMES, PICKUP_LABEL, findZone, detectZone, paystackFeeFor };
