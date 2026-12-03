// Vercel Function: read the status of a Kipay Direct API transaction.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method tidak diizinkan." });
  const apiKey = process.env.KIPAY_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "KIPAY_API_KEY belum dipasang di Vercel Environment Variables." });
  const trx = req.query?.trx_id;
  if (!trx || !/^[A-Za-z0-9_-]{3,100}$/.test(String(trx))) return res.status(400).json({ error: "ID transaksi tidak valid." });
  try {
    const response = await fetch(`https://api.kipay.biz.id/api/pay/${encodeURIComponent(apiKey)}/transactions/${encodeURIComponent(trx)}`, { headers: { Accept: "application/json" } });
    const raw = await response.text();
    let data;
    try { data = raw ? JSON.parse(raw) : {}; }
    catch { return res.status(502).json({ error: `Respons Kipay bukan JSON (HTTP ${response.status}).` }); }
    if (!response.ok) return res.status(502).json({ error: data.message || data.error || `Kipay gagal membaca transaksi (HTTP ${response.status}).` });
    const rawStatus = String(data.status || "pending").toLowerCase();
    const status = ["paid", "success", "completed", "settlement"].includes(rawStatus) ? "paid" : ["expired", "expire"].includes(rawStatus) ? "expired" : ["failed", "cancelled", "canceled"].includes(rawStatus) ? "failed" : "pending";
    return res.status(200).json({ trx_id: data.trx_id || trx, status, amount: Number(data.amount || data.requested_amount || 0), expires_at: data.expires_at || null, provider_status: rawStatus });
  } catch (error) {
    console.error("payment-status:", error);
    return res.status(502).json({ error: "Tidak dapat terhubung ke Kipay. Coba lagi." });
  }
};
