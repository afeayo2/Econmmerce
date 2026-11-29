// config/paystack.js
const axios = require('axios');

const paystack = axios.create({
  baseURL: 'https://api.paystack.co',
  timeout: 15000,
});

function authHeaders() {
  return { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` };
}

// amountKobo must be an integer number of kobo
exports.initializePayment = async ({ email, amountKobo, reference, callbackUrl, metadata }) => {
  const res = await paystack.post(
    '/transaction/initialize',
    { email, amount: amountKobo, reference, callback_url: callbackUrl, metadata },
    { headers: authHeaders() }
  );
  return res.data;
};

exports.verifyPayment = async (reference) => {
  const res = await paystack.get(
    `/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: authHeaders() }
  );
  return res.data;
};
