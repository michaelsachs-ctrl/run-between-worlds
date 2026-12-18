// Global leaderboard for "לרוץ בין עולמות".
// Uses the Redis database connected in Vercel (Storage > Upstash Redis),
// which adds KV_REST_API_URL and KV_REST_API_TOKEN to the project.
const WORLDS = ['city', 'desert', 'sea', 'snow'];
const TOP = 20;

async function redis(cmds) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('nodb');
  const r = await fetch(url + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('db ' + r.status);
  return (await r.json()).map((x) => x.result);
}

const AVATAR = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const w = String((req.query && req.query.w) || '');
      if (!WORLDS.includes(w)) return res.status(400).json({ error: 'world' });
      const [z] = await redis([['ZRANGE', 'lb:' + w, '0', String(TOP - 1), 'REV', 'WITHSCORES']]);
      const ids = [], scores = [];
      for (let i = 0; i < (z || []).length; i += 2) { ids.push(z[i]); scores.push(Number(z[i + 1])); }
      let info = [];
      if (ids.length) [info] = await redis([['HMGET', 'lbi:' + w, ...ids]]);
      return res.status(200).json(ids.map((id, i) => {
        let o = {};
        try { o = JSON.parse(info[i] || '{}'); } catch (e) {}
        return { id, m: scores[i], n: o.n || '?', c: o.c || 0, a: o.a || '' };
      }));
    }
    if (req.method === 'POST') {
      let b = req.body;
      if (typeof b === 'string') b = JSON.parse(b || '{}');
      b = b || {};
      const w = String(b.w || '');
      const id = String(b.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 24);
      const n = String(b.n || '').replace(/[<>&"'`]/g, '').trim().slice(0, 14);
      const m = Math.floor(Number(b.m));
      const c = Math.floor(Number(b.c));
      const a = String(b.a || '');
      if (!WORLDS.includes(w) || id.length < 8 || !n || !(m >= 0 && m < 300000) || !(c >= 0 && c < 200000)) {
        return res.status(400).json({ error: 'bad' });
      }
      const av = AVATAR.test(a) && a.length < 16000 ? a : '';
      const [changed, cur] = await redis([
        ['ZADD', 'lb:' + w, 'GT', 'CH', String(m), id],
        ['HGET', 'lbi:' + w, id],
      ]);
      let o = {};
      try { o = JSON.parse(cur || '{}'); } catch (e) {}
      if (changed || !cur) o.c = c;
      o.n = n;
      if (av) o.a = av;
      const [, rank] = await redis([
        ['HSET', 'lbi:' + w, id, JSON.stringify(o)],
        ['ZREVRANK', 'lb:' + w, id],
      ]);
      return res.status(200).json({ ok: true, rank });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method' });
  } catch (e) {
    return res.status(e.message === 'nodb' ? 503 : 500).json({ error: e.message });
  }
};
