import { useState, useRef } from 'react';
import { FileUp, Wand2, Copy, Check, Download, LogOut } from 'lucide-react';
import * as mammoth from 'mammoth';
import { markdownToHtml } from './mdParser';

function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem('wpa-token') || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authError, setAuthError] = useState('');
  const [rawHtml, setRawHtml] = useState('');
  const [refUrl, setRefUrl] = useState('');
  const [resultHtml, setResultHtml] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleAuth = async () => {
    setAuthError('');
    if (!username || !password) return setAuthError('请输入用户名和密码');
    const endpoint = authMode === 'register' ? '/api/register' : '/api/login';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok) throw new Error(data.error || '失败');
      if (data.token) {
        localStorage.setItem('wpa-token', data.token);
        setToken(data.token);
        setUsername('');
        setPassword('');
      }
    } catch (e) {
      setAuthError((e as Error).message);
    }
  };

  const logout = () => {
    localStorage.removeItem('wpa-token');
    setToken('');
    setRawHtml('');
    setResultHtml('');
    setFileName('');
    setRefUrl('');
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);

    if (file.name.toLowerCase().endsWith('.md')) {
      const text = await file.text();
      setRawHtml(markdownToHtml(text));
      return;
    }

    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer }, {
      convertImage: mammoth.images.imgElement((image) => {
        return image.read("base64").then((b64) => ({
          src: `data:${image.contentType};base64,${b64}`,
        }));
      }),
    });
    setRawHtml(result.value);
  };

  const apiFetch = (path: string, body: object) => {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  };

  const handleGenerate = async () => {
    if (!rawHtml) return alert('请先上传 Word 或 Markdown 文档');
    if (!refUrl.trim()) return alert('请输入参考公众号链接');
    setLoading(true);
    try {
      const styleRes = await apiFetch('/api/extract-style', { url: refUrl.trim() });
      const styleData = (await styleRes.json()) as { text?: string; error?: string };
      if (!styleRes.ok) throw new Error(styleData.error || '风格提取失败');

      const genRes = await apiFetch('/api/generate', { rawHtml, styleText: styleData.text });
      const genData = (await genRes.json()) as { html?: string; error?: string };
      if (!genRes.ok) throw new Error(genData.error || '生成失败');
      setResultHtml(genData.html || '');
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!resultHtml) return;
    navigator.clipboard.writeText(resultHtml).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const handleDownload = () => {
    if (!resultHtml) return;
    const blob = new Blob([resultHtml], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'article.html';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6">
        <div className="w-full max-w-sm border border-[var(--border)] p-6 space-y-4">
          <h1 className="text-lg font-semibold tracking-tight text-center">公众号助手</h1>
          <div className="flex border border-[var(--border)]">
            <button
              onClick={() => setAuthMode('login')}
              className={`flex-1 py-2 text-sm ${authMode === 'login' ? 'bg-[var(--foreground)] text-[var(--background)]' : 'hover:bg-neutral-50'}`}
            >登录</button>
            <button
              onClick={() => setAuthMode('register')}
              className={`flex-1 py-2 text-sm ${authMode === 'register' ? 'bg-[var(--foreground)] text-[var(--background)]' : 'hover:bg-neutral-50'}`}
            >注册</button>
          </div>
          <div className="space-y-3">
            <input
              type="text"
              placeholder="用户名"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full h-10 border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]"
            />
            <input
              type="password"
              placeholder="密码"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-10 border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]"
            />
            {authError && <div className="text-xs text-red-600">{authError}</div>}
            <button
              onClick={handleAuth}
              className="w-full h-10 text-sm font-medium bg-[var(--foreground)] text-[var(--background)] hover:opacity-90 transition-opacity"
            >
              {authMode === 'login' ? '登录' : '注册'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[var(--border)]">
        <div className="mx-auto max-w-3xl px-6 py-5 flex items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">公众号助手</h1>
            <p className="text-xs text-[var(--muted)] mt-1">Word / Markdown → 微信公众号 HTML</p>
          </div>
          <button
            onClick={logout}
            className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
          >
            <LogOut className="h-3 w-3" />
            退出
          </button>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-3xl w-full px-6 py-8 space-y-6">
        <section className="border border-[var(--border)] p-4 space-y-4">
          <div>
            <label className="text-sm font-medium">上传文档 (.docx / .md)</label>
            <div
              onClick={() => fileRef.current?.click()}
              className="mt-2 cursor-pointer border border-dashed border-[var(--border)] p-6 flex flex-col items-center justify-center text-[var(--muted)] hover:border-[var(--foreground)] transition-colors"
            >
              <FileUp className="h-5 w-5 mb-2" />
              <span className="text-sm">{fileName || '点击上传 .docx 或 .md'}</span>
            </div>
            <input ref={fileRef} type="file" accept=".docx,.md" className="hidden" onChange={handleFile} />
          </div>

          <div>
            <label className="text-sm font-medium">参考公众号文章链接</label>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="text"
                value={refUrl}
                onChange={(e) => setRefUrl(e.target.value)}
                placeholder="https://mp.weixin.qq.com/s/xxxx"
                className="flex-1 h-10 border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]"
              />
            </div>
          </div>

          <button
            onClick={handleGenerate}
            disabled={loading || !rawHtml || !refUrl.trim()}
            className="inline-flex items-center justify-center h-10 px-5 text-sm font-medium bg-[var(--foreground)] text-[var(--background)] hover:opacity-90 disabled:opacity-40 transition-opacity"
          >
            <Wand2 className="h-4 w-4 mr-2" />
            {loading ? '生成中...' : '一键生成公众号 HTML'}
          </button>
        </section>

        {resultHtml && (
          <section className="border border-[var(--border)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium">结果预览（复制后粘贴到微信编辑器）</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 text-xs border border-[var(--border)] px-2 py-1 hover:bg-neutral-50 transition-colors"
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? '已复制' : '复制 HTML'}
                </button>
                <button
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 text-xs border border-[var(--border)] px-2 py-1 hover:bg-neutral-50 transition-colors"
                >
                  <Download className="h-3 w-3" />
                  下载
                </button>
              </div>
            </div>
            <div className="border border-[var(--border)] p-4 bg-white text-sm leading-relaxed overflow-auto max-h-[60vh]"
                 dangerouslySetInnerHTML={{ __html: resultHtml }} />
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
