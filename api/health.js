// Vercel function: GET /api/health -> {"ok": true}. Proves the functions setup works.
export default async function handler(req, res) {
  res.status(200).json({ ok: true });
}
