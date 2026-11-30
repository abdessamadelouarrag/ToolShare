export function cors(req, res, next) {
  const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:3001')
    .split(',').map(value => value.trim()).filter(Boolean);
  const origin = req.get('origin');
  res.vary('Origin');
  if (origin && origins.includes(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(origin && !origins.includes(origin) ? 403 : 204);
  next();
}
