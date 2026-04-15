export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  KIMI_API_KEY_STORE: SecretsStoreSecret;
  KIMI_BASE_URL?: string;
  KIMI_MODEL?: string;
  JWT_SECRET_STORE: SecretsStoreSecret;
}

interface SecretsStoreSecret {
  get(): Promise<string>;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function base64UrlEncode(str: string) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
function base64UrlDecode(str: string) {
  str += new Array(5 - (str.length % 4)).join('=');
  return atob(str.replace(/\-/g, '+').replace(/\_/g, '/'));
}

async function signJWT(payload: object, secret: string) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${payloadB64}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  const sigB64 = base64UrlEncode(String.fromCharCode(...new Uint8Array(sig)));
  return `${data}.${sigB64}`;
}

async function verifyJWT(token: string, secret: string) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('invalid token');
  const [h, p, s] = parts;
  const data = `${h}.${p}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const sig = Uint8Array.from(base64UrlDecode(s), (c) => c.charCodeAt(0));
  const valid = await crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(data));
  if (!valid) throw new Error('invalid token');
  return JSON.parse(base64UrlDecode(p)) as { sub: string };
}

async function hashPassword(password: string, secret: string) {
  const data = new TextEncoder().encode(password + secret);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function requireAuth(request: Request, env: Env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) throw new Error('Unauthorized');
  const secret = await env.JWT_SECRET_STORE.get();
  return await verifyJWT(token, secret);
}

function stripTags(html: string) {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3000);
}

function extractWechatContent(html: string) {
  const match = html.match(/<div id="js_content"[^>]*>([\s\S]*?)<\/div>/i);
  if (!match) return stripTags(html).slice(0, 2000);
  return stripTags(match[1]).slice(0, 2000);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    if (url.pathname === '/api/register' && request.method === 'POST') {
      try {
        const body = (await request.json()) as { username?: string; password?: string };
        const { username, password } = body;
        if (!username || !password) {
          return json({ error: 'username and password required' }, 400);
        }
        const secret = await env.JWT_SECRET_STORE.get();
        const passwordHash = await hashPassword(password, secret);
        await env.DB.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').bind(username, passwordHash).run();
        const token = await signJWT({ sub: username }, secret);
        return json({ success: true, token });
      } catch (e) {
        const msg = (e as Error).message;
        if (msg.includes('UNIQUE constraint failed')) return json({ error: 'username already exists' }, 409);
        return json({ error: msg }, 500);
      }
    }

    if (url.pathname === '/api/login' && request.method === 'POST') {
      try {
        const body = (await request.json()) as { username?: string; password?: string };
        const { username, password } = body;
        if (!username || !password) return json({ error: 'username and password required' }, 400);
        const row = await env.DB.prepare('SELECT password_hash FROM users WHERE username = ?').bind(username).first<{ password_hash: string }>();
        if (!row) return json({ error: 'invalid credentials' }, 401);
        const secret = await env.JWT_SECRET_STORE.get();
        const passwordHash = await hashPassword(password, secret);
        if (row.password_hash !== passwordHash) return json({ error: 'invalid credentials' }, 401);
        const token = await signJWT({ sub: username }, secret);
        return json({ success: true, token });
      } catch (e) {
        return json({ error: (e as Error).message }, 500);
      }
    }

    if (url.pathname === '/api/extract-style' && request.method === 'POST') {
      try {
        await requireAuth(request, env);
        const body = (await request.json()) as { url?: string };
        const target = body.url;
        if (!target) return json({ error: 'url required' }, 400);
        const res = await fetch(target, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          },
        });
        if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
        const html = await res.text();
        const text = extractWechatContent(html);
        return json({ text });
      } catch (e) {
        return json({ error: (e as Error).message }, 500);
      }
    }

    if (url.pathname === '/api/generate' && request.method === 'POST') {
      try {
        await requireAuth(request, env);
        const body = (await request.json()) as { rawHtml?: string; styleText?: string };
        const { rawHtml, styleText } = body;
        if (!rawHtml) return json({ error: 'rawHtml required' }, 400);

        const apiKey = await env.KIMI_API_KEY_STORE.get();
        if (!apiKey) return json({ error: 'KIMI_API_KEY not configured' }, 500);

        const baseUrl = (env.KIMI_BASE_URL || 'https://api.moonshot.cn/v1').replace(/\/$/, '');
        const model = env.KIMI_MODEL || 'kimi-k2-5-coder';

        const systemPrompt = `你是一个专业的微信公众号文章排版助手。你的任务是根据提供的 Word 原始内容和参考文章风格，生成一段适合微信公众号的干净 HTML。要求：
1. 只输出 body 内的 HTML 片段，不要包含 html/head/body 标签。
2. 保留所有图片的 src 属性（base64 或外链），img 标签可以带简单的 style="max-width:100%;display:block;margin:16px auto;"。
3. 使用简洁的 inline style 控制段落、标题、引用等样式，适配微信编辑器。
4. 模仿参考文章的语气、段落长度和标题层级风格。
5. 可以适当调整表达方式使文章更适合微信阅读。`;

        const userPrompt = `以下是从 Word 文档提取的原始 HTML 内容：\n${rawHtml.slice(0, 15000)}\n\n参考公众号文章风格示例：\n${styleText || '无特定风格示例，请生成通用公众号排版。'}\n\n请生成最终的微信公众号 HTML 片段。`;

        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.6,
          }),
        });

        if (!res.ok) {
          const err = await res.text();
          throw new Error(`Kimi API error ${res.status}: ${err}`);
        }

        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const html = data.choices?.[0]?.message?.content || '';
        return json({ html });
      } catch (e) {
        return json({ error: (e as Error).message }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
};

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
