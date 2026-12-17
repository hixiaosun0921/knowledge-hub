// 干货铺原型 - 路由、页面骨架、弹窗与事件处理
(function () {
  const S = GHP.Store;
  const U = GHP.UI;
  const P = GHP.Pages;
  const W = GHP.ctx;
  const app = document.getElementById('app');
  const topbar = document.getElementById('topbar');

  let lastRouteKey = '';

  // ---------- 路由解析 ----------
  function parseRoute() {
    let hash = location.hash || '#/home/recommend';
    hash = hash.replace(/^#/, '');
    const qi = hash.indexOf('?');
    const pathPart = qi >= 0 ? hash.slice(0, qi) : hash;
    const queryStr = qi >= 0 ? hash.slice(qi + 1) : '';
    const query = {};
    new URLSearchParams(queryStr).forEach((v, k) => { query[k] = v; });
    const parts = pathPart.split('/').filter(Boolean);
    return { path: pathPart || '/home/recommend', parts, query };
  }

  function errMsg(r, def) {
    if (!r) return def || '操作失败';
    if (r.msg) return r.msg;
    if (r.reason === 'forbidden') return '权限不足（403），该操作已记录';
    if (r.reason === 'need_login' || r.needLogin) return '请先登录';
    return def || '操作失败';
  }

  // ---------- 顶部导航 ----------
  function renderHeader(route) {
    const me = S.currentUser();
    const unread = me ? S.unreadCount() : 0;
    const q = (route.query && route.query.q) || '';
    const tab = route.parts[0] === 'home' ? (route.parts[1] || 'recommend') : '';
    const adminLinks = me ? GHP.ADMIN_PAGES.filter((p) => p.roles.includes(me.role)) : [];
    const firstAdmin = adminLinks.length ? adminLinks[0].href : '';

    let rightHtml;
    if (me) {
      rightHtml = '<div class="user-menu">' +
        '<button class="user-chip" data-action="toggle-menu" type="button" title="账号菜单">' +
          '<span class="avatar avatar-sm">' + U.esc(me.avatar) + '</span>' +
          '<span class="user-chip-name">' + U.esc(me.nickname) + '</span><span class="caret">▾</span>' +
        '</button>' +
        '<div class="menu-panel">' +
          '<div class="menu-head"><b>' + U.esc(me.nickname) + '</b><br><span class="muted small">@' + U.esc(me.username) + ' · ' + S.roleName(me.role) + '</span></div>' +
          '<a href="#/user/' + me.id + '">个人主页</a>' +
          '<a href="#/home/mine">我的文章</a>' +
          '<a href="#/notifications">通知' + (unread ? '（' + unread + '）' : '') + '</a>' +
          adminLinks.map((p) => '<a href="' + p.href + '">' + p.label + '</a>').join('') +
          '<button type="button" data-action="logout">退出登录</button>' +
        '</div>' +
      '</div>';
    } else {
      rightHtml = '<button class="btn btn-sm" data-action="open-login">登录</button><button class="btn btn-sm btn-ghost" data-action="open-register">注册</button>';
    }

    topbar.innerHTML =
      '<div class="topbar-inner container">' +
        '<a class="brand" href="#/home/recommend"><span class="brand-logo">📚</span>干货铺<span class="brand-sub">原型</span></a>' +
        '<nav class="main-nav">' +
          '<a class="nav-link ' + (tab === 'recommend' ? 'active' : '') + '" href="#/home/recommend">首页</a>' +
          '<a class="nav-link ' + (tab === 'follow' ? 'active' : '') + '" href="#/home/follow">关注</a>' +
          '<a class="nav-link ' + (tab === 'mine' ? 'active' : '') + '" href="#/home/mine">我的</a>' +
          (firstAdmin ? '<a class="nav-link" href="' + firstAdmin + '">后台</a>' : '') +
        '</nav>' +
        '<div class="search-wrap">' +
          '<form class="search-form" data-form="search">' +
            '<input id="global-search" name="q" value="' + U.esc(q) + '" autocomplete="off" placeholder="搜索标题 / 正文 / 标签，试试 kaoyan">' +
            '<button class="btn btn-sm" type="submit">搜索</button>' +
          '</form>' +
          '<div id="search-suggest" class="suggest" hidden></div>' +
        '</div>' +
        '<div class="header-right">' +
          '<button class="btn btn-primary btn-sm" data-action="new-article" type="button">✏️ 写文章</button>' +
          '<a class="icon-btn" href="#/notifications" title="通知">🔔' + (unread ? '<span class="badge">' + (unread > 99 ? '99+' : unread) + '</span>' : '') + '</a>' +
          rightHtml +
        '</div>' +
      '</div>';
    bindSearch();
  }

  function bindSearch() {
    const input = document.getElementById('global-search');
    const box = document.getElementById('search-suggest');
    if (!input || !box) return;
    const show = (items) => {
      if (!items.length) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      box.innerHTML = '<div class="suggest-title muted small">搜索建议</div>' + items.map((t) => '<button type="button" class="suggest-item" data-action="search-suggest" data-q="' + U.esc(t) + '">🔍 ' + U.esc(t) + '</button>').join('');
    };
    input.addEventListener('input', () => show(S.suggest(input.value)));
    input.addEventListener('focus', () => show(S.suggest(input.value)));
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.hidden = true; });
    document.addEventListener('click', function hideOnOutside(ev) {
      if (!ev.target.closest('.search-wrap')) { box.hidden = true; }
      if (!document.body.contains(input)) document.removeEventListener('click', hideOnOutside);
    });
  }

  // ---------- 页面入口 ----------
  function render(opts) {
    opts = opts || {};
    const scrollY = window.scrollY;
    const route = parseRoute();
    const p = route.parts;
    renderHeader(route);

    const key = route.path + (route.query && route.query.q ? '?q=' + route.query.q : '');
    // 进入文章详情页时记录一次浏览日志并累加阅读数
    if (p[0] === 'article' && p[1] && key !== lastRouteKey) {
      const art = S.getArticle(p[1]);
      if (art && art.status === 'published') {
        art.stats.views = (art.stats.views || 0) + 1;
        S.logPageView('查看文章', { path: 'GET /api/articles/' + art.id, target: '文章《' + art.title + '》', detail: '阅读文章详情，当前阅读数 ' + art.stats.views });
        S.save();
      }
    }
    lastRouteKey = key;

    let html = '';
    let page = '';
    if (!p.length || p[0] === 'home') {
      page = 'home';
      html = P.home(route, p[1] || 'recommend');
    } else if (p[0] === 'article' && p[1]) {
      page = 'article';
      html = P.article(p[1]);
    } else if (p[0] === 'editor') {
      page = 'editor';
      html = editorPage(p[1] || null);
    } else if (p[0] === 'user' && p[1]) {
      page = 'user';
      html = P.userPage(p[1]);
    } else if (p[0] === 'notifications') {
      page = 'notifications';
      html = P.notificationsPage();
    } else if (p[0] === 'search') {
      page = 'search';
      html = P.searchPage(route);
    } else if (p[0] === 'admin') {
      page = 'admin';
      html = renderAdmin(p[1]);
    } else {
      html = P.notFound();
    }

    app.innerHTML = html;
    if (page === 'editor') bindEditor();
    if (opts.keepScroll) window.scrollTo(0, scrollY);
    else window.scrollTo(0, 0);
  }

  function rerender() { render({ keepScroll: true }); }

  function renderAdmin(sub) {
    const map = {
      review: P.adminReview, ops: P.adminOps, risk: P.adminRisk,
      accounts: P.adminAccounts, logs: P.adminLogs, security: P.adminSecurity,
    };
    if (!map[sub]) return P.notFound('后台页面不存在');
    const info = GHP.ADMIN_PAGES.find((x) => x.key === sub);
    const me = S.currentUser();
    if (!me) {
      S.logPageAuthFail('访问后台页面「' + info.label + '」', '/admin/' + sub);
      return P.forbidden('401 未登录', '后台页面「' + info.label + '」需要登录后再访问。', true);
    }
    if (me.status !== 'active') {
      S.logPageAuthFail('访问后台页面「' + info.label + '」', '/admin/' + sub);
      return P.forbidden('401 未认证', '当前账号已被封禁，无法访问后台。', true);
    }
    if (!info.roles.includes(me.role)) {
      S.log({
        type: '安全', action: '访问后台页面「' + info.label + '」（越权被拒绝）',
        target: '页面 ' + (location.hash || '#/admin/' + sub), method: 'GET', path: '/admin/' + sub,
        result: 'fail', detail: '403 权限不足：需要 ' + info.roles.map((r) => S.roleName(r)).join(' / ') + ' 角色，当前角色为 ' + S.roleName(me.role),
      });
      return P.forbidden('403 权限不足', '后台页面「' + info.label + '」仅对 ' + info.roles.map((r) => S.roleName(r)).join(' / ') + ' 开放，当前身份：' + S.roleName(me.role) + '。', true);
    }
    return map[sub]();
  }

  // ---------- 编辑器 ----------
  const PRESET_TAGS = ['考研', '研究生考试', '英语', '数学', '求职', '面试', '经验', '技术', 'Java', '前端', '后端', '副业', '生活', '学习'];

  function editorPage(id) {
    const me = S.currentUser();
    if (!me) {
      S.logPageAuthFail('进入写文章页面', '/editor');
      return P.loginPrompt('请先登录', '写文章 / 编辑文章需要登录；未登录直接调用发布接口会返回 401。', '登录 / 注册');
    }
    let art = null;
    if (id) {
      art = S.getArticle(id);
      if (!art) return P.notFound('文章不存在');
      if (art.authorId !== me.id) {
        S.log({ type: '安全', action: '访问他人文章编辑页（越权被拒绝）', target: '文章《' + art.title + '》', method: 'GET', path: '#/editor/' + id, result: 'fail', detail: '403 越权：只能编辑自己的文章' });
        return P.forbidden('403 越权', '你不能编辑他人的文章。', false);
      }
      if (art.status === 'deleted') return P.notFound('文章已删除');
      if (art.status === 'appealing') {
        return '<div class="notice notice-warn">文章申诉处理中，暂不可编辑。<a href="#/article/' + art.id + '">返回文章页</a></div>';
      }
    }

    let title = '', content = '', tags = [], articleId = art ? art.id : null, status = art ? art.status : 'new';
    if (art) {
      const temp = art.status === 'published' ? S.getEditorTemp(art.id) : null;
      if (temp) {
        title = temp.title; content = temp.content; tags = (temp.tags || []).slice();
      } else if (art.status === 'published' && art.pendingEdit) {
        title = art.pendingEdit.title; content = art.pendingEdit.content; tags = (art.pendingEdit.tags || []).slice(); status = 'published_pending_edit';
      } else {
        title = art.title; content = art.content; tags = (art.tags || []).slice();
      }
    }
    if (W.editor && W.editor.articleId === articleId && Array.isArray(W.editor.tags) && W.editor.loadedAt === Date.now()) {
      // 保留同一会话内的编辑器内容（通常不会走到）
    }
    W.editor = { articleId, title, content, tags, status, timer: null, loadedAt: Date.now() };

    const tagPool = PRESET_TAGS.slice();
    tags.forEach((t) => { if (!tagPool.includes(t)) tagPool.push(t); });

    let notice = '新文章发布前请选择标签（最多 3 个），提交后进入审核队列，审核通过后才会公开。';
    let submitLabel = '发布（提交审核）';
    if (status === 'draft') { notice = '草稿会自动保存到本机浏览器，切走或刷新页面不会丢失。'; submitLabel = '提交审核'; }
    else if (status === 'pending') { notice = '文章正在审核中，修改内容并重新提交后会留在审核队列。'; submitLabel = '重新提交审核'; }
    else if (status === 'offline') { notice = '文章已下架：可修改后重新提交审核，或回到文章页发起申诉。'; submitLabel = '重新提交审核'; }
    else if (status === 'published' || status === 'published_pending_edit') { notice = '已发布文章编辑：提交后进入编辑重审；审核期间旧版本继续可见，通过后替换为新版本。'; submitLabel = '提交编辑审核'; }
    const canSaveDraft = status !== 'published' && status !== 'published_pending_edit';

    return '<div class="page-head"><h2>' + (art ? '编辑文章' : '写文章') + '</h2>' +
        (art ? '<a class="btn btn-sm" href="#/article/' + art.id + '">查看文章</a>' : '<span class="muted small">Markdown 编辑器 · 自动保存草稿</span>') +
      '</div>' +
      '<div class="notice notice-info small">' + notice + '</div>' +
      '<form class="card editor-card" id="editor-form" data-form="editor">' +
        '<label class="field"><span>标题</span><input id="editor-title" class="input title-input" value="' + U.esc(title) + '" placeholder="一个好标题是干货的一半" maxlength="80"></label>' +
        '<div class="tag-row">' +
          '<span class="field-label">标签（最多 3 个）</span>' +
          '<div class="tag-picker" id="tag-picker">' + tagPool.map((t) => '<button type="button" class="tag-opt ' + (tags.includes(t) ? 'selected' : '') + '" data-action="toggle-tag" data-tag="' + U.esc(t) + '">#' + U.esc(t) + '</button>').join('') + '</div>' +
          '<span class="muted small" id="tag-count">已选 ' + tags.length + '/3</span>' +
        '</div>' +
        '<div class="editor-toolbar">' +
          '<span class="muted small">Markdown：</span>' +
          '<button type="button" class="tool-btn" data-action="md-insert" data-md="bold" title="加粗"><b>B</b></button>' +
          '<button type="button" class="tool-btn" data-action="md-insert" data-md="heading" title="二级标题">H2</button>' +
          '<button type="button" class="tool-btn" data-action="md-insert" data-md="code" title="代码块">代码块</button>' +
          '<button type="button" class="tool-btn" data-action="md-insert" data-md="quote" title="引用">引用</button>' +
          '<button type="button" class="tool-btn" data-action="md-insert" data-md="list" title="无序列表">列表</button>' +
          '<button type="button" class="tool-btn" data-action="md-insert" data-md="image" title="插入示例图片">插入图片</button>' +
          '<button type="button" class="tool-btn" data-action="md-upload" title="上传本地图片（原型限制 100KB）">上传图片</button>' +
          '<input type="file" id="editor-image-input" accept="image/*" hidden>' +
        '</div>' +
        '<div class="editor-grid">' +
          '<textarea id="editor-textarea" class="editor-textarea" spellcheck="false" placeholder="# 开始写正文…&#10;&#10;支持 ## 标题、**加粗**、代码块、引用、列表与图片">' + U.esc(content) + '</textarea>' +
          '<div id="editor-preview" class="editor-preview article-body"></div>' +
        '</div>' +
        '<div id="editor-hits" class="notice notice-danger small" hidden></div>' +
        '<div class="editor-foot">' +
          '<span class="muted small" id="autosave-hint">输入后自动保存到本机浏览器（切走页面不丢）</span>' +
          '<div class="row gap">' +
            (art ? '<button type="button" class="btn btn-danger btn-sm" data-action="delete-article" data-id="' + art.id + '">删除文章</button>' : '') +
            (canSaveDraft ? '<button type="button" class="btn" data-action="save-draft">保存草稿</button>' : '') +
            '<button type="submit" class="btn btn-primary">' + submitLabel + '</button>' +
          '</div>' +
        '</div>' +
      '</form>';
  }

  function editorPreviewRefresh() {
    const ed = W.editor;
    const preview = document.getElementById('editor-preview');
    if (!ed || !preview) return;
    const doc = U.md(ed.content);
    preview.innerHTML = doc.html || '<p class="muted">右侧预览会随输入实时更新，支持标题、代码块、列表、引用与图片。</p>';
  }

  function updateEditorHits() {
    const ed = W.editor;
    const box = document.getElementById('editor-hits');
    if (!ed || !box) return;
    const words = S.getState().config.sensitiveWords || [];
    const text = (ed.title + '\n' + ed.content + '\n' + ed.tags.join(' ')).toLowerCase();
    const hits = words.filter((w) => w && text.includes(String(w).toLowerCase()));
    if (hits.length) {
      box.hidden = false;
      box.textContent = '命中敏感词：' + hits.join('、') + '。仍可提交审核，审核员会重点检查。';
    } else {
      box.hidden = true;
    }
  }

  function scheduleEditorAutoSave(delay) {
    const ed = W.editor;
    if (!ed) return;
    clearTimeout(ed.timer);
    ed.timer = setTimeout(() => {
      const res = S.autoSaveDraft({ id: ed.articleId, title: ed.title, content: ed.content, tags: ed.tags });
      const hint = document.getElementById('autosave-hint');
      if (res && res.ok) {
        if (!ed.articleId) { ed.articleId = res.id; history.replaceState(null, '', '#/editor/' + res.id); }
        if (hint) hint.textContent = '已自动保存 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false }) + '（草稿保存在本机浏览器）';
      } else if (hint && res && res.msg && !res.needLogin) {
        hint.textContent = res.msg;
      }
    }, delay == null ? 600 : delay);
  }

  function insertEditorText(text) {
    const ta = document.getElementById('editor-textarea');
    const ed = W.editor;
    if (!ta || !ed) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    ta.setRangeText(text, start, end, 'end');
    ta.focus();
    ed.content = ta.value;
    editorPreviewRefresh();
    updateEditorHits();
    scheduleEditorAutoSave(300);
  }

  function bindEditor() {
    const ed = W.editor;
    const ta = document.getElementById('editor-textarea');
    const titleEl = document.getElementById('editor-title');
    if (!ed || !ta || !titleEl) return;
    editorPreviewRefresh();
    updateEditorHits();
    ta.addEventListener('input', () => {
      ed.content = ta.value;
      editorPreviewRefresh();
      updateEditorHits();
      scheduleEditorAutoSave(600);
    });
    titleEl.addEventListener('input', () => {
      ed.title = titleEl.value;
      updateEditorHits();
      scheduleEditorAutoSave(600);
    });
    const imgInput = document.getElementById('editor-image-input');
    if (imgInput) {
      imgInput.addEventListener('change', () => {
        const file = imgInput.files && imgInput.files[0];
        if (!file) return;
        if (!/^image\//.test(file.type)) { U.toast('只能上传图片文件', 'error'); imgInput.value = ''; return; }
        if (file.size > 100 * 1024) { U.toast('原型演示限制图片不超过 100KB', 'warn'); imgInput.value = ''; return; }
        const reader = new FileReader();
        reader.onload = () => {
          insertEditorText('\n![' + (file.name || '图片') + '](' + reader.result + ')\n');
          imgInput.value = '';
        };
        reader.readAsDataURL(file);
      });
    }
  }

  function handleMdInsert(kind) {
    const ta = document.getElementById('editor-textarea');
    if (!ta || !W.editor) return;
    if (kind === 'image') {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="200"><rect width="100%" height="100%" fill="#ecfdf5"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#0f766e" font-size="22" font-family="sans-serif">图片上传成功（原型模拟）</text></svg>';
      insertEditorText('\n![示意图](data:image/svg+xml;utf8,' + encodeURIComponent(svg) + ')\n');
      return;
    }
    const wrap = {
      bold: ['**', '**', '加粗文本'],
      heading: ['\n## ', '\n', '小标题'],
      code: ['\n```\n', '\n```\n', '代码'],
      quote: ['\n> ', '\n', '引用内容'],
      list: ['\n- ', '\n', '列表项'],
    }[kind];
    if (!wrap) return;
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    insertEditorText(wrap[0] + (sel || wrap[2]) + wrap[1]);
  }

  function toggleEditorTag(tag) {
    const ed = W.editor;
    if (!ed) return;
    const idx = ed.tags.indexOf(tag);
    if (idx >= 0) ed.tags.splice(idx, 1);
    else {
      if (ed.tags.length >= 3) { U.toast('最多选择 3 个标签', 'warn'); return; }
      ed.tags.push(tag);
    }
    document.querySelectorAll('#tag-picker .tag-opt').forEach((b) => {
      b.classList.toggle('selected', ed.tags.includes(b.dataset.tag));
    });
    const cnt = document.getElementById('tag-count');
    if (cnt) cnt.textContent = '已选 ' + ed.tags.length + '/3';
    updateEditorHits();
    scheduleEditorAutoSave(300);
  }

  function syncEditorFields() {
    const ed = W.editor;
    if (!ed) return;
    const ta = document.getElementById('editor-textarea');
    const titleEl = document.getElementById('editor-title');
    if (ta) ed.content = ta.value;
    if (titleEl) ed.title = titleEl.value;
  }

  function submitEditor() {
    const ed = W.editor;
    if (!ed) return;
    syncEditorFields();
    const r = S.saveArticle({ id: ed.articleId, title: ed.title, content: ed.content, tags: ed.tags, asDraft: false });
    if (!r.ok) {
      if (r.needLogin) { openLoginModal('login'); return; }
      U.toast(errMsg(r), 'error');
      return;
    }
    clearTimeout(ed.timer);
    W.editor = null;
    U.toast(r.reReview ? '已提交编辑重审，审核期间旧版本继续可见' : '已提交审核，通过后对其他人可见');
    const target = '#/article/' + r.id;
    if (location.hash === target) render(); else location.hash = target;
  }

  function saveEditorDraft() {
    const ed = W.editor;
    if (!ed) return;
    syncEditorFields();
    if (ed.status === 'published' || ed.status === 'published_pending_edit') {
      U.toast('已发布文章编辑不能另存草稿，请提交编辑审核', 'warn');
      return;
    }
    const r = S.saveArticle({ id: ed.articleId, title: ed.title, content: ed.content, tags: ed.tags, asDraft: true });
    if (!r.ok) {
      if (r.needLogin) { openLoginModal('login'); return; }
      U.toast(errMsg(r), 'error');
      return;
    }
    clearTimeout(ed.timer);
    ed.articleId = r.id;
    ed.status = 'draft';
    if (location.hash !== '#/editor/' + r.id) history.replaceState(null, '', '#/editor/' + r.id);
    U.toast('草稿已保存');
    rerender();
  }

  // ---------- 弹窗 ----------
  function showModalError(msg) {
    const el = document.querySelector('.modal .form-err');
    if (el) el.textContent = msg;
  }

  function openLoginModal(mode) {
    const isReg = mode === 'register';
    const demos = [
      ['demo', '小张同学', '🧑‍🎓', '普通用户'],
      ['author', '阿哲的技术笔记', '👨‍💻', '普通用户 / 作者'],
      ['auditor', '审核员小周', '🛡️', '审核员'],
      ['operator', '运营小陈', '📈', '运营'],
      ['admin', '管理员 Root', '⚙️', '管理员'],
    ];
    const avatars = ['🙂', '😎', '🐱', '🐶', '🦊', '🐼', '🧑‍🎓', '👩‍💻', '🚀', '🌟'];
    const loginForm =
      '<form data-form="login" class="stack">' +
        '<label class="field"><span>账号</span><input class="input" name="username" required placeholder="如 demo" autocomplete="username"></label>' +
        '<label class="field"><span>密码</span><input class="input" type="password" name="password" required value="123456" autocomplete="current-password"></label>' +
        '<div class="form-err"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">登录</button>' +
      '</form>';
    const regForm =
      '<form data-form="register" class="stack">' +
        '<div class="form-row">' +
          '<label class="field"><span>账号（3–16 位字母数字下划线）</span><input class="input" name="username" required placeholder="如 xiaoming"></label>' +
          '<label class="field"><span>昵称</span><input class="input" name="nickname" required maxlength="16" placeholder="展示给别人看"></label>' +
        '</div>' +
        '<div class="form-row">' +
          '<label class="field"><span>密码（至少 6 位）</span><input class="input" type="password" name="password" required minlength="6" value="123456"></label>' +
          '<label class="field"><span>头像</span><select class="input" name="avatar">' + avatars.map((a) => '<option value="' + a + '">' + a + '</option>').join('') + '</select></label>' +
        '</div>' +
        '<div class="form-err"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">注册并登录</button>' +
      '</form>';

    U.openModal(
      '<div class="modal-head"><h3>' + (isReg ? '注册干货铺' : '登录干货铺') + '</h3><button class="icon-btn" type="button" data-action="close-modal">✕</button></div>' +
      '<div class="auth-switch">' +
        '<button type="button" class="link-btn ' + (!isReg ? 'active' : '') + '" data-action="switch-auth" data-mode="login">登录</button>' +
        '<span class="muted">/</span>' +
        '<button type="button" class="link-btn ' + (isReg ? 'active' : '') + '" data-action="switch-auth" data-mode="register">注册</button>' +
      '</div>' +
      (isReg ? regForm : loginForm) +
      '<div class="demo-accounts"><div class="muted small">演示账号（密码均为 <code>123456</code>，点击卡片直接登录）：</div>' +
        '<div class="demo-grid">' + demos.map((d) => '<button type="button" class="demo-account" data-action="demo-login" data-username="' + d[0] + '"><span class="demo-avatar">' + d[2] + '</span><span><strong>' + U.esc(d[1]) + '</strong><br><small class="muted">' + d[3] + ' · ' + d[0] + '</small></span></button>').join('') + '</div>' +
      '</div>'
    );
  }

  function openReportModal(type, targetId) {
    U.openModal(
      '<div class="modal-head"><h3>' + (type === 'article' ? '举报文章' : '举报评论') + '</h3><button class="icon-btn" type="button" data-action="close-modal">✕</button></div>' +
      '<form data-form="report" class="stack">' +
        '<input type="hidden" name="targetType" value="' + type + '"><input type="hidden" name="targetId" value="' + targetId + '">' +
        '<label class="field"><span>举报原因（必填）</span><select class="input" name="reason" required>' + S.REPORT_REASONS.map((r) => '<option value="' + r + '">' + r + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>补充说明（选填）</span><textarea class="input" name="detail" rows="3" maxlength="200" placeholder="请描述具体问题，便于审核员判断"></textarea></label>' +
        '<div class="form-err"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">提交举报</button>' +
      '</form>'
    );
  }

  function openAppealModal(articleId) {
    const art = S.getArticle(articleId);
    U.openModal(
      '<div class="modal-head"><h3>文章申诉</h3><button class="icon-btn" type="button" data-action="close-modal">✕</button></div>' +
      '<p class="muted small">文章《' + U.esc(art ? art.title : '') + '》' + (art && art.offlinedReason ? '下架原因：' + U.esc(art.offlinedReason) : '') + '。申诉通过后文章会恢复发布。</p>' +
      '<form data-form="appeal" class="stack">' +
        '<input type="hidden" name="articleId" value="' + articleId + '">' +
        '<label class="field"><span>申诉理由（必填）</span><textarea class="input" name="reason" rows="4" required maxlength="300" placeholder="说明文章为什么应当恢复，例如：个人真实经历分享，不含广告引流"></textarea></label>' +
        '<div class="form-err"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">提交申诉</button>' +
      '</form>'
    );
  }

  function openRejectModal(articleId) {
    U.openModal(
      '<div class="modal-head"><h3>驳回审核</h3><button class="icon-btn" type="button" data-action="close-modal">✕</button></div>' +
      '<form data-form="reject" class="stack">' +
        '<input type="hidden" name="articleId" value="' + articleId + '">' +
        '<label class="field"><span>驳回原因</span><textarea class="input" name="reason" rows="3" required maxlength="200" placeholder="例如：内容包含广告引流信息，请修改后重新提交"></textarea></label>' +
        '<div class="form-err"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">确认驳回</button>' +
      '</form>'
    );
  }

  function openProfileModal() {
    const me = S.currentUser();
    if (!me) return;
    const avatars = ['🙂', '😎', '🐱', '🐶', '🦊', '🐼', '🧑‍🎓', '👩‍💻', '👨‍💻', '🚀', '🌟', '💼'];
    if (!avatars.includes(me.avatar)) avatars.unshift(me.avatar);
    U.openModal(
      '<div class="modal-head"><h3>编辑资料</h3><button class="icon-btn" type="button" data-action="close-modal">✕</button></div>' +
      '<form data-form="profile" class="stack">' +
        '<div class="form-row">' +
          '<label class="field"><span>昵称</span><input class="input" name="nickname" value="' + U.esc(me.nickname) + '" maxlength="16" required></label>' +
          '<label class="field"><span>头像</span><select class="input" name="avatar">' + avatars.map((a) => '<option value="' + a + '" ' + (a === me.avatar ? 'selected' : '') + '>' + a + '</option>').join('') + '</select></label>' +
        '</div>' +
        '<label class="field"><span>简介（最多 80 字）</span><textarea class="input" name="bio" rows="3" maxlength="80">' + U.esc(me.bio || '') + '</textarea></label>' +
        '<div class="form-err"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">保存资料</button>' +
      '</form>'
    );
  }

  function openAnomalyAppealModal(anomalyId) {
    U.openModal(
      '<div class="modal-head"><h3>模拟作者申诉</h3><button class="icon-btn" type="button" data-action="close-modal">✕</button></div>' +
      '<p class="muted small">以文章作者身份对异常扣分发起申诉。运营在风控中心通过申诉后，会恢复被扣回的计数与干货值。</p>' +
      '<form data-form="anomaly-appeal" class="stack">' +
        '<input type="hidden" name="anomalyId" value="' + anomalyId + '">' +
        '<label class="field"><span>申诉理由</span><textarea class="input" name="reason" rows="3" required maxlength="200">操作记录显示为正常用户互动，属于误判，申请恢复干货值。</textarea></label>' +
        '<div class="form-err"></div>' +
        '<button class="btn btn-primary btn-block" type="submit">提交申诉</button>' +
      '</form>'
    );
  }

  // ---------- 点击事件 ----------
  document.addEventListener('click', (e) => {
    if (e.target.classList && e.target.classList.contains('modal-mask')) { U.closeModal(); return; }

    const el = e.target.closest('[data-action]');
    if (!el) {
      if (!e.target.closest('.user-menu')) document.querySelectorAll('.menu-panel.open').forEach((m) => m.classList.remove('open'));
      return;
    }
    const action = el.dataset.action;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };

    switch (action) {
      case 'toggle-menu': {
        e.stopPropagation();
        const panel = el.parentElement.querySelector('.menu-panel');
        if (panel) panel.classList.toggle('open');
        return;
      }
      case 'open-login': stop(); openLoginModal('login'); return;
      case 'open-register': stop(); openLoginModal('register'); return;
      case 'switch-auth': stop(); openLoginModal(el.dataset.mode); return;
      case 'close-modal': stop(); U.closeModal(); return;
      case 'demo-login': {
        stop();
        const r = S.login(el.dataset.username, '123456');
        if (r.ok) { U.closeModal(); rerender(); U.toast('已登录为 ' + r.user.nickname + '（' + S.roleName(r.user.role) + '）'); }
        else U.toast(r.msg || '登录失败', 'error');
        return;
      }
      case 'logout': {
        stop();
        S.logout();
        U.toast('已退出登录');
        if (location.hash === '#/home/recommend') render(); else location.hash = '#/home/recommend';
        return;
      }
      case 'new-article': {
        stop();
        if (!S.currentUser()) {
          S.logAuthFail('进入写文章页', { method: 'GET', path: '/editor' });
          U.toast('请先登录后再写文章', 'warn');
          openLoginModal('login');
          return;
        }
        if (location.hash === '#/editor') { render(); } else location.hash = '#/editor';
        return;
      }
      case 'require-login': {
        stop();
        S.authCheck('未登录执行' + (el.dataset.label || '操作'), { method: el.dataset.method || 'POST', path: el.dataset.path || location.hash });
        U.toast('请先登录后再操作', 'warn');
        openLoginModal('login');
        return;
      }
      case 'like': {
        stop();
        const r = S.toggleLike(el.dataset.id);
        if (r.ok) rerender();
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'collect': {
        stop();
        const r = S.toggleCollect(el.dataset.id);
        if (r.ok) rerender();
        else if (r.needLogin) { U.toast('请先登录后收藏', 'warn'); openLoginModal('login'); }
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'follow': {
        stop();
        const r = S.toggleFollow(el.dataset.id);
        if (r.ok) { rerender(); U.toast(r.following ? '已关注' : '已取消关注'); }
        else if (r.needLogin) { U.toast('请先登录后关注', 'warn'); openLoginModal('login'); }
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'report-article':
      case 'report-comment': {
        stop();
        const type = action === 'report-article' ? 'article' : 'comment';
        const id = el.dataset.id;
        if (!S.currentUser()) {
          S.authCheck(type === 'article' ? '举报文章' : '举报评论', { method: 'POST', path: '/api/' + (type === 'article' ? 'articles/' + id + '/report' : 'comments/' + id + '/report') });
          U.toast('请先登录后举报', 'warn');
          openLoginModal('login');
          return;
        }
        openReportModal(type, id);
        return;
      }
      case 'set-reply': {
        stop();
        const cid = el.dataset.id;
        const c = S.getComment(cid);
        if (!c) return;
        W.replyTarget = { articleId: c.articleId, commentId: cid, nickname: el.dataset.nick };
        rerender();
        setTimeout(() => { const box = document.getElementById('comments'); if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
        return;
      }
      case 'cancel-reply': stop(); W.replyTarget = null; rerender(); return;
      case 'delete-comment': {
        stop();
        if (!confirm('确认删除这条评论？')) return;
        const r = S.deleteComment(el.dataset.id);
        if (r.ok) { rerender(); U.toast('评论已删除'); }
        else if (r.needLogin) openLoginModal('login');
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'appeal-article': {
        stop();
        if (!S.currentUser()) {
          S.authCheck('文章申诉', { method: 'POST', path: '/api/articles/' + el.dataset.id + '/appeal' });
          openLoginModal('login');
          return;
        }
        openAppealModal(el.dataset.id);
        return;
      }
      case 'edit-profile': stop(); openProfileModal(); return;
      case 'toggle-tag': stop(); toggleEditorTag(el.dataset.tag); return;
      case 'md-insert': stop(); handleMdInsert(el.dataset.md); return;
      case 'md-upload': {
        stop();
        const fi = document.getElementById('editor-image-input');
        if (fi) fi.click();
        return;
      }
      case 'save-draft': stop(); saveEditorDraft(); return;
      case 'delete-article': {
        stop();
        if (!confirm('确认删除这篇文章？删除后不可恢复。')) return;
        const r = S.deleteArticle(el.dataset.id);
        if (r.ok) {
          W.editor = null;
          U.toast('文章已删除');
          if (location.hash === '#/home/mine') render(); else location.hash = '#/home/mine';
        } else U.toast(errMsg(r), 'error');
        return;
      }
      case 'review-approve': {
        stop();
        const r = S.reviewApprove(el.dataset.id);
        if (r.ok) { U.toast('已通过审核'); rerender(); }
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'review-reject': stop(); openRejectModal(el.dataset.id); return;
      case 'resolve-report': {
        stop();
        const upheld = el.dataset.upheld === '1';
        const r = S.resolveReport(el.dataset.id, upheld);
        if (r.ok) { U.toast(upheld ? '举报成立，内容已处理' : '已驳回举报'); rerender(); }
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'toggle-user': {
        stop();
        const r = S.toggleUserStatus(el.dataset.id);
        if (r.ok) { U.toast(r.status === 'banned' ? '账号已封禁' : '账号已解封'); rerender(); }
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'remove-sensitive': {
        stop();
        const r = S.removeSensitiveWord(el.dataset.word);
        if (r.ok) { U.toast('敏感词已删除'); rerender(); }
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'sim-brush':
      case 'sim-repeat':
      case 'sim-fake-read': {
        stop();
        const sel = document.getElementById('sim-article');
        const aid = sel ? sel.value : '';
        if (!aid) { U.toast('请先选择目标文章', 'warn'); return; }
        W.simArticleId = aid;
        const fn = action === 'sim-brush' ? S.simulateBrush : action === 'sim-repeat' ? S.simulateRepeatComment : S.simulateFakeRead;
        const r = fn(aid);
        if (r.ok) {
          const an = r.anomaly;
          U.toast('识别异常互动：干货值 ' + an.scoreInflated + ' → ' + an.scoreAfter + '，已扣回 ' + an.deducted + ' 分', 'warn');
          rerender();
        } else U.toast(errMsg(r, '未触发处置'), 'warn');
        return;
      }
      case 'appeal-anomaly': stop(); openAnomalyAppealModal(el.dataset.id); return;
      case 'resolve-appeal': {
        stop();
        const approve = el.dataset.approve === '1';
        const r = S.resolvePenaltyAppeal(el.dataset.id, approve, '');
        if (r.ok) { U.toast(approve ? '申诉通过，已恢复干货值' : '申诉已驳回'); rerender(); }
        else U.toast(errMsg(r), 'error');
        return;
      }
      case 'sim-security': {
        stop();
        const out = S.simulateSecurity(el.dataset.scenario);
        if (out) {
          W.lastSecurityResult = out;
          rerender();
          U.toast('模拟请求已发送：HTTP ' + out.status + ' ' + out.statusText, out.status === 401 || out.status === 403 ? 'warn' : '');
        }
        return;
      }
      case 'reset-data': {
        stop();
        if (!confirm('确认重置全部演示数据？将清空本机操作记录并恢复初始内容。')) return;
        S.reset();
        W.editor = null; W.replyTarget = null; W.expandedLogId = null;
        W.logFilter = { type: '', result: '', user: '', keyword: '' };
        W.lastSecurityResult = null; W.simArticleId = '';
        lastRouteKey = '';
        U.toast('演示数据已重置');
        if (location.hash === '#/home/recommend') render(); else location.hash = '#/home/recommend';
        return;
      }
      case 'reset-log-filter': {
        stop();
        W.logFilter = { type: '', result: '', user: '', keyword: '' };
        W.expandedLogId = null;
        rerender();
        return;
      }
      case 'toggle-log': {
        stop();
        W.expandedLogId = W.expandedLogId === el.dataset.id ? null : el.dataset.id;
        rerender();
        return;
      }
      case 'open-notification': {
        stop();
        S.markRead(el.dataset.id);
        const link = el.dataset.link;
        if (link) { if (location.hash === link) render(); else location.hash = link; }
        else rerender();
        return;
      }
      case 'mark-all-read': stop(); S.markAllRead(); rerender(); U.toast('已全部标为已读'); return;
      case 'search-suggest': {
        stop();
        const box = document.getElementById('search-suggest');
        if (box) box.hidden = true;
        const target = '#/search?q=' + encodeURIComponent(el.dataset.q);
        if (location.hash === target) render(); else location.hash = target;
        return;
      }
      case 'scroll-to': {
        stop();
        const target = document.getElementById(el.dataset.target);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      default:
        return;
    }
  });

  // ---------- 表单提交 ----------
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    const kind = form.dataset.form;
    const fd = new FormData(form);

    if (kind === 'search') {
      const q = String(fd.get('q') || '').trim();
      if (!q) { U.toast('请输入搜索关键词', 'warn'); return; }
      const box = document.getElementById('search-suggest');
      if (box) box.hidden = true;
      const target = '#/search?q=' + encodeURIComponent(q);
      if (location.hash === target) render(); else location.hash = target;
      return;
    }
    if (kind === 'login') {
      const r = S.login(fd.get('username'), fd.get('password'));
      if (!r.ok) { showModalError(r.msg); return; }
      U.closeModal(); rerender(); U.toast('欢迎回来，' + r.user.nickname);
      return;
    }
    if (kind === 'register') {
      const r = S.register({ username: fd.get('username'), nickname: fd.get('nickname'), password: fd.get('password'), avatar: fd.get('avatar') });
      if (!r.ok) { showModalError(r.msg); return; }
      U.closeModal(); rerender(); U.toast('注册成功，已自动登录');
      return;
    }
    if (kind === 'comment') {
      const articleId = form.dataset.article;
      const content = String(fd.get('content') || '').trim();
      if (!content) { U.toast('评论内容不能为空', 'warn'); return; }
      const rt = W.replyTarget && W.replyTarget.articleId === articleId ? S.getComment(W.replyTarget.commentId) : null;
      const r = S.addComment(articleId, content, rt || null);
      if (r.ok) { W.replyTarget = null; rerender(); U.toast(rt ? '回复已发布' : '评论已发布'); }
      else if (r.needLogin) openLoginModal('login');
      else U.toast(errMsg(r), 'error');
      return;
    }
    if (kind === 'report') {
      const r = S.reportTarget(fd.get('targetType'), fd.get('targetId'), fd.get('reason'), fd.get('detail'));
      if (r.ok) { U.closeModal(); rerender(); U.toast('举报已提交，审核员会尽快处理'); }
      else if (r.needLogin) { U.closeModal(); openLoginModal('login'); }
      else U.toast(errMsg(r), 'error');
      return;
    }
    if (kind === 'appeal') {
      const r = S.appealArticle(fd.get('articleId'), fd.get('reason'));
      if (r.ok) { U.closeModal(); rerender(); U.toast('申诉已提交，等待审核员处理'); }
      else U.toast(errMsg(r), 'error');
      return;
    }
    if (kind === 'reject') {
      const r = S.reviewReject(fd.get('articleId'), fd.get('reason'));
      if (r.ok) { U.closeModal(); rerender(); U.toast('已驳回'); }
      else U.toast(errMsg(r), 'error');
      return;
    }
    if (kind === 'profile') {
      const r = S.updateProfile({ nickname: fd.get('nickname'), avatar: fd.get('avatar'), bio: fd.get('bio') });
      if (r.ok) { U.closeModal(); rerender(); U.toast('资料已更新'); }
      else U.toast(errMsg(r), 'error');
      return;
    }
    if (kind === 'anomaly-appeal') {
      const r = S.appealAnomaly(fd.get('anomalyId'), fd.get('reason'));
      if (r.ok) { U.closeModal(); rerender(); U.toast('申诉已提交，等待运营处理'); }
      else U.toast(errMsg(r), 'error');
      return;
    }
    if (kind === 'editor') { submitEditor(); return; }
    if (kind === 'dry-weights') {
      const weights = {};
      ['read', 'stay', 'collect', 'like', 'comment', 'author', 'report', 'decay'].forEach((k) => { weights[k] = fd.get(k); });
      const r = S.saveDryWeights(weights);
      if (r.ok) { U.toast('权重已保存，干货值与推荐已实时重算'); rerender(); }
      else { U.toast(errMsg(r), 'error'); if (r.reason) rerender(); }
      return;
    }
    if (kind === 'recommend-mode') {
      const r = S.saveRecommendMode(fd.get('mode'));
      if (r.ok) { U.toast('推荐规则已保存'); rerender(); }
      else { U.toast(errMsg(r), 'error'); if (r.reason) rerender(); }
      return;
    }
    if (kind === 'add-sensitive') {
      const r = S.addSensitiveWord(fd.get('word'));
      if (r.ok) { U.toast('敏感词已添加'); rerender(); }
      else U.toast(errMsg(r), 'error');
      return;
    }
    if (kind === 'spam-rules') {
      const rules = S.getState().config.antiSpamRules.map((r) => ({
        id: r.id,
        enabled: form.elements['enabled_' + r.id].checked,
        threshold: form.elements['threshold_' + r.id].value,
      }));
      const r = S.saveAntiSpamRules(rules);
      if (r.ok) { U.toast('规则配置已保存'); rerender(); }
      else { U.toast(errMsg(r), 'error'); if (r.reason) rerender(); }
      return;
    }
    if (kind === 'log-filter') {
      W.logFilter = {
        type: fd.get('type') || '',
        result: fd.get('result') || '',
        user: String(fd.get('user') || '').trim(),
        keyword: String(fd.get('keyword') || '').trim(),
      };
      W.expandedLogId = null;
      rerender();
      return;
    }
  });

  // ---------- 下拉变更 ----------
  document.addEventListener('change', (e) => {
    if (e.target.id === 'sim-article') { W.simArticleId = e.target.value; return; }
    const el = e.target.closest('[data-change-action]');
    if (!el) return;
    if (el.dataset.changeAction === 'change-role') {
      const r = S.changeRole(el.dataset.id, el.value);
      if (r.ok) { U.toast('角色已修改'); rerender(); }
      else { U.toast(errMsg(r), 'error'); rerender(); }
    }
  });

  // ---------- 启动 ----------
  window.addEventListener('hashchange', () => {
    W.replyTarget = null;
    W.editor = null;
    render();
  });

  if (!location.hash) history.replaceState(null, '', '#/home/recommend');
  render();

  // 供调试使用
  GHP.app = { render, rerender, parseRoute };
})();
