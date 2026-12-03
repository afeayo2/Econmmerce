// config/bank.js
// Bank account customers pay into when they choose "Bank transfer" at checkout.
// Can be changed without code by setting BANK_NAME / BANK_ACCOUNT_NUMBER /
// BANK_ACCOUNT_NAME in the server's environment variables.
const BANK_DETAILS = Object.freeze({
  bankName: process.env.BANK_NAME || "OPay",
  accountNumber: process.env.BANK_ACCOUNT_NUMBER || "6104896244",
  accountName: process.env.BANK_ACCOUNT_NAME || "TWINKLE WEET PHYN",
});

module.exports = { BANK_DETAILS };
