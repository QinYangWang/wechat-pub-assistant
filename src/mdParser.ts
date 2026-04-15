export function markdownToHtml(md: string): string {
  const lines = md.split('\n');
  let html = '';
  let inList: 'ul' | 'ol' | null = null;

  const closeList = () => {
    if (inList) {
      html += `</${inList}>`;
      inList = null;
    }
  };

  const inline = (text: string) => {
    return text
      .replace(/!\[([^\]]*)\]\(([^\)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;display:block;margin:16px auto;">')
      .replace(/\[([^\]]+)\]\(([^\)]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/\*([^\*]+)\*/g, '<em>$1</em>')
      .replace(/_([^_]+)_/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  };

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();

    if (line.startsWith('```')) {
      closeList();
      let code = '';
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code += lines[i] + '\n';
        i++;
      }
      html += `<pre style="background:#f5f5f5;padding:12px;overflow:auto;border-radius:4px;"><code>${escapeHtml(code.slice(0, -1))}</code></pre>`;
      continue;
    }

    if (line.startsWith('# ')) {
      closeList();
      html += `<h1 style="font-size:24px;font-weight:bold;margin:20px 0 12px;">${inline(line.slice(2))}</h1>`;
      continue;
    }
    if (line.startsWith('## ')) {
      closeList();
      html += `<h2 style="font-size:20px;font-weight:bold;margin:18px 0 10px;">${inline(line.slice(3))}</h2>`;
      continue;
    }
    if (line.startsWith('### ')) {
      closeList();
      html += `<h3 style="font-size:18px;font-weight:bold;margin:16px 0 8px;">${inline(line.slice(4))}</h3>`;
      continue;
    }
    if (line.startsWith('> ')) {
      closeList();
      html += `<blockquote style="border-left:4px solid #ccc;margin:12px 0;padding-left:12px;color:#555;">${inline(line.slice(2))}</blockquote>`;
      continue;
    }

    const ulMatch = line.match(/^[-\*]\s+(.*)/);
    if (ulMatch) {
      if (inList !== 'ul') {
        closeList();
        html += '<ul style="margin:12px 0;padding-left:20px;">';
        inList = 'ul';
      }
      html += `<li>${inline(ulMatch[1])}</li>`;
      continue;
    }

    const olMatch = line.match(/^\d+\.\s+(.*)/);
    if (olMatch) {
      if (inList !== 'ol') {
        closeList();
        html += '<ol style="margin:12px 0;padding-left:20px;">';
        inList = 'ol';
      }
      html += `<li>${inline(olMatch[1])}</li>`;
      continue;
    }

    closeList();

    if (line === '') {
      continue;
    }

    html += `<p style="margin:12px 0;line-height:1.8;">${inline(line)}</p>`;
  }

  closeList();
  return html;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
