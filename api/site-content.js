export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const { locale } = req.query;
  if (!['en', 'es'].includes(locale) || process.env.VERCEL_ENV !== 'preview' || !process.env.COMMERCE_STUDIO_URL) {
    return res.status(404).json({ error: 'Preview content unavailable' });
  }
  try {
    const url = new URL(`/site-content/${locale}`, process.env.COMMERCE_STUDIO_URL);
    if (url.protocol !== 'https:') throw new Error('HTTPS required');
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) throw new Error('Studio unavailable');
    return res.status(200).json(await response.json());
  } catch {
    return res.status(503).json({ error: 'Preview content unavailable' });
  }
}
