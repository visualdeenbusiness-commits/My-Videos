// Buttons in the app send signed messages here. Only phones the bot already trusts can change anything.
// The very first phone to press a button becomes trusted; later ones are added through the owner's GitHub.
const TOPIC = 'tradelab-fdefc46679d44e95', AGE = 12 * 36e5;
export const URL_ = `https://ntfy.sh/${TOPIC}`;
const b64 = s => Uint8Array.from(Buffer.from(s, 'base64'));
export const keyId = k => `${k.x}.${k.y}`;
export const goodKey = k => k && [k.x, k.y].every(v => typeof v === 'string' && /^[\w-]{43}$/.test(v));
// Returns { at, settings, id } when the message is real, otherwise null.
export async function open(text, keys, since, now = Date.now()) {
  try {
    const { k, m, s } = JSON.parse(text); if (!goodKey(k) || (keys.length && !keys.includes(keyId(k)))) return null;
    const pub = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: k.x, y: k.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64(s), new TextEncoder().encode(m))) return null;
    const { at, settings } = JSON.parse(m); if (!(at > since) || at > now + 3e5 || at < now - AGE || typeof settings !== 'object') return null; return { at, settings, id: keyId(k) };
  } catch { return null; }
}
export async function waiting() { const r = await fetch(`${URL_}/json?poll=1&since=12h`, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('inbox ' + r.status); return (await r.text()).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(e => e.event === 'message').map(e => e.message); }
