// Vercel Function: create a Kipay QRIS Direct API transaction.
module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });
  try {
    const { amount, orderId } = req.body || {};
    if (!Number.isInteger(amount) || amount < 1 || typeof orderId !== "string" || !/^DVK[A-Za-z0-9_-]{4,40}$/.test(orderId)) {
      return res.status(400).json({ error: "Nominal atau orderId tidak valid." });
    }
    const apiKey = process.env.KIPAY_API_KEY;
    if (!apiKey) return res.status(500).json({ error: "KIPAY_API_KEY belum dipasang di Vercel Environment Variables." });

    const response = await fetch(`https://api.kipay.biz.id/api/pay/${encodeURIComponent(apiKey)}/transactions`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ amount, note: orderId })
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; }
    catch {
      console.error("Kipay returned non-JSON response", response.status, raw.slice(0, 500));
      return res.status(502).json({ error: "Respons Kipay bukan JSON.", providerStatus: response.status });
    }
    if (!response.ok) {
      console.error("Kipay create transaction error", response.status, data);
      return res.status(502).json({ error: data.message || data.error || "Kipay gagal membuat transaksi.", providerStatus: response.status });
    }
    if (!data.trx_id) {
      console.error("Kipay response missing trx_id", data);
      return res.status(502).json({ error: "Respons Kipay tidak memuat trx_id. Format API perlu dicocokkan dengan dokumentasi akun Kipay." });
    }
    return res.status(200).json({
      orderId, trx_id: data.trx_id, status: data.status,
      requested_amount: data.requested_amount, amount: data.amount,
      unique_code: data.unique_code, fee_amount: data.fee_amount,
      expires_at: data.expires_at, qr_url: data.qr_url, qr_payload: data.qr_payload
    });
  } catch (error) {
    console.error("create-payment:", error);
    return res.status(400).json({ error: "Request tidak valid." });
  }
};
