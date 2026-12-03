// Kipay webhook -> verify transaction -> update matching Firestore order.
// Vercel environment variables: KIPAY_API_KEY, KIPAY_WEBHOOK_SECRET,
// FIREBASE_SERVICE_ACCOUNT_JSON (complete service-account JSON string).
const crypto = require("crypto");



function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

async function firestoreAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: serviceAccount.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(serviceAccount.private_key, "base64url")}`;
  const response = await fetch(serviceAccount.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("Gagal memperoleh token Firebase Admin.");
  return data.access_token;
}

async function updateFirestoreOrder(trxId, status, amount, serviceAccount) {
  const token = await firestoreAccessToken(serviceAccount);
  const projectId = serviceAccount.project_id;
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
  const queryResponse = await fetch(`${base}:runQuery`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: "orders" }],
      where: { fieldFilter: { field: { fieldPath: "trx_id" }, op: "EQUAL", value: { stringValue: trxId } } },
      limit: 2
    } })
  });
  const rows = await queryResponse.json();
  if (!queryResponse.ok) throw new Error("Gagal mencari pesanan di Firestore.");
  const found = (Array.isArray(rows) ? rows : []).find(row => row.document?.name);
  if (!found) throw new Error(`Pesanan dengan trx_id ${trxId} tidak ditemukan di Firestore.`);
  const docName = found.document.name;
  const params = new URLSearchParams();
  ["status", "paymentStatus", "paidAt", "updatedAt", "paymentAmount"].forEach(k => params.append("updateMask.fieldPaths", k));
  const patch = await fetch(`https://firestore.googleapis.com/v1/${docName}?${params.toString()}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: {
      status: { stringValue: status },
      paymentStatus: { stringValue: status },
      paidAt: status === "paid" ? { timestampValue: new Date().toISOString() } : { nullValue: null },
      updatedAt: { timestampValue: new Date().toISOString() },
      paymentAmount: { integerValue: String(Math.round(Number(amount || 0))) }
    } })
  });
  if (!patch.ok) throw new Error("Firestore menolak pembaruan status pesanan.");
}

// Vercel disables body parsing so the exact request bytes can be checked against the HMAC.
async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const send = (status, body) => res.status(status).send(typeof body === "string" ? body : JSON.stringify(body));
  if (req.method !== "POST") return send(405, "Method Not Allowed");
  const secret = process.env.KIPAY_WEBHOOK_SECRET;
  const apiKey = process.env.KIPAY_API_KEY;
  if (!secret || !apiKey) return send(500, { error: "KIPAY_API_KEY atau KIPAY_WEBHOOK_SECRET belum dipasang." });

  let rawBody;
  try { rawBody = await readRawBody(req); }
  catch (error) { console.error("Webhook body read error:", error); return send(400, "Cannot read webhook body"); }
  const timestamp = req.headers["x-webhook-timestamp"] || "";
  const deliveryId = req.headers["x-webhook-delivery"] || "";
  const signature = req.headers["x-webhook-signature"] || "";
  const sentAt = Date.parse(timestamp);
  if (!timestamp || !deliveryId || !signature || !Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > 5 * 60 * 1000) return send(401, "Invalid webhook headers or stale timestamp");

  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(`${timestamp}.${deliveryId}.${rawBody}`).digest("hex");
  const a = Buffer.from(signature), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(401, "Invalid signature");

  let payload;
  try { payload = JSON.parse(rawBody); } catch { return send(400, "Invalid JSON"); }
  if (payload.event === "webhook.test") return send(200, "Webhook test received");
  if (!["transaction.paid", "transaction.expired"].includes(payload.event)) return send(200, "Ignored event");
  const trxId = payload.transaction?.trx_id;
  if (!trxId) return send(400, "Missing trx_id");

  try {
    const verify = await fetch(`https://api.kipay.biz.id/api/pay/${encodeURIComponent(apiKey)}/transactions/${encodeURIComponent(trxId)}`, { headers: { Accept: "application/json" } });
    const raw = await verify.text();
    let tx;
    try { tx = raw ? JSON.parse(raw) : {}; } catch { return send(502, "Kipay verification returned non-JSON"); }
    if (!verify.ok) return send(502, "Could not verify transaction with Kipay");
    const providerStatus = String(tx.status || "").toLowerCase();
    const expectedStatus = payload.event === "transaction.paid" ? "paid" : "expired";
    if (expectedStatus === "paid" && !["paid", "success", "completed", "settlement"].includes(providerStatus)) return send(409, "Transaction is not paid according to Kipay");
    if (expectedStatus === "expired" && !["expired", "expire"].includes(providerStatus)) return send(409, "Transaction is not expired according to Kipay");

    let serviceAccount;
    try { serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || ""); } catch { return send(500, { error: "FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON yang valid." }); }
    if (!serviceAccount?.project_id || !serviceAccount?.client_email || !serviceAccount?.private_key) return send(500, { error: "FIREBASE_SERVICE_ACCOUNT_JSON belum lengkap." });
    await updateFirestoreOrder(trxId, expectedStatus, tx.amount || tx.requested_amount, serviceAccount);
    console.log("Kipay webhook processed", payload.event, trxId, deliveryId);
    return send(200, { ok: true, status: expectedStatus });
  } catch (error) {
    console.error("Kipay webhook error:", error);
    return send(502, { error: error.message || "Webhook processing failed." });
  }
};

// Required for validating the provider HMAC against the untouched request body.
module.exports.config = { api: { bodyParser: false } };
