const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

function b64UrlEncode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlDecode(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(saltHex), iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function signUserToken(userId, email, env) {
  const secret = (env.AUTH_SECRET || env.SYNC_TOKEN || 'mradar-auth-secret').trim();
  const payload = { uid: userId, email, exp: Date.now() + 90 * 24 * 60 * 60 * 1000 };
  const payloadB64 = b64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `u.${payloadB64}.${b64UrlEncode(new Uint8Array(sig))}`;
}

async function verifyUserToken(token, env) {
  if (!token || !token.startsWith('u.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const secret = (env.AUTH_SECRET || env.SYNC_TOKEN || 'mradar-auth-secret').trim();
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      b64UrlDecode(parts[2]),
      new TextEncoder().encode(parts[1])
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64UrlDecode(parts[1])));
    if (!payload || !payload.uid || (payload.exp && Date.now() > payload.exp)) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

async function resolveAuth(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (token && token.startsWith('u.')) {
    const payload = await verifyUserToken(token, env);
    if (payload) return { ok: true, userId: payload.uid, email: payload.email || null };
    return { ok: false };
  }
  const expected = (env.SYNC_TOKEN || '').trim();
  if (!expected) return { ok: true, userId: 'default', email: null };
  if (token === expected) return { ok: true, userId: 'default', email: null };
  return { ok: false };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, backend: 'cloudflare-d1' });
    }

    if (path === '/api/public/config' && request.method === 'GET') {
      try {
        const rows = await env.DB.prepare('SELECT key, value FROM app_settings').all();
        const map = {};
        for (const r of rows.results || []) map[r.key] = r.value;
        return jsonResponse({
          ok: true,
          inviteOnly: map.invite_only === 'true',
          googleClientId: map.google_client_id || '',
        });
      } catch (e) {
        return jsonResponse({ ok: true, inviteOnly: false, googleClientId: '' });
      }
    }

    if (path === '/api/public/market-status' && request.method === 'GET') {
      try {
        const rows = await env.DB.prepare(
          "SELECT section, data_json FROM sync_sections WHERE user_id = 'default' AND section IN ('records', 'mpm', 'ftd')"
        ).all();
        let records = [], mpm = [], ftd = [];
        for (const r of rows.results || []) {
          const parsed = JSON.parse(r.data_json || '[]');
          if (r.section === 'records') records = Array.isArray(parsed) ? parsed : [];
          else if (r.section === 'mpm') mpm = Array.isArray(parsed) ? parsed : [];
          else if (r.section === 'ftd') ftd = Array.isArray(parsed) ? parsed : [];
        }
        records.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        const latest = records[0] || null;
        const score = latest && latest.score != null ? Number(latest.score) : null;

        let marketCondition = null;
        if (ftd.length) {
          const voidIdx = ftd.findIndex((d) => d.type === 'void');
          const activeDays = voidIdx >= 0 ? ftd.slice(0, voidIdx) : ftd;
          const attempts = activeDays.filter((d) => d.type === 'attempt');
          const ftds = activeDays.filter((d) => d.type === 'followthrough');
          const attemptDate = attempts.length ? attempts[0].date : (ftds.length ? ftds[0].date : null);
          const last25 = mpm.slice(0, 25);
          const distCount = last25.filter((d) => {
            if (d.dtype !== 'dist') return false;
            const movePct = d.pclose ? ((d.close - d.pclose) / d.pclose) * 100 : 0;
            if (movePct > -0.2) return false;
            if (attemptDate && d.date < attemptDate) return false;
            const cancelled = mpm.some((x) => x.date > d.date && x.close > 0 && x.close >= d.close * 1.05);
            return !cancelled;
          }).length;
          if (ftds.length) {
            marketCondition = distCount >= 5 ? 'Market in Correction' : (distCount >= 3 ? 'Uptrend Under Pressure' : 'Confirmed Uptrend');
          } else if (attempts.length) {
            marketCondition = 'Rally Attempt';
          } else {
            marketCondition = 'Market in Correction';
          }
        }
        return jsonResponse({ ok: true, score, date: latest ? latest.date : null, marketCondition });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 500);
      }
    }

    if (path === '/api/live-prices' && request.method === 'GET') {
      const raw = (url.searchParams.get('symbols') || '').trim();
      if (!raw) return jsonResponse({ ok: false, error: 'Missing symbols' }, 400);
      const syms = Array.from(new Set(
        raw.split(',').map((s) => s.trim().toUpperCase().replace(/^(NSE|BSE):/i, '').replace(/\.(NS|BO)$/i, '').replace(/_/g, '-')).filter(Boolean)
      )).slice(0, 50);
      const prices = {};
      await Promise.all(syms.map(async (sym) => {
        for (const sfx of ['.NS', '.BO']) {
          try {
            const yfRes = await fetch(
              `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym + sfx)}?range=5d&interval=1d`,
              { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } }
            );
            if (!yfRes.ok) continue;
            const yfJson = await yfRes.json();
            const result = yfJson && yfJson.chart && yfJson.chart.result && yfJson.chart.result[0];
            const meta = result && result.meta;
            let price = meta && meta.regularMarketPrice != null ? Number(meta.regularMarketPrice) : null;
            if ((price == null || !isFinite(price)) && result && result.indicators && result.indicators.quote && result.indicators.quote[0]) {
              const closes = result.indicators.quote[0].close || [];
              for (let i = closes.length - 1; i >= 0; i--) {
                if (closes[i] != null && isFinite(Number(closes[i]))) { price = Number(closes[i]); break; }
              }
            }
            if (price != null && isFinite(price) && price > 0) {
              prices[sym] = Math.round(price * 100) / 100;
              break;
            }
          } catch (e) { }
        }
      }));
      return jsonResponse({ ok: true, prices });
    }

    if (path === '/api/auth/register' && request.method === 'POST') {
      try {
        const body = await request.json();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const inviteCode = String(body.inviteCode || '').trim().toUpperCase();
        if (!email || !email.includes('@')) return jsonResponse({ ok: false, error: 'Enter a valid email address' }, 400);
        if (password.length < 6) return jsonResponse({ ok: false, error: 'Password must be at least 6 characters' }, 400);

        const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
        if (existing) return jsonResponse({ ok: false, error: 'Email already registered. Please sign in.' }, 409);

        const countRow = await env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first();
        const isFirstUser = !countRow || Number(countRow.cnt || 0) === 0;

        if (!isFirstUser) {
          let inviteOnly = false;
          try {
            const invSetting = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'invite_only'").first();
            inviteOnly = !!(invSetting && invSetting.value === 'true');
          } catch (e) { }
          if (inviteOnly) {
            if (!inviteCode) return jsonResponse({ ok: false, error: 'Invite code required to register' }, 403);
            const invRow = await env.DB.prepare('SELECT code, used_at FROM invites WHERE code = ?').bind(inviteCode).first();
            if (!invRow || invRow.used_at != null) {
              return jsonResponse({ ok: false, error: 'Invalid or already used invite code' }, 403);
            }
          }
        }

        const userId = isFirstUser ? 'default' : crypto.randomUUID();
        const saltBytes = crypto.getRandomValues(new Uint8Array(16));
        const saltHex = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
        const hash = await hashPassword(password, saltHex);

        await env.DB.prepare(
          'INSERT INTO users (id, email, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(userId, email, hash, saltHex, Date.now()).run();

        if (!isFirstUser && inviteCode) {
          try {
            await env.DB.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').bind(email, Date.now(), inviteCode).run();
          } catch (e) { }
        }

        const token = await signUserToken(userId, email, env);
        return jsonResponse({ ok: true, token, email, userId });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 500);
      }
    }

    if (path === '/api/auth/login' && request.method === 'POST') {
      try {
        const body = await request.json();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!email || !password) return jsonResponse({ ok: false, error: 'Email and password are required' }, 400);

        const user = await env.DB.prepare('SELECT id, email, password_hash, salt FROM users WHERE email = ?').bind(email).first();
        if (!user) return jsonResponse({ ok: false, error: 'Invalid email or password' }, 401);
        if (!user.salt || user.password_hash === 'google-oauth') {
          return jsonResponse({ ok: false, error: 'This account uses Google Sign-In. Please click Continue with Google.' }, 401);
        }

        const hash = await hashPassword(password, user.salt);
        if (hash !== user.password_hash) return jsonResponse({ ok: false, error: 'Invalid email or password' }, 401);

        const token = await signUserToken(user.id, user.email, env);
        return jsonResponse({ ok: true, token, email: user.email, userId: user.id });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 500);
      }
    }

    if (path === '/api/auth/google' && request.method === 'POST') {
      try {
        const body = await request.json();
        const credential = String(body.credential || '').trim();
        const inviteCode = String(body.inviteCode || '').trim().toUpperCase();
        if (!credential) return jsonResponse({ ok: false, error: 'Missing Google credential' }, 400);

        const gRes = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
        if (!gRes.ok) return jsonResponse({ ok: false, error: 'Invalid Google sign-in token' }, 401);
        const gInfo = await gRes.json();
        if (!gInfo || !gInfo.email || (gInfo.email_verified !== 'true' && gInfo.email_verified !== true)) {
          return jsonResponse({ ok: false, error: 'Google email is not verified' }, 401);
        }

        let expectedClientId = '';
        try {
          const cidRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'google_client_id'").first();
          expectedClientId = cidRow && cidRow.value ? String(cidRow.value).trim() : '';
        } catch (e) { }
        if (expectedClientId && gInfo.aud !== expectedClientId) {
          return jsonResponse({ ok: false, error: 'Google token audience mismatch' }, 401);
        }

        const email = String(gInfo.email).trim().toLowerCase();
        const existing = await env.DB.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first();
        if (existing) {
          const token = await signUserToken(existing.id, existing.email, env);
          return jsonResponse({ ok: true, token, email: existing.email, userId: existing.id });
        }

        const countRow = await env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first();
        const isFirstUser = !countRow || Number(countRow.cnt || 0) === 0;

        if (!isFirstUser) {
          let inviteOnly = false;
          try {
            const invSetting = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'invite_only'").first();
            inviteOnly = !!(invSetting && invSetting.value === 'true');
          } catch (e) { }
          if (inviteOnly) {
            if (!inviteCode) return jsonResponse({ ok: false, error: 'Invite code required for new accounts' }, 403);
            const invRow = await env.DB.prepare('SELECT code, used_at FROM invites WHERE code = ?').bind(inviteCode).first();
            if (!invRow || invRow.used_at != null) {
              return jsonResponse({ ok: false, error: 'Invalid or already used invite code' }, 403);
            }
          }
        }

        const userId = isFirstUser ? 'default' : crypto.randomUUID();
        await env.DB.prepare(
          'INSERT INTO users (id, email, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(userId, email, 'google-oauth', '', Date.now()).run();

        if (!isFirstUser && inviteCode) {
          try {
            await env.DB.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').bind(email, Date.now(), inviteCode).run();
          } catch (e) { }
        }

        const token = await signUserToken(userId, email, env);
        return jsonResponse({ ok: true, token, email, userId });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 500);
      }
    }

    if (path === '/api/auth/me' && request.method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth.ok) return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
      return jsonResponse({ ok: true, userId: auth.userId, email: auth.email });
    }

    const auth = await resolveAuth(request, env);
    if (!auth.ok) {
      return jsonResponse({ error: 'Unauthorized: invalid or missing token' }, 401);
    }

    const userId = auth.userId;

    if (path === '/api/ms-ratings' && request.method === 'GET') {
      if (userId !== 'default') {
        return jsonResponse({ ok: false, error: 'Owner only' }, 403);
      }
      const rawSym = (url.searchParams.get('symbol') || '').trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
      if (!rawSym) return jsonResponse({ ok: false, error: 'Missing symbol' }, 400);
      try {
        const ua = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Referer': 'https://marketsmithindia.com/',
        };
        const msBase = 'https://marketsmithindia.com/gateway/simple-api/ms-india';
        const srchRes = await fetch(`${msBase}/instr/srch.json?text=${encodeURIComponent(rawSym)}&lang=en&ver=2`, { headers: ua });
        const srchJson = await srchRes.json();
        const results = (srchJson.response && srchJson.response.results) || [];
        if (!results.length) return jsonResponse({ ok: false, symbol: rawSym, error: 'Not found' }, 404);
        const match = results.find((x) => String(x.symbol || '').toUpperCase() === rawSym) || results[0];
        const instrId = match.instrumentId;

        const pageRes = await fetch('https://marketsmithindia.com/mstool/eval/reliance/evaluation.jsp', { headers: ua });
        const setCookie = pageRes.headers.get('set-cookie') || '';
        const m = setCookie.match(/MSSESSIONID=([^;]+)/);
        const token = m ? m[1] : '';

        const wRes = await fetch(
          `${msBase}/instr/0/${instrId}/wisdom.json?lang=en&ver=2&x=y&ms-auth=${encodeURIComponent(token)}`,
          { headers: { ...ua, 'Cookie': `MSSESSIONID=${token}` } }
        );
        if (!wRes.ok) return jsonResponse({ ok: false, symbol: rawSym, error: `HTTP ${wRes.status}` }, 502);
        const wJson = await wRes.json();
        const items = (wJson.response && wJson.response.results) || [];
        const pick = (msid) => {
          const it = items.find((x) => Number(x.msid) === msid);
          return it && it.itemValue != null ? String(it.itemValue) : null;
        };
        return jsonResponse({
          ok: true,
          symbol: rawSym,
          instrumentId: instrId,
          epsStrength: pick(4589),
          priceStrength: pick(2),
          buyerDemand: pick(5),
          groupRank: pick(1989),
          masterScore: pick(1746),
          marketDirection: pick(4453),
          fetchedAt: Date.now(),
        });
      } catch (err) {
        return jsonResponse({ ok: false, symbol: rawSym, error: err.message }, 502);
      }
    }

    if (path === '/api/dhan/generate-consent' && request.method === 'POST') {
      try {
        const body = await request.json();
        const clientId = String(body.clientId || '').trim();
        const appId = String(body.apiKey || body.appId || env.DHAN_PARTNER_ID || '').trim();
        const appSecret = String(body.apiSecret || body.appSecret || env.DHAN_PARTNER_SECRET || '').trim();
        if (!clientId || !appId || !appSecret) {
          return jsonResponse({ ok: false, error: 'Missing clientId, apiKey, or apiSecret' }, 400);
        }
        const dRes = await fetch(
          `https://auth.dhan.co/app/generate-consent?client_id=${encodeURIComponent(clientId)}`,
          {
            method: 'POST',
            headers: {
              'Accept': 'application/json',
              'app_id': appId,
              'app_secret': appSecret,
            },
          }
        );
        const dJson = await dRes.json().catch(() => ({}));
        if (!dRes.ok || !dJson.consentAppId) {
          return jsonResponse({ ok: false, error: dJson.errorMessage || dJson.error || `Dhan HTTP ${dRes.status}` }, 502);
        }
        return jsonResponse({ ok: true, consentAppId: dJson.consentAppId });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 502);
      }
    }

    if (path === '/api/dhan/consume-token' && request.method === 'POST') {
      try {
        const body = await request.json();
        const tokenId = String(body.tokenId || '').trim();
        const appId = String(body.apiKey || body.appId || env.DHAN_PARTNER_ID || '').trim();
        const appSecret = String(body.apiSecret || body.appSecret || env.DHAN_PARTNER_SECRET || '').trim();
        if (!tokenId || !appId || !appSecret) {
          return jsonResponse({ ok: false, error: 'Missing tokenId, apiKey, or apiSecret' }, 400);
        }
        const dRes = await fetch(
          `https://auth.dhan.co/app/consumeApp-consent?tokenId=${encodeURIComponent(tokenId)}`,
          {
            method: 'POST',
            headers: {
              'Accept': 'application/json',
              'app_id': appId,
              'app_secret': appSecret,
            },
          }
        );
        const dJson = await dRes.json().catch(() => ({}));
        const accessToken = dJson.accessToken || dJson.access_token || dJson.token;
        if (!dRes.ok || !accessToken) {
          return jsonResponse({ ok: false, error: dJson.errorMessage || dJson.error || `Dhan HTTP ${dRes.status}` }, 502);
        }
        return jsonResponse({
          ok: true,
          accessToken,
          dhanClientId: dJson.dhanClientId || '',
          dhanClientName: dJson.dhanClientName || '',
          expiryTime: dJson.expiryTime || '',
        });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 502);
      }
    }

    // ── OWNER ADMIN ENDPOINTS (restricted strictly to userId === 'default') ──
    if (path.startsWith('/api/admin/')) {
      if (userId !== 'default') {
        return jsonResponse({ ok: false, error: 'Forbidden: Owner admin only' }, 403);
      }
      if (path === '/api/admin/state' && request.method === 'GET') {
        const sRows = await env.DB.prepare('SELECT key, value FROM app_settings').all();
        const map = {};
        for (const r of sRows.results || []) map[r.key] = r.value;
        const uRows = await env.DB.prepare('SELECT id, email, created_at FROM users ORDER BY created_at DESC').all();
        const iRows = await env.DB.prepare('SELECT code, note, created_at, used_by, used_at FROM invites ORDER BY created_at DESC').all();
        let tjConfig = null;
        try {
          if (map.tj_config) tjConfig = JSON.parse(map.tj_config);
        } catch (e) { tjConfig = null; }
        return jsonResponse({
          ok: true,
          inviteOnly: map.invite_only === 'true',
          googleClientId: map.google_client_id || '',
          tjConfig,
          users: uRows.results || [],
          invites: iRows.results || [],
        });
      }
      if (path === '/api/admin/config' && request.method === 'PUT') {
        const body = await request.json();
        const now = Date.now();
        const stmts = [];
        if (typeof body.inviteOnly === 'boolean') {
          stmts.push(env.DB.prepare(
            `INSERT INTO app_settings (key, value, updated_at) VALUES ('invite_only', ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
          ).bind(body.inviteOnly ? 'true' : 'false', now));
        }
        if (typeof body.googleClientId === 'string') {
          stmts.push(env.DB.prepare(
            `INSERT INTO app_settings (key, value, updated_at) VALUES ('google_client_id', ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
          ).bind(body.googleClientId.trim(), now));
        }
        if (body.tjConfig && typeof body.tjConfig === 'object' && body.tjConfig.apiUrl && body.tjConfig.token) {
          stmts.push(env.DB.prepare(
            `INSERT INTO app_settings (key, value, updated_at) VALUES ('tj_config', ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
          ).bind(JSON.stringify({
            apiUrl: String(body.tjConfig.apiUrl).trim(),
            token: String(body.tjConfig.token).trim(),
          }), now));
        }
        if (stmts.length) await env.DB.batch(stmts);
        return jsonResponse({ ok: true });
      }
      if (path === '/api/admin/invites' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const code = ('MR-' + Math.random().toString(36).slice(2, 8)).toUpperCase();
        await env.DB.prepare(
          'INSERT INTO invites (code, note, created_at) VALUES (?, ?, ?)'
        ).bind(code, String(body.note || '').trim(), Date.now()).run();
        return jsonResponse({ ok: true, code });
      }
      if (path.startsWith('/api/admin/invites/') && request.method === 'DELETE') {
        const code = decodeURIComponent(path.replace('/api/admin/invites/', '')).toUpperCase();
        await env.DB.prepare('DELETE FROM invites WHERE code = ?').bind(code).run();
        return jsonResponse({ ok: true });
      }
      if (path === '/api/admin/trigger-update' && request.method === 'POST') {
        const ghPat = (env.GH_PAT || '').trim();
        if (!ghPat) {
          return jsonResponse({ ok: false, error: 'GH_PAT secret is not configured on Worker' }, 400);
        }
        const ghRes = await fetch(
          'https://api.github.com/repos/mkshibu2/breadth-radar/actions/workflows/update_screener.yaml/dispatches',
          {
            method: 'POST',
            headers: {
              'Accept': 'application/vnd.github+json',
              'Authorization': `Bearer ${ghPat}`,
              'User-Agent': 'M.Radar-Worker',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ref: 'main' }),
          }
        );
        if (ghRes.status === 204 || ghRes.ok) {
          return jsonResponse({ ok: true, message: 'All-data update workflow triggered' });
        }
        const errText = await ghRes.text();
        return jsonResponse({ ok: false, error: `GitHub API ${ghRes.status}: ${errText.slice(0, 120)}` }, 502);
      }
      if (path === '/api/admin/update-status' && request.method === 'GET') {
        const ghPat = (env.GH_PAT || '').trim();
        if (!ghPat) return jsonResponse({ ok: false, error: 'GH_PAT missing' }, 400);
        const ghRes = await fetch(
          'https://api.github.com/repos/mkshibu2/breadth-radar/actions/workflows/update_screener.yaml/runs?per_page=1',
          {
            headers: {
              'Accept': 'application/vnd.github+json',
              'Authorization': `Bearer ${ghPat}`,
              'User-Agent': 'M.Radar-Worker',
            },
          }
        );
        if (!ghRes.ok) return jsonResponse({ ok: false, error: `GitHub API ${ghRes.status}` }, 502);
        const j = await ghRes.json();
        const run = j && Array.isArray(j.workflow_runs) ? j.workflow_runs[0] : null;
        return jsonResponse({
          ok: true,
          run: run ? {
            id: run.id,
            status: run.status,
            conclusion: run.conclusion,
            created_at: run.created_at,
            html_url: run.html_url,
          } : null,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    }

    // GET /api/sync -> owner gets full state; non-owner gets shared market data only (personal data lives in Google Drive)
    if (path === '/api/sync' && request.method === 'GET') {
      try {
        const sectionsRes = userId === 'default'
          ? await env.DB.prepare('SELECT section, data_json, updated_at FROM sync_sections WHERE user_id = ?').bind(userId).all()
          : { results: [] };

        let sharedMarketRes = { results: [] };
        if (userId !== 'default') {
          sharedMarketRes = await env.DB.prepare(
            "SELECT section, data_json, updated_at FROM sync_sections WHERE user_id = 'default' AND section IN ('records', 'mpm', 'ftd', 'srt')"
          ).all();
        }

        const drawingsRes = userId === 'default'
          ? await env.DB.prepare('SELECT symbol, drawings_json, updated_at FROM chart_drawings WHERE user_id = ?').bind(userId).all()
          : { results: [] };

        const out = {
          _pushedAt: 0,
          records: [],
          bsr: [],
          bsrMode: 'quick',
          bsrModeUpdatedAt: 0,
          bsrQuick: { won: null, lost: null, total: 10 },
          mpm: [],
          ftd: [],
          srt: [],
          sccWatchlists: {},
          sccSymbolFlags: {},
          sccWatchlistsUpdatedAt: 0,
          chartDrawings: {},
          chartDrawingsTimestamps: {},
          chartDrawingsUpdatedAt: 0,
          fyersCreds: null,
        };

        for (const row of sectionsRes.results || []) {
          const parsed = JSON.parse(row.data_json);
          if (row.updated_at > out._pushedAt) out._pushedAt = row.updated_at;
          if (userId === 'default') {
            if (row.section === 'records') out.records = parsed;
            else if (row.section === 'mpm') out.mpm = parsed;
            else if (row.section === 'ftd') out.ftd = parsed;
            else if (row.section === 'srt') out.srt = parsed;
          }
          if (row.section === 'bsr') out.bsr = parsed;
          else if (row.section === 'watchlists') {
            out.sccWatchlists = parsed.sccWatchlists || {};
            out.sccSymbolFlags = parsed.sccSymbolFlags || {};
            out.sccWatchlistsUpdatedAt = parsed.sccWatchlistsUpdatedAt || row.updated_at;
          } else if (row.section === 'prefs') {
            if (parsed.bsrMode) out.bsrMode = parsed.bsrMode;
            if (parsed.bsrModeUpdatedAt) out.bsrModeUpdatedAt = parsed.bsrModeUpdatedAt;
            if (parsed.bsrQuick) out.bsrQuick = parsed.bsrQuick;
            if (parsed.fyersCreds) out.fyersCreds = parsed.fyersCreds;
          }
        }

        for (const row of sharedMarketRes.results || []) {
          const parsed = JSON.parse(row.data_json);
          if (row.updated_at > out._pushedAt) out._pushedAt = row.updated_at;
          if (row.section === 'records') out.records = parsed;
          else if (row.section === 'mpm') out.mpm = parsed;
          else if (row.section === 'ftd') out.ftd = parsed;
          else if (row.section === 'srt') out.srt = parsed;
        }

        let maxDrawTime = 0;
        for (const row of drawingsRes.results || []) {
          const arr = JSON.parse(row.drawings_json);
          const symKey = String(row.symbol || '').toUpperCase();
          if (Array.isArray(arr) && symKey) {
            out.chartDrawings[symKey] = arr;
            out.chartDrawingsTimestamps[symKey] = Number(row.updated_at || 0);
          }
          if (row.updated_at > maxDrawTime) maxDrawTime = row.updated_at;
        }
        out.chartDrawingsUpdatedAt = maxDrawTime || out._pushedAt;

        return jsonResponse(out);
      } catch (err) {
        return jsonResponse({ error: err.message }, 500);
      }
    }

    // PUT /api/sync -> owner-only D1 writes (non-owner user data is stored in user's Google Drive)
    if (path === '/api/sync' && request.method === 'PUT') {
      if (userId !== 'default') {
        return jsonResponse({ ok: true, skipped: true, reason: 'Non-owner personal data is stored in Google Drive' });
      }
      try {
        const body = await request.json();
        const now = body._pushedAt || Date.now();
        const stmts = [];

        const upsertSection = (section, value, ts = now) => {
          stmts.push(
            env.DB.prepare(
              `INSERT INTO sync_sections (user_id, section, data_json, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(user_id, section) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
            ).bind(userId, section, JSON.stringify(value), ts)
          );
        };

        const existingMarketRes = await env.DB.prepare(
          "SELECT section, data_json FROM sync_sections WHERE user_id = 'default' AND section IN ('records', 'mpm', 'ftd')"
        ).all();
        const existingMap = {};
        for (const r of existingMarketRes.results || []) {
          try {
            const parsed = JSON.parse(r.data_json || '[]');
            if (Array.isArray(parsed)) existingMap[r.section] = parsed;
          } catch (e) { }
        }

        // Preserve any D1 market rows newer than a stale client's max date so an outdated tab cannot wipe today's automated EOD
        const preserveNewerMarketRows = (existingArr, incomingArr, maxKeep = 150) => {
          if (!Array.isArray(existingArr) || existingArr.length === 0) return incomingArr;
          if (!Array.isArray(incomingArr) || incomingArr.length === 0) return existingArr;
          const incDates = incomingArr.map((x) => String((x && x.date) || '')).filter(Boolean);
          const maxIncDate = incDates.length ? incDates.sort().pop() : '';
          if (!maxIncDate) return existingArr;
          const newerRows = existingArr.filter((x) => String((x && x.date) || '') > maxIncDate);
          if (newerRows.length === 0) return incomingArr;
          const incDateSet = new Set(incDates);
          const merged = [...incomingArr];
          for (const row of newerRows) {
            if (!incDateSet.has(String(row.date || ''))) merged.push(row);
          }
          merged.sort((a, b) => String((b && b.date) || '').localeCompare(String((a && a.date) || '')));
          return merged.slice(0, maxKeep);
        };

        if (userId === 'default') {
          if (Array.isArray(body.records)) upsertSection('records', preserveNewerMarketRows(existingMap.records, body.records, 30));
          if (Array.isArray(body.mpm)) upsertSection('mpm', preserveNewerMarketRows(existingMap.mpm, body.mpm, 150));
          if (Array.isArray(body.ftd)) upsertSection('ftd', preserveNewerMarketRows(existingMap.ftd, body.ftd, 100));
          if (Array.isArray(body.srt)) upsertSection('srt', body.srt);
        }
        if (Array.isArray(body.bsr)) upsertSection('bsr', body.bsr);

        if (body.sccWatchlists && Number(body.sccWatchlistsUpdatedAt || 0) > 0) {
          upsertSection('watchlists', {
            sccWatchlists: body.sccWatchlists,
            sccSymbolFlags: body.sccSymbolFlags || {},
            sccWatchlistsUpdatedAt: body.sccWatchlistsUpdatedAt,
          }, body.sccWatchlistsUpdatedAt);
        }

        if ('bsrMode' in body || 'bsrModeUpdatedAt' in body || 'bsrQuick' in body || 'fyersCreds' in body) {
          upsertSection('prefs', {
            bsrMode: body.bsrMode || 'quick',
            bsrModeUpdatedAt: body.bsrModeUpdatedAt || 0,
            bsrQuick: body.bsrQuick || { won: null, lost: null, total: 10 },
            fyersCreds: body.fyersCreds || null,
          });
        }

        if (body.chartDrawings && typeof body.chartDrawings === 'object') {
          const existingDrawRes = await env.DB.prepare(
            'SELECT symbol, updated_at FROM chart_drawings WHERE user_id = ?'
          ).bind(userId).all();
          const existingDrawTs = {};
          for (const row of existingDrawRes.results || []) {
            existingDrawTs[String(row.symbol || '').toUpperCase()] = Number(row.updated_at || 0);
          }
          const tsMap = (body.chartDrawingsTimestamps && typeof body.chartDrawingsTimestamps === 'object') ? body.chartDrawingsTimestamps : {};
          const fallbackTs = Number(body.chartDrawingsUpdatedAt || now || 0);
          for (const [rawSym, arr] of Object.entries(body.chartDrawings)) {
            const symKey = String(rawSym || '').toUpperCase();
            if (!symKey) continue;
            const symTs = Number(tsMap[symKey] ?? tsMap[rawSym] ?? fallbackTs);
            const curTs = existingDrawTs[symKey] || 0;
            // Only overwrite if D1 has no entry yet or incoming timestamp is at least as new as D1
            if (curTs === 0 || symTs >= curTs) {
              stmts.push(
                env.DB.prepare(
                  `INSERT INTO chart_drawings (user_id, symbol, drawings_json, updated_at)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(user_id, symbol) DO UPDATE SET drawings_json = excluded.drawings_json, updated_at = excluded.updated_at`
                ).bind(userId, symKey, JSON.stringify(arr || []), symTs || now)
              );
            }
          }
        }

        // Chunk D1 batches to stay safely below SQLite statement/size limits
        for (let i = 0; i < stmts.length; i += 40) {
          await env.DB.batch(stmts.slice(i, i + 40));
        }

        return jsonResponse({ ok: true, updatedAt: now, statements: stmts.length });
      } catch (err) {
        return jsonResponse({ error: err.message }, 500);
      }
    }

    // PUT /api/drawings/:symbol -> owner-only D1 drawing update
    if (path.startsWith('/api/drawings/') && request.method === 'PUT') {
      if (userId !== 'default') {
        return jsonResponse({ ok: true, skipped: true, reason: 'Non-owner personal data is stored in Google Drive' });
      }
      try {
        const symbol = decodeURIComponent(path.replace('/api/drawings/', '')).toUpperCase();
        const body = await request.json();
        const now = body.updatedAt || Date.now();
        await env.DB.prepare(
          `INSERT INTO chart_drawings (user_id, symbol, drawings_json, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, symbol) DO UPDATE SET drawings_json = excluded.drawings_json, updated_at = excluded.updated_at`
        ).bind(userId, symbol, JSON.stringify(body.drawings || []), now).run();
        return jsonResponse({ ok: true, symbol, updatedAt: now });
      } catch (err) {
        return jsonResponse({ error: err.message }, 500);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },

  async scheduled(event, env, ctx) {
    const ghPat = (env.GH_PAT || '').trim();
    if (!ghPat) {
      console.log('[Cron] GH_PAT not set; skipping EOD dispatch.');
      return;
    }
    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
    const todayIst = istNow.toISOString().slice(0, 10);

    try {
      const recRow = await env.DB.prepare(
        "SELECT data_json FROM sync_sections WHERE user_id = 'default' AND section = 'records'"
      ).first();
      if (recRow && recRow.data_json) {
        const records = JSON.parse(recRow.data_json);
        if (Array.isArray(records) && records.some((r) => r && r.date === todayIst)) {
          console.log(`[Cron] D1 already has breadth record for ${todayIst}; skipping dispatch.`);
          return;
        }
      }
    } catch (e) {
      console.warn('[Cron] D1 pre-check warning:', e.message);
    }

    try {
      const runsRes = await fetch(
        'https://api.github.com/repos/mkshibu2/breadth-radar/actions/workflows/update_screener.yaml/runs?per_page=2',
        {
          headers: {
            'Accept': 'application/vnd.github+json',
            'Authorization': `Bearer ${ghPat}`,
            'User-Agent': 'M.Radar-Worker',
          },
        }
      );
      if (runsRes.ok) {
        const rj = await runsRes.json();
        const active = (rj.workflow_runs || []).some((r) => r.status === 'queued' || r.status === 'in_progress');
        if (active) {
          console.log('[Cron] Workflow already queued/in_progress; skipping duplicate dispatch.');
          return;
        }
      }
      const dRes = await fetch(
        'https://api.github.com/repos/mkshibu2/breadth-radar/actions/workflows/update_screener.yaml/dispatches',
        {
          method: 'POST',
          headers: {
            'Accept': 'application/vnd.github+json',
            'Authorization': `Bearer ${ghPat}`,
            'User-Agent': 'M.Radar-Worker',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ref: 'main' }),
        }
      );
      console.log(`[Cron] Dispatched update_screener.yaml for ${todayIst} -> HTTP ${dRes.status}`);
    } catch (e) {
      console.error('[Cron] Dispatch failed:', e.message);
    }
  },
};
