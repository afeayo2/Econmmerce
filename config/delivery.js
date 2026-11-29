// config/delivery.js
// Single source of truth for delivery prices and the Paystack fee.
// The storefront reads the zones from GET /coustomer/delivery-zones, and
// checkout ALWAYS recalculates the price here, so a customer can't change it.

// fee: price in Naira. fee: null => "our delivery team will contact you".
const DELIVERY_ZONES = [
  { id: "festac", label: "Amuwo Odofin / Festac / Ago / Okota / Mile 2", fee: 7000 },
  { id: "gbagada", label: "Bariga / Gbagada", fee: 2000 },
  { id: "satellite", label: "Satellite Town / Suru-Alaba / Mazamaza", fee: 7000 },
  { id: "surulere", label: "Ajao / Oshodi / Surulere / Lawanson / Orile / Itire / Apapa", fee: 5000 },
  { id: "ikotun", label: "Ikotun / Ejigbo / Egbeda / Ipaja", fee: 5000 },
  { id: "lasu", label: "LASU / Iba / Igando", fee: 7000 },
  { id: "mushin", label: "Ojuelegba / Ladipo / Ebute Metta / Mushin", fee: 4000 },
  { id: "ilupeju", label: "Onipanu / Alagomeji / Fadeyi / Palmgrove / Ilupeju", fee: 3500 },
  { id: "yaba", label: "Oyingbo / Costain / Yaba", fee: 4500 },
  { id: "maryland", label: "Alapere / Maryland / Ketu / Magodo / Ojota / Ogudu", fee: 4500 },
  { id: "ikeja", label: "Ogba / Ikeja / Agege", fee: 5000 },
  { id: "abule-egba", label: "Abule Egba / Iyana Ipaja / Ayobo", fee: 6000 },
  { id: "alagbado", label: "Alagbado / Alakuko / Iju Ishaga", fee: 7000 },
  { id: "lekki", label: "Ikoyi / Lekki / Victoria Island", fee: 5500 },
  { id: "berger", label: "Ojodu Berger", fee: 5500 },
  { id: "ajah", label: "Ajah / Chevron / Osapa", fee: 7000 },
  { id: "ikorodu", label: "Ikorodu Garage", fee: 7000 },
  { id: "sango", label: "Sango Garage", fee: 7000 },
  // Delivery team quotes these after the order
  { id: "outskirts", label: "Sangotedo / Ibeju-Lekki / Ikate / Akute / Epe / Lakowe / Mowe / Ibafo", fee: null },
  { id: "lagos-other", label: "Another area in Lagos (not listed)", fee: null },
  { id: "interstate", label: "Outside Lagos (interstate)", fee: null },
];

const PICKUP_LABEL = "Pickup — Gbagada, Lagos";

function findZone(id) {
  return DELIVERY_ZONES.find((z) => z.id === id) || null;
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

module.exports = { DELIVERY_ZONES, PICKUP_LABEL, findZone, paystackFeeFor };
