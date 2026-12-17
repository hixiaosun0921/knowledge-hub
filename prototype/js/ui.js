// 干货铺原型 - 通用 UI 工具（转义、Markdown 渲染、时间、弹窗、提示）
(function () {
  const GHP = (window.GHP = window.GHP || {});
  const toastRoot = document.getElementById('toast-root');
  const modalRoot = document.getElementById('modal-root');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtFull(ts) {
    if (!ts) return '-';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function fmtTime(ts) {
    if (!ts) return '';
    const diff = Date.now() - ts;
    if (diff < 60 * 1000) return '刚刚';
    if (diff < 3600 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 7 * 86400 * 1000) return Math.floor(diff / 86400000) + ' 天前';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function toast(msg, type) {
    if (!toastRoot) return;
    const div = document.createElement('div');
    div.className = 'toast-item ' + (type === 'error' ? 'toast-error' : type === 'warn' ? 'toast-warn' : '');
    div.textContent = msg;
    toastRoot.appendChild(div);
    setTimeout(() => { div.classList.add('toast-out'); setTimeout(() => div.remove(), 250); }, 2600);
  }

  function openModal(html) {
    modalRoot.innerHTML = '<div class="modal-mask"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
  }
  function closeModal() { modalRoot.innerHTML = ''; }

  // Markdown 渲染：先整体转义 HTML，再解析常见语法，防止脚本注入
  function md(source) {
    const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
    const toc = [];
    let html = '';
    let i = 0;
    let hIdx = 0;

    function inline(text) {
      return esc(text)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (m, alt, url) => {
          const ok = /^(data:image\/|https?:\/\/|\/)/i.test(url) ? url : '#';
          return '<img class="md-img" alt="' + alt + '" src="' + ok + '">';
        })
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, label, url) => {
          const ok = /^(https?:\/\/|#\/)/i.test(url) ? url : '#';
          const ext = /^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : '';
          return '<a href="' + ok + '"' + ext + '>' + label + '</a>';
        });
    }
    const isFence = (s) => /^\s*(```|~~~)/.test(s);

    while (i < lines.length) {
      const raw = lines[i];
      const line = raw.trim();
      if (!line) { i++; continue; }
      if (isFence(line)) {
        const fence = line.slice(0, 3);
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence)) { buf.push(lines[i]); i++; }
        if (i < lines.length) i++;
        html += '<pre class="code-block"><code>' + esc(buf.join('\n')) + '</code></pre>';
        continue;
      }
      const hm = line.match(/^(#{1,4})\s+(.+)$/);
      if (hm) {
        const level = Math.min(hm[1].length, 4);
        const id = 'h-' + (hIdx++);
        toc.push({ level, text: hm[2], id });
        html += '<h' + level + ' id="' + id + '">' + inline(hm[2]) + '</h' + level + '>';
        i++;
        continue;
      }
      if (/^(-{3,}|\*{3,})$/.test(line)) { html += '<hr>'; i++; continue; }
      if (/^>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          buf.push(inline(lines[i].replace(/^\s*>\s?/, '')));
          i++;
        }
        html += '<blockquote>' + buf.join('<br>') + '</blockquote>';
        continue;
      }
      if (/^\s*[-*]\s+/.test(raw)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(inline(lines[i].replace(/^\s*[-*]\s+/, '')));
          i++;
        }
        html += '<ul>' + items.map((t) => '<li>' + t + '</li>').join('') + '</ul>';
        continue;
      }
      if (/^\s*\d+\.\s+/.test(raw)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(inline(lines[i].replace(/^\s*\d+\.\s+/, '')));
          i++;
        }
        html += '<ol>' + items.map((t) => '<li>' + t + '</li>').join('') + '</ol>';
        continue;
      }
      const para = [];
      while (
        i < lines.length && lines[i].trim() &&
        !isFence(lines[i]) &&
        !/^\s*#{1,4}\s+/.test(lines[i]) &&
        !/^\s*[-*]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i])
      ) {
        para.push(inline(lines[i]));
        i++;
      }
      html += '<p>' + para.join('<br>') + '</p>';
    }
    return { html, toc };
  }

  function plainExcerpt(src, len) {
    const s = String(src || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[#>*`\-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return s.length > len ? s.slice(0, len) + '…' : s;
  }

  function highlight(text, terms) {
    let out = esc(text);
    (terms || []).forEach((t) => {
      if (!t) return;
      const safe = esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      try { out = out.replace(new RegExp('(' + safe + ')', 'gi'), '<mark>$1</mark>'); } catch (e) { /* 忽略非法正则 */ }
    });
    return out;
  }

  // 评论内容：转义后高亮 @昵称
  function commentContent(text) {
    return esc(text).replace(/@([^\s@，。,.!?！？:：]+)/g, '<span class="mention">@$1</span>');
  }

  GHP.UI = { esc, fmtFull, fmtTime, toast, openModal, closeModal, md, plainExcerpt, highlight, commentContent };
})();
