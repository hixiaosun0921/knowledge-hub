// 干货铺原型 - 本地数据仓库与业务逻辑（用 localStorage 模拟后端接口）
(function () {
  const GHP = (window.GHP = window.GHP || {});
  const KEY = 'ghp_prototype_state_v2';
  const DAY = 24 * 60 * 60 * 1000;
  const MIN = 60 * 1000;

  const ROLE_NAMES = { user: '普通用户', auditor: '审核员', operator: '运营', admin: '管理员', guest: '游客' };
  const STATUS_NAMES = {
    draft: '草稿', pending: '审核中', published: '已发布', offline: '已下架',
    appealing: '申诉中', deleted: '已删除',
  };
  const TAG_PINYIN = {
    '考研': 'kaoyan', '数学': 'shuxue', '经验': 'jingyan', '技术': 'jishu', 'java': 'java',
    '面试': 'mianshi', '求职': 'qiuzhi', '副业': 'fuye', '生活': 'shenghuo', '英语': 'yingyu',
    '学习': 'xuexi', '前端': 'qianduan', '后端': 'houduan',
  };
  // 同义词与拼音对照表（用于搜索演示）
  const SYNONYMS = {
    kaoyan: ['考研', '研究生考试'],
    '考研': ['研究生考试', 'kaoyan'],
    '研究生考试': ['考研', 'kaoyan'],
    qiuzhi: ['求职', '找工作'],
    '求职': ['找工作', 'qiuzhi'],
    fuye: ['副业', '兼职'],
    '副业': ['兼职', 'fuye'],
    java: ['后端', 'jvm'],
    houduan: ['后端', 'java'],
    xuexi: ['学习'],
    '学习': ['xuexi'],
    mianshi: ['面试'],
    '面试': ['mianshi'],
    shenghuo: ['生活'],
    '生活': ['shenghuo'],
  };
  const HOT_WORDS = ['考研', '研究生考试', 'kaoyan', 'Java', '求职', '副业', '学习'];

  let state = null;

  // ---------- 基础存取 ----------
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 2) return parsed;
      }
    } catch (e) { /* 忽略损坏数据，重新生成种子 */ }
    return GHP.createSeed();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { console.warn('localStorage 写入失败（可能超出配额）', e); }
  }
  function init() { if (!state) { state = load(); save(); } }
  function nextId(prefix) { state.seq += 1; return prefix + '_' + state.seq; }
  function clone(obj) { return obj == null ? null : JSON.parse(JSON.stringify(obj)); }
  function round1(n) { return Math.round(n * 10) / 10; }
  function shortUA() {
    if (typeof navigator === 'undefined') return '原型';
    const ua = navigator.userAgent || '';
    const os = /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'macOS' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : 'Unknown';
    const br = /Edg\//i.test(ua) ? 'Edge' : /Chrome\//i.test(ua) ? 'Chrome' : /Firefox\//i.test(ua) ? 'Firefox' : /Safari\//i.test(ua) ? 'Safari' : 'Browser';
    return br + ' / ' + os;
  }

  // ---------- 别名读取 ----------
  function getUser(id) { return state.users.find((u) => u.id === id) || null; }
  function getArticle(id) { return state.articles.find((a) => a.id === id) || null; }
  function getComment(id) { return state.comments.find((c) => c.id === id) || null; }
  function currentUser() { return state.currentUserId ? getUser(state.currentUserId) : null; }
  function roleName(role) { return ROLE_NAMES[role] || role; }
  function statusName(s) { return STATUS_NAMES[s] || s; }

  function actorOf(asUser) {
    if (asUser) return asUser;
    const u = currentUser();
    if (u) return { id: u.id, name: u.nickname, role: u.role, ip: u.ip || '10.24.1.99' };
    return { id: 'guest', name: '游客', role: 'guest', ip: '10.24.1.99' };
  }

  // 统一操作日志：所有用户操作（成功 / 失败）都走这里
  function log(entry) {
    const actor = actorOf(entry.asUser);
    const rec = {
      id: nextId('log'),
      ts: Date.now(),
      userId: actor.id,
      userName: actor.name,
      role: actor.role,
      type: entry.type || '其他',
      action: entry.action || '',
      target: entry.target || '',
      method: entry.method || '',
      path: entry.path || '',
      ip: actor.ip || '10.24.1.99',
      ua: shortUA(),
      result: entry.result || 'success',
      detail: entry.detail || '',
      before: entry.before === undefined ? null : clone(entry.before),
      after: entry.after === undefined ? null : clone(entry.after),
    };
    state.logs.push(rec);
    // 日志只追加、只保留最近 2000 条；业务接口没有修改或删除日志的入口
    if (state.logs.length > 2000) state.logs.splice(0, state.logs.length - 2000);
    save();
    return rec;
  }

  // ---------- 登录 / 注册 / 资料 ----------
  function mergeGuestLikes(user) {
    const ids = state.guestLikes || [];
    if (!ids.length) return;
    let merged = 0;
    ids.forEach((aid) => {
      const art = getArticle(aid);
      if (!art) return;
      if (!art.likedBy.includes(user.id)) {
        // 游客时已经计过赞数，登录继承时不重复加计数
        art.likedBy.push(user.id);
        merged += 1;
      }
    });
    state.guestLikes = [];
    if (merged > 0) {
      log({ type: '互动', action: '继承游客点赞', target: '共 ' + merged + ' 篇文章', method: 'POST', path: '/api/auth/merge-guest-likes', detail: '登录前点赞已继承到账号 ' + user.username });
    }
  }

  function login(username, password) {
    init();
    const uname = String(username || '').trim();
    const user = state.users.find((u) => u.username.toLowerCase() === uname.toLowerCase());
    if (!user || user.password !== password) {
      log({ type: '登录', action: '登录', target: uname || '(空)', method: 'POST', path: '/api/auth/login', result: 'fail', detail: '账号或密码错误，登录失败' });
      return { ok: false, msg: '账号或密码错误' };
    }
    if (user.status !== 'active') {
      log({ type: '登录', action: '登录', target: user.nickname, method: 'POST', path: '/api/auth/login', result: 'fail', asUser: { id: user.id, name: user.nickname, role: user.role, ip: user.ip }, detail: '账号已被封禁，拒绝登录' });
      return { ok: false, msg: '账号已被封禁，请联系管理员' };
    }
    state.currentUserId = user.id;
    log({ type: '登录', action: '登录', target: user.nickname, method: 'POST', path: '/api/auth/login', detail: '登录成功' });
    mergeGuestLikes(user);
    save();
    return { ok: true, user };
  }

  function logout() {
    init();
    const u = currentUser();
    if (u) {
      log({ type: '登录', action: '退出登录', target: u.nickname, method: 'POST', path: '/api/auth/logout', detail: '主动退出，登录态失效' });
    }
    state.currentUserId = null;
    save();
  }

  function register(payload) {
    init();
    const username = String(payload.username || '').trim();
    const nickname = String(payload.nickname || '').trim();
    const password = String(payload.password || '');
    const avatar = payload.avatar || '🙂';
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) return { ok: false, msg: '账号需为 3–16 位字母、数字或下划线' };
    if (!nickname || nickname.length > 16) return { ok: false, msg: '昵称需为 1–16 个字符' };
    if (password.length < 6) return { ok: false, msg: '密码至少 6 位' };
    if (state.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      log({ type: '注册', action: '注册', target: username, method: 'POST', path: '/api/auth/register', result: 'fail', detail: '账号已存在' });
      return { ok: false, msg: '该账号已被注册' };
    }
    const id = nextId('u');
    const ipSuffix = 20 + (state.users.length % 60);
    const user = {
      id, username, password, nickname, avatar, role: 'user', bio: '这个人很懒，还没有写简介。',
      joinedAt: Date.now(), status: 'active', authorHistory: 50, ip: '10.24.2.' + ipSuffix,
    };
    state.users.push(user);
    state.currentUserId = id;
    log({ type: '注册', action: '注册', target: nickname + '（' + username + '）', method: 'POST', path: '/api/auth/register', detail: '注册成功并自动登录', after: { userId: id, username, nickname, role: 'user' } });
    mergeGuestLikes(user);
    save();
    return { ok: true, user };
  }

  function updateProfile(payload) {
    init();
    const u = currentUser();
    if (!u) { logAuthFail('修改个人资料', { method: 'PUT', path: '/api/users/me' }); return { ok: false, needLogin: true }; }
    const before = { nickname: u.nickname, avatar: u.avatar, bio: u.bio };
    if (payload.nickname !== undefined) {
      const nick = String(payload.nickname).trim();
      if (!nick || nick.length > 16) return { ok: false, msg: '昵称需为 1–16 个字符' };
      u.nickname = nick;
    }
    if (payload.avatar !== undefined) u.avatar = payload.avatar || u.avatar;
    if (payload.bio !== undefined) u.bio = String(payload.bio).trim().slice(0, 80);
    log({ type: '账号', action: '修改个人资料', target: u.nickname, method: 'PUT', path: '/api/users/me', before, after: { nickname: u.nickname, avatar: u.avatar, bio: u.bio } });
    save();
    return { ok: true };
  }

  // ---------- 权限校验（401 / 403） ----------
  function logAuthFail(action, meta) {
    const u = currentUser();
    log({
      type: '安全',
      action: action + '（未登录被拒绝）',
      target: (meta && meta.target) || action,
      method: (meta && meta.method) || 'POST',
      path: (meta && meta.path) || '/api/xxx',
      result: 'fail',
      detail: u && u.status !== 'active' ? '401 未认证：账号已被封禁' : '401 未认证：未登录或令牌无效，已拦截且数据未变更',
    });
  }

  function authCheck(action, meta) {
    const u = currentUser();
    if (u && u.status === 'active') return { ok: true, user: u };
    logAuthFail(action, meta);
    return { ok: false, needLogin: true };
  }

  // 后台接口角色校验：未登录 401，已登录但角色不符 403
  function roleCheck(roles, action, meta) {
    const u = currentUser();
    if (!u) {
      logAuthFail(action, meta);
      return { ok: false, reason: 'need_login', needLogin: true };
    }
    if (u.status !== 'active') {
      logAuthFail(action, meta);
      return { ok: false, reason: 'need_login', needLogin: true };
    }
    if (!roles.includes(u.role)) {
      log({
        type: '安全',
        action: action + '（越权被拒绝）',
        target: (meta && meta.target) || action,
        method: (meta && meta.method) || 'POST',
        path: (meta && meta.path) || '/api/admin/xxx',
        result: 'fail',
        detail: '403 权限不足：需要 ' + roles.map(roleName).join(' / ') + ' 角色，当前角色为 ' + roleName(u.role),
      });
      return { ok: false, reason: 'forbidden' };
    }
    return { ok: true, user: u };
  }

  // ---------- 干货值计算 ----------
  function dryBreakdown(article) {
    const w = state.config.dryWeights;
    const author = getUser(article.authorId);
    const s = article.stats || { views: 0, likeCount: 0, collectCount: 0, commentCount: 0 };
    const effRead = (s.views || 0) * (article.completeRate || 0);
    const read = Number(w.read || 0) * Math.log10(1 + effRead);
    const stay = Number(w.stay || 0) * ((article.avgStay || 0) / 60);
    const collect = Number(w.collect || 0) * (s.collectCount || 0) * 0.1;
    const like = Number(w.like || 0) * (s.likeCount || 0) * 0.05;
    const comment = Number(w.comment || 0) * (s.commentCount || 0) * 0.2;
    const authorScore = Number(w.author || 0) * ((author ? author.authorHistory : 50) || 50) * 0.1;
    const reportPenalty = Number(w.report || 0) * (article.penalty || 0);
    const days = Math.max(0, (Date.now() - (article.publishedAt || article.createdAt || Date.now())) / DAY);
    const decay = 1 / (1 + Number(w.decay || 0) * days);
    const total = Math.max(0, (read + stay + collect + like + comment + authorScore - reportPenalty) * decay);
    return {
      total: round1(total), read: round1(read), stay: round1(stay), collect: round1(collect),
      like: round1(like), comment: round1(comment), author: round1(authorScore),
      reportPenalty: round1(reportPenalty), decay: Math.round(decay * 100) / 100, days: Math.round(days * 10) / 10,
      effRead: Math.round(effRead),
    };
  }
  function dryScore(article) { return dryBreakdown(article).total; }

  // ---------- 文章可见性 / 列表 ----------
  // 规则：已发布（含编辑重审中，旧版继续可见）所有人可见；草稿/审核中/下架/申诉中仅作者本人与后台可见
  function isPublic(article) { return article.status === 'published'; }
  function isAuthor(article, userId) { return !!userId && article.authorId === userId; }

  function sortedPublished(list) {
    const mode = state.config.recommend.mode;
    const arr = list.slice();
    if (mode === 'newest') {
      arr.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
    } else if (mode === 'balanced') {
      const bonus = (a) => {
        const days = Math.max(0, (Date.now() - (a.publishedAt || Date.now())) / DAY);
        return dryScore(a) + Math.max(0, 20 - days * 2);
      };
      arr.sort((a, b) => bonus(b) - bonus(a));
    } else {
      arr.sort((a, b) => dryScore(b) - dryScore(a));
    }
    return arr;
  }

  function recommendedArticles() {
    init();
    return sortedPublished(state.articles.filter(isPublic));
  }

  function followFeed() {
    init();
    const u = currentUser();
    if (!u) return [];
    const ids = new Set(state.follows.filter((f) => f.followerId === u.id).map((f) => f.targetId));
    return sortedPublished(state.articles.filter((a) => isPublic(a) && ids.has(a.authorId)));
  }

  function userArticles(userId, includeAll) {
    init();
    const arr = state.articles.filter((a) => a.authorId === userId && a.status !== 'deleted');
    const me = currentUser();
    const all = includeAll && me && me.id === userId;
    return arr
      .filter((a) => all || isPublic(a))
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  }

  function articleComments(articleId) {
    init();
    return state.comments
      .filter((c) => c.articleId === articleId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  // ---------- 游客 / 登录用户互动 ----------
  function toggleLike(articleId) {
    init();
    const article = getArticle(articleId);
    if (!article) return { ok: false, msg: '文章不存在' };
    if (!isPublic(article)) return { ok: false, msg: '该文章暂不可互动' };
    const u = currentUser();
    if (!u) {
      // 游客可以点赞，点赞数记录在本地，登录后继承到账号
      const idx = state.guestLikes.indexOf(articleId);
      if (idx >= 0) {
        state.guestLikes.splice(idx, 1);
        article.stats.likeCount = Math.max(0, article.stats.likeCount - 1);
        log({ type: '互动', action: '取消点赞（游客）', target: '文章《' + article.title + '》', method: 'POST', path: '/api/articles/' + articleId + '/like', detail: '游客取消点赞' });
        save();
        return { ok: true, liked: false, count: article.stats.likeCount };
      }
      state.guestLikes.push(articleId);
      article.stats.likeCount += 1;
      log({ type: '互动', action: '点赞文章（游客）', target: '文章《' + article.title + '》', method: 'POST', path: '/api/articles/' + articleId + '/like', detail: '游客点赞，登录后继承到账号' });
      save();
      return { ok: true, liked: true, count: article.stats.likeCount };
    }
    if (u.status !== 'active') { logAuthFail('点赞文章', { target: '文章《' + article.title + '》', method: 'POST', path: '/api/articles/' + articleId + '/like' }); return { ok: false, needLogin: true }; }
    const idx = article.likedBy.indexOf(u.id);
    if (idx >= 0) {
      article.likedBy.splice(idx, 1);
      article.stats.likeCount = Math.max(0, article.stats.likeCount - 1);
      log({ type: '互动', action: '取消点赞', target: '文章《' + article.title + '》', method: 'POST', path: '/api/articles/' + articleId + '/like', detail: '用户取消点赞' });
      save();
      return { ok: true, liked: false, count: article.stats.likeCount };
    }
    article.likedBy.push(u.id);
    article.stats.likeCount += 1;
    notify(article.authorId, 'like', u.nickname + ' 赞了你的文章《' + article.title + '》', '#/article/' + article.id, u.id);
    log({ type: '互动', action: '点赞文章', target: '文章《' + article.title + '》', method: 'POST', path: '/api/articles/' + articleId + '/like', detail: '点赞成功' });
    save();
    return { ok: true, liked: true, count: article.stats.likeCount };
  }

  function toggleCollect(articleId) {
    init();
    const article = getArticle(articleId);
    if (!article) return { ok: false, msg: '文章不存在' };
    const meta = { target: '文章《' + article.title + '》', method: 'POST', path: '/api/articles/' + articleId + '/collect' };
    const auth = authCheck('收藏文章', meta);
    if (!auth.ok) return { ok: false, needLogin: true };
    if (!isPublic(article)) return { ok: false, msg: '该文章暂不可收藏' };
    const u = auth.user;
    const idx = article.collectedBy.indexOf(u.id);
    if (idx >= 0) {
      article.collectedBy.splice(idx, 1);
      article.stats.collectCount = Math.max(0, article.stats.collectCount - 1);
      log({ type: '互动', action: '取消收藏', target: meta.target, method: 'POST', path: meta.path, detail: '用户取消收藏' });
      save();
      return { ok: true, collected: false, count: article.stats.collectCount };
    }
    article.collectedBy.push(u.id);
    article.stats.collectCount += 1;
    notify(article.authorId, 'collect', u.nickname + ' 收藏了你的文章《' + article.title + '》', '#/article/' + article.id, u.id);
    log({ type: '互动', action: '收藏文章', target: meta.target, method: 'POST', path: meta.path, detail: '收藏成功' });
    save();
    return { ok: true, collected: true, count: article.stats.collectCount };
  }

  function notify(userId, type, text, link, fromUserId) {
    if (!userId) return;
    if (fromUserId && fromUserId === userId) return; // 不给自己发通知
    state.notifications.unshift({ id: nextId('n'), userId, type, text, link: link || '', read: false, createdAt: Date.now() });
  }

  // 添加评论 / 回复。replyTo 为被回复的评论对象（可选）
  function addComment(articleId, content, replyTo) {
    init();
    const article = getArticle(articleId);
    if (!article) return { ok: false, msg: '文章不存在' };
    const text = String(content || '').trim();
    const meta = { target: '文章《' + article.title + '》', method: 'POST', path: '/api/articles/' + articleId + '/comments' };
    const auth = authCheck(replyTo ? '回复评论' : '发表评论', meta);
    if (!auth.ok) return { ok: false, needLogin: true };
    if (!isPublic(article)) return { ok: false, msg: '该文章暂不可评论' };
    if (!text) return { ok: false, msg: '评论内容不能为空' };
    if (text.length > 500) return { ok: false, msg: '评论最多 500 字' };
    const u = auth.user;
    const parentId = replyTo ? (replyTo.parentId || replyTo.id) : null;
    const comment = {
      id: nextId('c'), articleId, userId: u.id, parentId,
      replyToNickname: replyTo ? (getUser(replyTo.userId) || {}).nickname || '' : '',
      content: text, createdAt: Date.now(), deleted: false,
    };
    state.comments.push(comment);
    article.stats.commentCount = (article.stats.commentCount || 0) + 1;

    // 通知：被评论 / 被回复 / 被 @
    if (replyTo) {
      notify(replyTo.userId, 'reply', u.nickname + ' 回复了你的评论：' + text.slice(0, 40), '#/article/' + articleId, u.id);
      if (article.authorId !== replyTo.userId) {
        notify(article.authorId, 'comment', u.nickname + ' 评论了你的文章《' + article.title + '》：' + text.slice(0, 40), '#/article/' + articleId, u.id);
      }
    } else {
      notify(article.authorId, 'comment', u.nickname + ' 评论了你的文章《' + article.title + '》：' + text.slice(0, 40), '#/article/' + articleId, u.id);
    }
    // 解析 @昵称
    const mentionNames = [];
    const re = /@([^\s@，。,.!?！？:：]+)/g;
    let m;
    while ((m = re.exec(text))) mentionNames.push(m[1]);
    mentionNames.forEach((name) => {
      const target = state.users.find((x) => x.nickname === name);
      if (target && target.id !== u.id) {
        notify(target.id, 'mention', u.nickname + ' 在评论中 @了你：' + text.slice(0, 40), '#/article/' + articleId, u.id);
      }
    });
    log({
      type: '互动',
      action: replyTo ? '回复评论' : '评论文章',
      target: (replyTo ? '评论 ' + replyTo.id + '（' : '文章《') + (replyTo ? article.title + '》）' : article.title + '》'),
      method: 'POST', path: meta.path,
      detail: (replyTo ? '回复 ' + comment.replyToNickname + '：' : '评论内容：') + text.slice(0, 120),
    });
    save();
    return { ok: true, comment };
  }

  function deleteComment(commentId) {
    init();
    const c = getComment(commentId);
    if (!c) return { ok: false };
    const u = currentUser();
    if (!u) { logAuthFail('删除评论', { method: 'DELETE', path: '/api/comments/' + commentId }); return { ok: false, needLogin: true }; }
    if (c.userId !== u.id && u.role !== 'admin' && u.role !== 'auditor') {
      log({ type: '安全', action: '删除他人评论（越权被拒绝）', target: '评论 ' + commentId, method: 'DELETE', path: '/api/comments/' + commentId, result: 'fail', detail: '403 越权：只能删除自己的评论' });
      return { ok: false, forbidden: true };
    }
    c.deleted = true;
    log({ type: '互动', action: '删除评论', target: '评论 ' + commentId, method: 'DELETE', path: '/api/comments/' + commentId, before: { deleted: false }, after: { deleted: true } });
    save();
    return { ok: true };
  }

  function toggleFollow(targetUserId) {
    init();
    const target = getUser(targetUserId);
    if (!target) return { ok: false, msg: '用户不存在' };
    const meta = { target: target.nickname, method: 'POST', path: '/api/users/' + targetUserId + '/follow' };
    const auth = authCheck('关注作者', meta);
    if (!auth.ok) return { ok: false, needLogin: true };
    const u = auth.user;
    if (u.id === targetUserId) return { ok: false, msg: '不能关注自己' };
    const idx = state.follows.findIndex((f) => f.followerId === u.id && f.targetId === targetUserId);
    if (idx >= 0) {
      state.follows.splice(idx, 1);
      log({ type: '互动', action: '取消关注', target: target.nickname, method: 'DELETE', path: meta.path, detail: '取消关注成功' });
      save();
      return { ok: true, following: false };
    }
    state.follows.push({ followerId: u.id, targetId: targetUserId });
    notify(targetUserId, 'follow', u.nickname + ' 关注了你', '#/user/' + u.id, u.id);
    log({ type: '互动', action: '关注作者', target: target.nickname, method: 'POST', path: meta.path, detail: '关注成功' });
    save();
    return { ok: true, following: true };
  }

  const REPORT_REASONS = ['垃圾广告', '抄袭侵权', '不实信息', '低俗内容', '人身攻击', '其他'];

  function reportTarget(targetType, targetId, reason, detail) {
    init();
    const meta = { target: (targetType === 'article' ? '文章 ' : '评论 ') + targetId, method: 'POST', path: '/api/' + (targetType === 'article' ? 'articles/' + targetId + '/report' : 'comments/' + targetId + '/report') };
    const auth = authCheck(targetType === 'article' ? '举报文章' : '举报评论', meta);
    if (!auth.ok) return { ok: false, needLogin: true };
    if (!reason) return { ok: false, msg: '请选择举报原因' };
    let title = '';
    if (targetType === 'article') {
      const art = getArticle(targetId);
      if (!art) return { ok: false, msg: '文章不存在' };
      title = art.title;
      art.reportCount = (art.reportCount || 0) + 1;
    } else {
      const c = getComment(targetId);
      if (!c) return { ok: false, msg: '评论不存在' };
      title = c.content.slice(0, 20);
    }
    const report = {
      id: nextId('r'), targetType, targetId, reason, detail: String(detail || '').trim().slice(0, 200),
      reporterId: auth.user.id, createdAt: Date.now(), status: 'pending', result: '', handledBy: null, handledAt: null,
    };
    state.reports.unshift(report);
    log({
      type: '互动', action: targetType === 'article' ? '举报文章' : '举报评论',
      target: (targetType === 'article' ? '文章《' + title + '》' : '评论 ' + targetId + '（' + title + '）'),
      method: 'POST', path: meta.path, detail: '举报原因：' + reason + (detail ? '；补充说明：' + detail : ''),
    });
    save();
    return { ok: true, report };
  }

  // ---------- 创作与发布 ----------
  function detectSensitive(text) {
    const words = state.config.sensitiveWords || [];
    const hits = [];
    const s = String(text || '').toLowerCase();
    words.forEach((w) => { if (w && s.includes(String(w).toLowerCase())) hits.push(w); });
    return hits;
  }

  function pinyinOfTags(tags) {
    const arr = [];
    (tags || []).forEach((t) => {
      const key = String(t).toLowerCase();
      const py = TAG_PINYIN[t] || TAG_PINYIN[key] || TAG_PINYIN[String(t)];
      if (py) arr.push(py);
    });
    return arr;
  }

  function findArticleForEdit(id) {
    const art = getArticle(id);
    if (!art) return { ok: false, msg: '文章不存在' };
    const u = currentUser();
    if (!u) return { ok: false, needLogin: true };
    if (art.authorId !== u.id) {
      log({ type: '安全', action: '编辑他人文章（越权被拒绝）', target: '文章《' + art.title + '》', method: 'PUT', path: '/api/articles/' + id, result: 'fail', detail: '403 越权：文章属于 ' + ((getUser(art.authorId) || {}).nickname || '其他用户') + '，非当前用户' });
      return { ok: false, forbidden: true };
    }
    if (art.status === 'appealing') return { ok: false, msg: '申诉处理中，暂不可编辑' };
    if (art.status === 'deleted') return { ok: false, msg: '已删除的文章不可编辑' };
    return { ok: true, article: art };
  }

  // 保存草稿 / 提交审核（新建或编辑）
  function saveArticle(payload) {
    init();
    const isDraft = !!payload.asDraft;
    const meta = { target: payload.id ? '文章 ' + payload.id : '新文章', method: payload.id ? 'PUT' : 'POST', path: payload.id ? '/api/articles/' + payload.id : '/api/articles' };
    const auth = authCheck(isDraft ? '保存草稿' : '提交文章审核', meta);
    if (!auth.ok) return { ok: false, needLogin: true };
    const u = auth.user;
    const title = String(payload.title || '').trim();
    const content = String(payload.content || '');
    let tags = (payload.tags || []).filter(Boolean);
    if (tags.length > 3) tags = tags.slice(0, 3);

    if (!isDraft) {
      if (!title) return { ok: false, msg: '请填写文章标题' };
      if (!content.trim()) return { ok: false, msg: '请填写文章正文' };
      if (!tags.length) return { ok: false, msg: '发布前请至少选择 1 个标签（最多 3 个）' };
    }

    const hits = detectSensitive(title + '\n' + content + '\n' + tags.join(' '));
    const now = Date.now();

    if (!payload.id) {
      const id = nextId('a');
      const article = {
        id, title: title || '未命名草稿', content, tags, pinyin: pinyinOfTags(tags), authorId: u.id,
        status: isDraft ? 'draft' : 'pending',
        createdAt: now, updatedAt: now, publishedAt: null, submittedAt: isDraft ? null : now,
        stats: { views: 0, likeCount: 0, collectCount: 0, commentCount: 0 },
        completeRate: 0, avgStay: 0, penalty: 0,
        likedBy: [], collectedBy: [], reportCount: 0,
        pendingEdit: null, appealReason: '', appealAt: null, appealHistory: [],
        offlinedAt: null, offlinedReason: '', deletedAt: null,
      };
      state.articles.push(article);
      log({
        type: '文章', action: isDraft ? '新建草稿' : '提交审核', target: '文章《' + article.title + '》',
        method: 'POST', path: '/api/articles',
        detail: (isDraft ? '保存草稿' : '新发布文章进入审核队列') + (hits.length ? '；命中敏感词：' + hits.join('、') : ''),
        before: null, after: { id, status: article.status, tags, sensitiveHits: hits },
      });
      save();
      return { ok: true, id, article, hits };
    }

    const check = findArticleForEdit(payload.id);
    if (!check.ok) return check;
    const art = check.article;

    // 已发布文章编辑：进入编辑重审，原版本在审核期间继续可见
    if (art.status === 'published') {
      if (isDraft) return { ok: false, msg: '已发布文章不支持另存草稿，请直接提交编辑审核' };
      if (!title) return { ok: false, msg: '请填写文章标题' };
      if (!content.trim()) return { ok: false, msg: '请填写文章正文' };
      if (!tags.length) return { ok: false, msg: '发布前请至少选择 1 个标签（最多 3 个）' };
      const before = { pendingEdit: art.pendingEdit };
      art.pendingEdit = { title, content, tags, submittedAt: now };
      if (state.editorTemps) delete state.editorTemps[art.id];
      log({
        type: '文章', action: '提交编辑重审', target: '文章《' + art.title + '》',
        method: 'PUT', path: '/api/articles/' + art.id,
        detail: '编辑已发布文章，新版本进入审核队列；旧版本审核期间继续可见' + (hits.length ? '；命中敏感词：' + hits.join('、') : ''),
        before, after: { pendingEdit: { title, tags, submittedAt: now } },
      });
      save();
      return { ok: true, id: art.id, article: art, hits, reReview: true };
    }

    // 草稿 / 审核中 / 下架等状态的编辑
    const before = { title: art.title, status: art.status, tags: art.tags };
    art.title = title || art.title;
    art.content = content;
    art.tags = tags;
    art.pinyin = pinyinOfTags(tags);
    art.updatedAt = now;
    if (isDraft) {
      art.status = 'draft';
      art.submittedAt = null;
    } else {
      art.status = 'pending';
      art.submittedAt = now;
      art.appealAt = null;
    }
    log({
      type: '文章', action: isDraft ? '保存草稿' : '提交审核', target: '文章《' + art.title + '》',
      method: 'PUT', path: '/api/articles/' + art.id,
      detail: (isDraft ? '保存草稿' : '重新提交审核，进入审核队列') + (hits.length ? '；命中敏感词：' + hits.join('、') : ''),
      before, after: { title: art.title, status: art.status, tags },
    });
    save();
    return { ok: true, id: art.id, article: art, hits };
  }

  // 编辑器自动保存：草稿/审核中/下架文章直接存到文章记录；已发布文章未提交的修改暂存本地，提交后进入编辑重审
  function autoSaveDraft(payload) {
    init();
    const u = currentUser();
    if (!u) return { ok: false, needLogin: true };
    const title = String(payload.title || '').trim();
    const content = String(payload.content || '');
    const tags = (payload.tags || []).filter(Boolean).slice(0, 3);
    const now = Date.now();
    if (!payload.id) {
      const id = nextId('a');
      const article = {
        id, title: title || '未命名草稿', content, tags, pinyin: pinyinOfTags(tags), authorId: u.id,
        status: 'draft', createdAt: now, updatedAt: now, publishedAt: null, submittedAt: null,
        stats: { views: 0, likeCount: 0, collectCount: 0, commentCount: 0 },
        completeRate: 0, avgStay: 0, penalty: 0,
        likedBy: [], collectedBy: [], reportCount: 0,
        pendingEdit: null, appealReason: '', appealAt: null, appealHistory: [],
        offlinedAt: null, offlinedReason: '', deletedAt: null,
      };
      state.articles.push(article);
      log({ type: '文章', action: '自动保存草稿', target: '新草稿', method: 'POST', path: '/api/articles/autosave', detail: '草稿自动保存到本机，切走页面不丢失' });
      save();
      return { ok: true, id };
    }
    const art = getArticle(payload.id);
    if (!art || art.authorId !== u.id) return { ok: false, msg: '无权编辑该文章' };
    if (art.status === 'deleted' || art.status === 'appealing') return { ok: false, msg: '当前状态不可编辑' };
    if (art.status === 'published') {
      state.editorTemps = state.editorTemps || {};
      state.editorTemps[art.id] = { title, content, tags, savedAt: now };
      log({ type: '文章', action: '自动保存编辑草稿（本地）', target: '文章《' + art.title + '》', method: 'PUT', path: '/api/articles/' + art.id + '/autosave', detail: '已发布文章尚未提交的修改保存在本机，提交后进入编辑重审' });
      save();
      return { ok: true, id: art.id };
    }
    art.title = title || art.title;
    art.content = content;
    art.tags = tags;
    art.pinyin = pinyinOfTags(tags);
    art.updatedAt = now;
    log({ type: '文章', action: '自动保存草稿', target: '文章《' + art.title + '》', method: 'PUT', path: '/api/articles/' + art.id + '/autosave', detail: '草稿自动保存到本机，切走页面不丢失' });
    save();
    return { ok: true, id: art.id };
  }

  function getEditorTemp(id) {
    init();
    return state.editorTemps && state.editorTemps[id] ? state.editorTemps[id] : null;
  }

  function deleteArticle(id) {
    init();
    const art = getArticle(id);
    if (!art) return { ok: false, msg: '文章不存在' };
    const meta = { target: '文章《' + art.title + '》', method: 'DELETE', path: '/api/articles/' + id };
    const auth = authCheck('删除文章', meta);
    if (!auth.ok) return { ok: false, needLogin: true };
    if (art.authorId !== auth.user.id) {
      log({ type: '安全', action: '删除他人文章（越权被拒绝）', target: meta.target, method: 'DELETE', path: meta.path, result: 'fail', detail: '403 越权：只能删除自己的文章' });
      return { ok: false, forbidden: true };
    }
    const before = { status: art.status };
    art.status = 'deleted';
    art.deletedAt = Date.now();
    log({ type: '文章', action: '删除文章', target: meta.target, method: 'DELETE', path: meta.path, before, after: { status: 'deleted' } });
    save();
    return { ok: true };
  }

  function appealArticle(id, reason) {
    init();
    const art = getArticle(id);
    if (!art) return { ok: false, msg: '文章不存在' };
    const meta = { target: '文章《' + art.title + '》', method: 'POST', path: '/api/articles/' + id + '/appeal' };
    const auth = authCheck('文章申诉', meta);
    if (!auth.ok) return { ok: false, needLogin: true };
    if (art.authorId !== auth.user.id) {
      log({ type: '安全', action: '替他人文章申诉（越权被拒绝）', target: meta.target, method: 'POST', path: meta.path, result: 'fail', detail: '403 越权：只能申诉自己的文章' });
      return { ok: false, forbidden: true };
    }
    if (art.status !== 'offline') return { ok: false, msg: '只有已下架的文章可以申诉' };
    const text = String(reason || '').trim();
    if (!text) return { ok: false, msg: '请填写申诉理由' };
    const before = { status: art.status };
    art.status = 'appealing';
    art.appealReason = text.slice(0, 300);
    art.appealAt = Date.now();
    notify(art.authorId, 'review', '你的文章《' + art.title + '》申诉已受理，正在审核中', '#/article/' + art.id, null);
    log({ type: '申诉', action: '文章申诉', target: meta.target, method: 'POST', path: meta.path, detail: '申诉理由：' + art.appealReason, before, after: { status: 'appealing' } });
    save();
    return { ok: true };
  }

  // ---------- 审核队列 ----------
  // 优先级：新发布（pending）> 编辑重审（published + pendingEdit）> 申诉（appealing）
  function reviewQueue() {
    init();
    const queue = [];
    state.articles.forEach((a) => {
      if (a.status === 'pending') {
        const hits = detectSensitive(a.title + '\n' + a.content + ' ' + a.tags.join(' '));
        queue.push({ priority: 1, kind: '新发布', article: a, submittedAt: a.submittedAt || a.updatedAt, hits });
      } else if (a.status === 'published' && a.pendingEdit) {
        const pe = a.pendingEdit;
        const hits = detectSensitive(pe.title + '\n' + pe.content + ' ' + (pe.tags || []).join(' '));
        queue.push({ priority: 2, kind: '编辑重审', article: a, submittedAt: pe.submittedAt, hits, pendingEdit: pe });
      } else if (a.status === 'appealing') {
        queue.push({ priority: 3, kind: '申诉', article: a, submittedAt: a.appealAt || a.updatedAt, hits: [] });
      }
    });
    queue.sort((x, y) => x.priority - y.priority || (x.submittedAt || 0) - (y.submittedAt || 0));
    return queue;
  }

  function reviewApprove(articleId) {
    init();
    const guard = roleCheck(['auditor', 'admin'], '审核通过', { target: '文章 ' + articleId, method: 'POST', path: '/api/admin/review/' + articleId + '/approve' });
    if (!guard.ok) return guard;
    const art = getArticle(articleId);
    if (!art) return { ok: false, msg: '文章不存在' };
    const now = Date.now();
    if (art.status === 'pending') {
      const before = { status: art.status };
      art.status = 'published';
      art.publishedAt = now;
      art.submittedAt = null;
      art.updatedAt = now;
      notify(art.authorId, 'review', '你的文章《' + art.title + '》已通过审核，已公开发布', '#/article/' + art.id, null);
      log({ type: '审核', action: '审核通过（新发布）', target: '文章《' + art.title + '》', method: 'POST', path: '/api/admin/review/' + articleId + '/approve', detail: '新发布文章审核通过', before, after: { status: 'published' } });
      save();
      return { ok: true };
    }
    if (art.status === 'published' && art.pendingEdit) {
      const before = { pendingEdit: art.pendingEdit };
      const pe = art.pendingEdit;
      art.title = pe.title;
      art.content = pe.content;
      art.tags = pe.tags || art.tags;
      art.pinyin = pinyinOfTags(art.tags);
      art.pendingEdit = null;
      art.updatedAt = now;
      notify(art.authorId, 'review', '你的文章《' + art.title + '》编辑已通过审核，新版本已生效', '#/article/' + art.id, null);
      log({ type: '审核', action: '审核通过（编辑重审）', target: '文章《' + art.title + '》', method: 'POST', path: '/api/admin/review/' + articleId + '/approve', detail: '应用编辑后的新版本', before, after: { title: art.title, tags: art.tags } });
      save();
      return { ok: true };
    }
    if (art.status === 'appealing') {
      const before = { status: art.status, penalty: art.penalty };
      art.status = 'published';
      art.appealHistory.push({ at: now, action: '申诉通过', by: guard.user.nickname });
      art.penalty = 0;
      art.offlinedAt = null;
      art.updatedAt = now;
      notify(art.authorId, 'review', '你的文章《' + art.title + '》申诉通过，已恢复发布', '#/article/' + art.id, null);
      log({ type: '审核', action: '申诉通过并恢复文章', target: '文章《' + art.title + '》', method: 'POST', path: '/api/admin/review/' + articleId + '/approve', detail: '申诉理由：' + (art.appealReason || ''), before, after: { status: 'published', penalty: 0 } });
      save();
      return { ok: true };
    }
    return { ok: false, msg: '当前状态不在可审核队列中' };
  }

  function reviewReject(articleId, reason) {
    init();
    const guard = roleCheck(['auditor', 'admin'], '审核驳回', { target: '文章 ' + articleId, method: 'POST', path: '/api/admin/review/' + articleId + '/reject' });
    if (!guard.ok) return guard;
    const art = getArticle(articleId);
    if (!art) return { ok: false, msg: '文章不存在' };
    const text = String(reason || '').trim() || '不符合社区内容规范';
    const now = Date.now();
    if (art.status === 'pending') {
      const before = { status: art.status };
      art.status = 'draft';
      art.submittedAt = null;
      art.updatedAt = now;
      notify(art.authorId, 'review', '你的文章《' + art.title + '》未通过审核，已退回草稿：' + text, '#/article/' + art.id, null);
      log({ type: '审核', action: '审核驳回（新发布）', target: '文章《' + art.title + '》', method: 'POST', path: '/api/admin/review/' + articleId + '/reject', detail: '驳回原因：' + text, before, after: { status: 'draft' } });
      save();
      return { ok: true };
    }
    if (art.status === 'published' && art.pendingEdit) {
      const before = { pendingEdit: { title: art.pendingEdit.title } };
      art.pendingEdit = null;
      notify(art.authorId, 'review', '你的文章《' + art.title + '》编辑未通过审核，已保留原版本：' + text, '#/article/' + art.id, null);
      log({ type: '审核', action: '审核驳回（编辑重审）', target: '文章《' + art.title + '》', method: 'POST', path: '/api/admin/review/' + articleId + '/reject', detail: '驳回原因：' + text + '；旧版本保持可见', before, after: { pendingEdit: null } });
      save();
      return { ok: true };
    }
    if (art.status === 'appealing') {
      const before = { status: art.status };
      art.status = 'offline';
      art.appealHistory.push({ at: now, action: '申诉驳回：' + text, by: guard.user.nickname });
      art.appealAt = null;
      notify(art.authorId, 'review', '你的文章《' + art.title + '》申诉被驳回：' + text, '#/article/' + art.id, null);
      log({ type: '审核', action: '申诉驳回', target: '文章《' + art.title + '》', method: 'POST', path: '/api/admin/review/' + articleId + '/reject', detail: '驳回原因：' + text, before, after: { status: 'offline' } });
      save();
      return { ok: true };
    }
    return { ok: false, msg: '当前状态不在可审核队列中' };
  }

  function takedownArticle(articleId, reason) {
    init();
    const guard = roleCheck(['auditor', 'admin'], '下架文章', { target: '文章 ' + articleId, method: 'POST', path: '/api/admin/articles/' + articleId + '/takedown' });
    if (!guard.ok) return guard;
    const art = getArticle(articleId);
    if (!art) return { ok: false, msg: '文章不存在' };
    if (art.status !== 'published') return { ok: false, msg: '只有已发布文章可以下架' };
    const text = String(reason || '').trim() || '违反社区规范';
    const before = { status: art.status };
    art.status = 'offline';
    art.offlinedAt = Date.now();
    art.offlinedReason = text;
    art.penalty = (art.penalty || 0) + 1;
    art.pendingEdit = null;
    notify(art.authorId, 'takedown', '你的文章《' + art.title + '》因违规被下架：' + text + '，可发起申诉', '#/article/' + art.id, null);
    log({ type: '审核', action: '下架文章', target: '文章《' + art.title + '》', method: 'POST', path: '/api/admin/articles/' + articleId + '/takedown', detail: '下架原因：' + text, before, after: { status: 'offline', penalty: art.penalty } });
    save();
    return { ok: true };
  }

  function resolveReport(reportId, upheld) {
    init();
    const guard = roleCheck(['auditor', 'admin'], '处理举报', { target: '举报 ' + reportId, method: 'POST', path: '/api/admin/reports/' + reportId });
    if (!guard.ok) return guard;
    const report = state.reports.find((r) => r.id === reportId);
    if (!report) return { ok: false, msg: '举报不存在' };
    if (report.status !== 'pending') return { ok: false, msg: '该举报已处理' };
    report.status = upheld ? 'resolved' : 'rejected';
    report.result = upheld ? '举报成立' : '驳回举报';
    report.handledBy = guard.user.id;
    report.handledAt = Date.now();

    let targetDesc = '';
    if (report.targetType === 'article') {
      const art = getArticle(report.targetId);
      targetDesc = art ? '文章《' + art.title + '》' : '文章 ' + report.targetId;
      if (upheld && art && art.status === 'published') {
        takedownArticle(report.targetId, '举报成立：' + report.reason + (report.detail ? '，' + report.detail : ''));
      }
    } else {
      const c = getComment(report.targetId);
      targetDesc = c ? '评论 ' + c.id + '（' + c.content.slice(0, 20) + '）' : '评论 ' + report.targetId;
      if (upheld && c) {
        c.deleted = true;
        const art = getArticle(c.articleId);
        if (art) art.stats.commentCount = Math.max(0, (art.stats.commentCount || 1) - 1);
        notify(c.userId, 'review', '你的评论因被举报成立已被删除：' + report.reason, '#/article/' + c.articleId, null);
      }
    }
    log({
      type: '审核', action: upheld ? '处理举报（举报成立）' : '处理举报（驳回举报）',
      target: targetDesc, method: 'POST', path: '/api/admin/reports/' + reportId,
      detail: '举报原因：' + report.reason + '；处理结果：' + report.result,
      before: { status: 'pending' }, after: { status: report.status, result: report.result },
    });
    save();
    return { ok: true };
  }

  // ---------- 账号与权限 ----------
  function toggleUserStatus(userId) {
    init();
    const guard = roleCheck(['admin'], '封禁/解封账号', { target: '用户 ' + userId, method: 'POST', path: '/api/admin/users/' + userId + '/status' });
    if (!guard.ok) return guard;
    const target = getUser(userId);
    if (!target) return { ok: false, msg: '用户不存在' };
    if (target.id === guard.user.id) return { ok: false, msg: '不能封禁当前登录的管理员账号' };
    const before = { status: target.status };
    target.status = target.status === 'active' ? 'banned' : 'active';
    const action = target.status === 'banned' ? '封禁账号' : '解封账号';
    log({ type: '账号', action, target: target.nickname + '（' + target.username + '）', method: 'POST', path: '/api/admin/users/' + userId + '/status', detail: action + '，状态变更', before, after: { status: target.status } });
    save();
    return { ok: true, status: target.status };
  }

  function changeRole(userId, role) {
    init();
    const guard = roleCheck(['admin'], '修改用户角色', { target: '用户 ' + userId, method: 'POST', path: '/api/admin/users/' + userId + '/role' });
    if (!guard.ok) return guard;
    if (!ROLE_NAMES[role] || role === 'guest') return { ok: false, msg: '角色不合法' };
    const target = getUser(userId);
    if (!target) return { ok: false, msg: '用户不存在' };
    if (target.id === guard.user.id) return { ok: false, msg: '不能修改自己的管理员角色' };
    const before = { role: target.role };
    target.role = role;
    log({ type: '账号', action: '修改角色', target: target.nickname + '（' + target.username + '）', method: 'POST', path: '/api/admin/users/' + userId + '/role', detail: '角色由 ' + roleName(before.role) + ' 改为 ' + roleName(role), before, after: { role } });
    save();
    return { ok: true };
  }

  // ---------- 运营配置 ----------
  function saveDryWeights(weights) {
    init();
    const guard = roleCheck(['operator', 'admin'], '修改干货值权重', { target: '干货值权重配置', method: 'PUT', path: '/api/admin/config/dry-weights' });
    if (!guard.ok) return guard;
    const before = clone(state.config.dryWeights);
    const keys = ['read', 'stay', 'collect', 'like', 'comment', 'author', 'report', 'decay'];
    const next = {};
    keys.forEach((k) => {
      const v = Number(weights[k]);
      if (!isFinite(v) || v < 0) return;
      next[k] = v;
    });
    if (Object.keys(next).length !== keys.length) return { ok: false, msg: '权重必须为不小于 0 的数字' };
    state.config.dryWeights = next;
    log({ type: '后台', action: '修改干货值权重', target: '干货值权重配置', method: 'PUT', path: '/api/admin/config/dry-weights', detail: '运营调整干货值权重，所有文章实时重算', before, after: next });
    save();
    return { ok: true };
  }

  function saveRecommendMode(mode) {
    init();
    const guard = roleCheck(['operator', 'admin'], '修改推荐规则', { target: '首页推荐规则', method: 'PUT', path: '/api/admin/config/recommend' });
    if (!guard.ok) return guard;
    if (!['dryScore', 'balanced', 'newest'].includes(mode)) return { ok: false, msg: '不支持的推荐模式' };
    const before = { mode: state.config.recommend.mode };
    state.config.recommend.mode = mode;
    log({ type: '后台', action: '修改推荐规则', target: '首页推荐规则', method: 'PUT', path: '/api/admin/config/recommend', detail: '推荐模式由 ' + before.mode + ' 改为 ' + mode, before, after: { mode } });
    save();
    return { ok: true };
  }

  function addSensitiveWord(word) {
    init();
    const guard = roleCheck(['operator', 'admin'], '新增敏感词', { target: '敏感词库', method: 'POST', path: '/api/admin/config/sensitive-words' });
    if (!guard.ok) return guard;
    const w = String(word || '').trim();
    if (!w) return { ok: false, msg: '请输入敏感词' };
    if (state.config.sensitiveWords.includes(w)) return { ok: false, msg: '敏感词已存在' };
    const before = clone(state.config.sensitiveWords);
    state.config.sensitiveWords.push(w);
    log({ type: '后台', action: '新增敏感词', target: '敏感词「' + w + '」', method: 'POST', path: '/api/admin/config/sensitive-words', before: { count: before.length }, after: { count: state.config.sensitiveWords.length, word: w } });
    save();
    return { ok: true };
  }

  function removeSensitiveWord(word) {
    init();
    const guard = roleCheck(['operator', 'admin'], '删除敏感词', { target: '敏感词库', method: 'DELETE', path: '/api/admin/config/sensitive-words' });
    if (!guard.ok) return guard;
    const before = clone(state.config.sensitiveWords);
    state.config.sensitiveWords = state.config.sensitiveWords.filter((w) => w !== word);
    log({ type: '后台', action: '删除敏感词', target: '敏感词「' + word + '」', method: 'DELETE', path: '/api/admin/config/sensitive-words', before: { count: before.length }, after: { count: state.config.sensitiveWords.length } });
    save();
    return { ok: true };
  }

  function saveAntiSpamRules(rules) {
    init();
    const guard = roleCheck(['operator', 'admin'], '修改防刷规则', { target: '防刷规则配置', method: 'PUT', path: '/api/admin/risk/rules' });
    if (!guard.ok) return guard;
    const before = clone(state.config.antiSpamRules);
    rules.forEach((r) => {
      const cur = state.config.antiSpamRules.find((x) => x.id === r.id);
      if (!cur) return;
      if (r.threshold !== undefined && isFinite(Number(r.threshold))) cur.threshold = Number(r.threshold);
      if (r.enabled !== undefined) cur.enabled = !!r.enabled;
    });
    log({ type: '后台', action: '修改防刷规则', target: '防刷规则配置', method: 'PUT', path: '/api/admin/risk/rules', detail: '调整规则开关与阈值', before, after: clone(state.config.antiSpamRules) });
    save();
    return { ok: true };
  }

  // ---------- 防刷 / 异常互动 ----------
  function addSimAccounts(run, count) {
    for (let i = 1; i <= count; i++) {
      state.users.push({
        id: 'sim_' + run + '_' + i, username: 'sim_' + run + '_' + String(i).padStart(2, '0'),
        password: '123456', nickname: '刷量小号' + String(i).padStart(2, '0'), avatar: '🤖',
        role: 'user', bio: '', joinedAt: Date.now() - 5 * MIN, status: 'banned',
        authorHistory: 30, ip: '203.0.113.66', simulated: true,
      });
    }
  }

  function ruleHit(id, detail) {
    const r = state.config.antiSpamRules.find((x) => x.id === id);
    if (!r) return null;
    return { id: r.id, name: r.name, threshold: r.threshold, enabled: r.enabled, detail };
  }

  // 场景一：50 个账号同 IP 集中刷赞刷收藏 -> 命中 R1/R2/R3 -> 扣回干货值
  function simulateBrush(articleId) {
    init();
    const guard = roleCheck(['operator', 'admin'], '模拟刷量', { target: '文章 ' + articleId, method: 'POST', path: '/api/admin/risk/simulate-brush' });
    if (!guard.ok) return guard;
    const article = getArticle(articleId);
    if (!article || article.status !== 'published') return { ok: false, msg: '只能对已发布文章模拟刷量' };
    const hits = [];
    const r1 = ruleHit('R1', '');
    if (r1 && r1.enabled && 50 >= Number(r1.threshold)) hits.push({ id: 'R1', name: r1.name, detail: '同出口 IP 203.0.113.66 下 50 个账号在 1 分钟内对同一文章互动（阈值 ' + r1.threshold + '）' });
    const r2 = ruleHit('R2', '');
    if (r2 && r2.enabled && 50 >= Number(r2.threshold)) hits.push({ id: 'R2', name: r2.name, detail: '50 个注册不足 1 小时的账号互相点赞（新号互赞回路）' });
    const r3 = ruleHit('R3', '');
    if (r3 && r3.enabled && 0.05 <= Number(r3.threshold)) hits.push({ id: 'R3', name: r3.name, detail: '点赞间隔标准差 0.05 秒 < 阈值 ' + r3.threshold + ' 秒（节奏异常整齐）' });
    if (!hits.length) return { ok: false, msg: '当前启用的规则阈值未命中，未触发处置' };

    const accountCount = 50;
    const run = ++state.seq;
    addSimAccounts(run, accountCount);

    const scoreBefore = dryScore(article);
    // 刷量先计入
    article.stats.likeCount += accountCount;
    article.stats.collectCount += accountCount;
    const scoreInflated = dryScore(article);

    // 识别后扣回，并记违规扣分
    article.stats.likeCount -= accountCount;
    article.stats.collectCount -= accountCount;
    article.penalty = (article.penalty || 0) + 1;
    const scoreAfter = dryScore(article);

    const now = Date.now();
    const anomaly = {
      id: nextId('an'), type: 'brush_like', articleId: article.id, articleTitle: article.title, time: now,
      accountCount, ip: '203.0.113.66', device: '模拟设备（同指纹）',
      ruleHits: hits,
      scoreBefore, scoreInflated, scoreAfter, deducted: round1(scoreInflated - scoreAfter),
      deductedLikes: accountCount, deductedCollects: accountCount, deductedComments: 0, deductedPenalty: 1,
      status: 'deducted', appealId: null,
      events: [
        { time: now, type: '检测', text: '命中规则：' + hits.map((h) => h.id + ' ' + h.name).join('；') + '。共 50 个模拟账号（IP 203.0.113.66，同设备）参与。' },
        { time: now, type: '扣回', text: '扣回异常点赞 50、异常收藏 50，并记违规扣分 1；干货值 ' + scoreInflated + ' → ' + scoreAfter + '（追溯：文章 ' + article.id + '，时间 ' + new Date(now).toLocaleString() + '）。' },
      ],
    };
    state.anomalies.unshift(anomaly);
    notify(article.authorId, 'review', '你的文章《' + article.title + '》被识别存在异常互动，已扣回异常干货值；如为误判可发起申诉', '#/article/' + article.id, null);
    log({
      type: '防刷', action: '识别异常互动并扣回干货值',
      target: '文章《' + article.title + '》',
      method: 'POST', path: '/api/admin/risk/simulate-brush',
      detail: '模拟 50 个账号（同 IP / 同设备 / 点赞间隔整齐）刷量，命中 ' + hits.map((h) => h.id).join('、') + '，已扣回点赞 50、收藏 50、违规扣分 1',
      before: { likeCount: article.stats.likeCount, collectCount: article.stats.collectCount, penalty: article.penalty - 1, dryScore: scoreBefore },
      after: { likeCount: article.stats.likeCount, collectCount: article.stats.collectCount, penalty: article.penalty, dryScore: scoreAfter },
    });
    save();
    return { ok: true, anomaly };
  }

  // 场景二：短时间重复评论 -> 命中 R5
  function simulateRepeatComment(articleId) {
    init();
    const guard = roleCheck(['operator', 'admin'], '模拟重复评论', { target: '文章 ' + articleId, method: 'POST', path: '/api/admin/risk/simulate-repeat-comment' });
    if (!guard.ok) return guard;
    const article = getArticle(articleId);
    if (!article || article.status !== 'published') return { ok: false, msg: '只能对已发布文章模拟' };
    const r5 = ruleHit('R5', '');
    if (!r5 || !r5.enabled || 3 < Number(r5.threshold)) return { ok: false, msg: '规则 R5 未启用或阈值高于 3，未命中' };
    const run = ++state.seq;
    addSimAccounts(run, 1);
    const scoreBefore = dryScore(article);
    const count = 3;
    article.stats.commentCount += count;
    const scoreInflated = dryScore(article);
    article.stats.commentCount -= count;
    article.penalty = (article.penalty || 0) + 1;
    const scoreAfter = dryScore(article);
    const now = Date.now();
    const anomaly = {
      id: nextId('an'), type: 'repeat_comment', articleId: article.id, articleTitle: article.title, time: now,
      accountCount: 1, ip: '203.0.113.66', device: '模拟设备（同指纹）',
      ruleHits: [{ id: 'R5', name: r5.name, detail: '同一账号 10 分钟内对 ' + count + ' 篇文章发布相同评论（阈值 ' + r5.threshold + '）' }],
      scoreBefore, scoreInflated, scoreAfter, deducted: round1(scoreInflated - scoreAfter),
      deductedLikes: 0, deductedCollects: 0, deductedComments: count, deductedPenalty: 1,
      status: 'deducted', appealId: null,
      events: [
        { time: now, type: '检测', text: '命中规则 R5 ' + r5.name + '：同一账号短时间重复发布相同内容评论 3 次。' },
        { time: now, type: '扣回', text: '扣回异常评论 3 条，并记违规扣分 1；干货值 ' + scoreInflated + ' → ' + scoreAfter + '（追溯：文章 ' + article.id + '，时间 ' + new Date(now).toLocaleString() + '）。' },
      ],
    };
    state.anomalies.unshift(anomaly);
    notify(article.authorId, 'review', '你的文章《' + article.title + '》被识别存在异常互动（重复评论），已扣回异常干货值', '#/article/' + article.id, null);
    log({
      type: '防刷', action: '识别异常互动（重复评论）并扣回干货值', target: '文章《' + article.title + '》',
      method: 'POST', path: '/api/admin/risk/simulate-repeat-comment',
      detail: '同一账号重复评论 3 次，命中 R5，扣回干货值 ' + anomaly.deducted + ' 分',
      before: { dryScore: scoreInflated, penalty: article.penalty - 1 }, after: { dryScore: scoreAfter, penalty: article.penalty },
    });
    save();
    return { ok: true, anomaly };
  }

  // 场景三：阅读时长与完读率矛盾 -> 命中 R4
  function simulateFakeRead(articleId) {
    init();
    const guard = roleCheck(['operator', 'admin'], '模拟异常阅读', { target: '文章 ' + articleId, method: 'POST', path: '/api/admin/risk/simulate-fake-read' });
    if (!guard.ok) return guard;
    const article = getArticle(articleId);
    if (!article || article.status !== 'published') return { ok: false, msg: '只能对已发布文章模拟' };
    const r4 = ruleHit('R4', '');
    if (!r4 || !r4.enabled) return { ok: false, msg: '规则 R4 未启用，未命中' };
    const scoreBefore = dryScore(article);
    article.penalty = (article.penalty || 0) + 1;
    const scoreAfter = dryScore(article);
    const now = Date.now();
    const anomaly = {
      id: nextId('an'), type: 'fake_read', articleId: article.id, articleTitle: article.title, time: now,
      accountCount: 30, ip: '198.51.100.23', device: '模拟设备（无头浏览器）',
      ruleHits: [{ id: 'R4', name: r4.name, detail: '30 条阅读记录停留 <' + r4.threshold + ' 秒，但完读率 100%，阅读时长与完读率互相矛盾' }],
      scoreBefore, scoreInflated: scoreBefore, scoreAfter, deducted: round1(scoreBefore - scoreAfter),
      deductedLikes: 0, deductedCollects: 0, deductedComments: 0, deductedPenalty: 1,
      status: 'deducted', appealId: null,
      events: [
        { time: now, type: '检测', text: '命中规则 R4 ' + r4.name + '：30 条异常阅读记录时长与完读率矛盾。' },
        { time: now, type: '扣回', text: '不计入异常阅读，并记违规扣分 1；干货值 ' + scoreBefore + ' → ' + scoreAfter + '（追溯：文章 ' + article.id + '，时间 ' + new Date(now).toLocaleString() + '）。' },
      ],
    };
    state.anomalies.unshift(anomaly);
    log({
      type: '防刷', action: '识别异常互动（异常阅读）并扣分', target: '文章《' + article.title + '》',
      method: 'POST', path: '/api/admin/risk/simulate-fake-read',
      detail: '命中 R4，扣回干货值 ' + anomaly.deducted + ' 分',
      before: { dryScore: scoreBefore, penalty: article.penalty - 1 }, after: { dryScore: scoreAfter, penalty: article.penalty },
    });
    save();
    return { ok: true, anomaly };
  }

  // 模拟作者发起误伤申诉
  function appealAnomaly(anomalyId, reason) {
    init();
    const an = state.anomalies.find((x) => x.id === anomalyId);
    if (!an) return { ok: false, msg: '异常记录不存在' };
    if (an.appealId) return { ok: false, msg: '该记录已有申诉，请勿重复提交' };
    const article = getArticle(an.articleId);
    const author = article ? getUser(article.authorId) : null;
    if (!author) return { ok: false, msg: '文章作者不存在' };
    const text = String(reason || '').trim();
    if (!text) return { ok: false, msg: '请填写申诉理由' };
    const appeal = {
      id: nextId('pa'), anomalyId: an.id, articleId: an.articleId, userId: author.id,
      reason: text.slice(0, 200), status: 'pending', createdAt: Date.now(), handledBy: null, handledAt: null, handleNote: '',
    };
    state.penaltyAppeals.unshift(appeal);
    an.appealId = appeal.id;
    an.events.push({ time: Date.now(), type: '申诉', text: author.nickname + ' 发起申诉：' + appeal.reason });
    log({
      type: '申诉', action: '异常扣分申诉', target: '文章《' + (article ? article.title : an.articleId) + '》',
      method: 'POST', path: '/api/anomalies/' + an.id + '/appeal',
      detail: '申诉理由：' + appeal.reason,
      asUser: { id: author.id, name: author.nickname, role: author.role, ip: author.ip || '10.24.1.99' },
    });
    save();
    return { ok: true, appeal };
  }

  function resolvePenaltyAppeal(appealId, approve, note) {
    init();
    const guard = roleCheck(['operator', 'admin'], '处理异常扣分申诉', { target: '申诉 ' + appealId, method: 'POST', path: '/api/admin/risk/appeals/' + appealId });
    if (!guard.ok) return guard;
    const appeal = state.penaltyAppeals.find((a) => a.id === appealId);
    if (!appeal) return { ok: false, msg: '申诉不存在' };
    if (appeal.status !== 'pending') return { ok: false, msg: '该申诉已处理' };
    const an = state.anomalies.find((x) => x.id === appeal.anomalyId);
    const article = getArticle(appeal.articleId);
    const now = Date.now();
    appeal.handledBy = guard.user.id;
    appeal.handledAt = now;
    appeal.handleNote = String(note || '').trim();
    if (!approve) {
      appeal.status = 'rejected';
      if (an) {
        an.events.push({ time: now, type: '申诉驳回', text: '申诉被驳回' + (appeal.handleNote ? '：' + appeal.handleNote : '') });
      }
      notify(appeal.userId, 'review', '你对文章《' + (article ? article.title : '') + '》异常扣分的申诉被驳回', article ? '#/article/' + article.id : '', null);
      log({ type: '防刷', action: '驳回异常扣分申诉', target: '申诉 ' + appealId, method: 'POST', path: '/api/admin/risk/appeals/' + appealId, detail: appeal.handleNote || '维持原处置', before: { status: 'pending' }, after: { status: 'rejected' } });
      save();
      return { ok: true };
    }
    // 申诉通过：恢复被扣回的数据与分数
    appeal.status = 'approved';
    let scoreRestored = article ? dryScore(article) : 0;
    if (an && article && an.status !== 'restored') {
      const beforeStatus = an.status;
      article.stats.likeCount += an.deductedLikes || 0;
      article.stats.collectCount += an.deductedCollects || 0;
      article.stats.commentCount += an.deductedComments || 0;
      article.penalty = Math.max(0, (article.penalty || 0) - (an.deductedPenalty || 0));
      an.status = 'restored';
      scoreRestored = dryScore(article);
      an.scoreAfter = scoreRestored;
      an.events.push({ time: now, type: '申诉通过恢复', text: '申诉通过，恢复被扣回的点赞 ' + (an.deductedLikes || 0) + '、收藏 ' + (an.deductedCollects || 0) + '、评论 ' + (an.deductedComments || 0) + ' 与违规扣分 ' + (an.deductedPenalty || 1) + '；干货值恢复为 ' + scoreRestored + (appeal.handleNote ? '（' + appeal.handleNote + '）' : '') });
      notify(appeal.userId, 'review', '你对文章《' + article.title + '》异常扣分的申诉已通过，已恢复干货值', '#/article/' + article.id, null);
      log({
        type: '防刷', action: '申诉通过并恢复干货值', target: '文章《' + article.title + '》',
        method: 'POST', path: '/api/admin/risk/appeals/' + appealId,
        detail: '误伤申诉通过，恢复被扣回的计数与分数' + (appeal.handleNote ? '；备注：' + appeal.handleNote : ''),
        before: { anomalyStatus: beforeStatus, penalty: article.penalty + (an.deductedPenalty || 0) },
        after: { anomalyStatus: 'restored', penalty: article.penalty, dryScore: scoreRestored },
      });
    } else {
      log({ type: '防刷', action: '申诉通过（已恢复）', target: '申诉 ' + appealId, method: 'POST', path: '/api/admin/risk/appeals/' + appealId, detail: '申诉通过', before: { status: 'pending' }, after: { status: 'approved' } });
    }
    save();
    return { ok: true };
  }

  // ---------- 通知 ----------
  function myNotifications() {
    init();
    const u = currentUser();
    if (!u) return [];
    return state.notifications.filter((n) => n.userId === u.id).sort((a, b) => b.createdAt - a.createdAt);
  }
  function unreadCount() { return myNotifications().filter((n) => !n.read).length; }
  function markRead(id) {
    init();
    const u = currentUser();
    if (!u) return;
    const n = state.notifications.find((x) => x.id === id && x.userId === u.id);
    if (n) { n.read = true; save(); }
  }
  function markAllRead() {
    init();
    const u = currentUser();
    if (!u) return;
    state.notifications.forEach((n) => { if (n.userId === u.id) n.read = true; });
    save();
  }

  // ---------- 搜索 ----------
  function expandTokens(query) {
    const raw = String(query || '').trim().toLowerCase();
    if (!raw) return [];
    const tokens = raw.split(/\s+/).filter(Boolean);
    return tokens.map((t) => {
      const set = new Set([t]);
      (SYNONYMS[t] || []).forEach((s) => set.add(s.toLowerCase()));
      return Array.from(set);
    });
  }

  function searchableText(a) {
    return [a.title, a.content, (a.tags || []).join(' '), (a.pinyin || []).join(' ')].join(' ').toLowerCase();
  }

  function search(query) {
    init();
    const tokenSets = expandTokens(query);
    if (!tokenSets.length) return { articles: [], keyword: query, expanded: [] };
    const me = currentUser();
    const result = state.articles.filter((a) => {
      if (a.status === 'deleted') return false;
      if (!isPublic(a) && !(me && a.authorId === me.id)) return false; // 草稿/审核中/下架/申诉中仅作者本人可搜到
      const text = searchableText(a);
      return tokenSets.every((set) => set.some((term) => text.includes(term)));
    }).sort((a, b) => dryScore(b) - dryScore(a));
    const expanded = Array.from(new Set(tokenSets.reduce((acc, s) => acc.concat(s), [])));
    log({ type: '搜索', action: '搜索', target: '关键词「' + query + '」', method: 'GET', path: '/api/search?q=' + encodeURIComponent(query), detail: '命中 ' + result.length + ' 篇文章（已按可见性过滤）' });
    return { articles: result, keyword: query, expanded };
  }

  function suggest(query) {
    init();
    const q = String(query || '').trim().toLowerCase();
    const pool = new Set(HOT_WORDS);
    state.articles.filter(isPublic).forEach((a) => (a.tags || []).forEach((t) => pool.add(t)));
    Object.keys(SYNONYMS).forEach((k) => pool.add(k));
    const arr = Array.from(pool);
    if (!q) return arr.slice(0, 8);
    return arr.filter((t) => t.toLowerCase().includes(q) || q.includes(t.toLowerCase())).slice(0, 8);
  }

  // ---------- 个人主页数据 ----------
  function profileStats(userId) {
    init();
    const arts = state.articles.filter((a) => a.authorId === userId && a.status === 'published');
    const likes = arts.reduce((sum, a) => sum + (a.stats.likeCount || 0), 0);
    const fans = state.follows.filter((f) => f.targetId === userId).length;
    const following = state.follows.filter((f) => f.followerId === userId).length;
    return { likes, fans, following, articleCount: arts.length };
  }

  function isFollowing(targetId) {
    const u = currentUser();
    if (!u) return false;
    return state.follows.some((f) => f.followerId === u.id && f.targetId === targetId);
  }

  // 作者收益：按有效阅读（views * 完读率）发放虚拟币，每 100 次有效阅读 = 1 虚拟币
  function earningsOf(userId) {
    init();
    const items = state.articles
      .filter((a) => a.authorId === userId && a.status !== 'draft' && a.status !== 'deleted' && a.stats.views > 0)
      .map((a) => {
        const eff = Math.round((a.stats.views || 0) * (a.completeRate || 0));
        const amount = Math.floor(eff / 100);
        return { articleId: a.id, title: a.title, effReads: eff, amount, date: a.publishedAt || a.createdAt, status: a.status };
      })
      .filter((x) => x.amount > 0)
      .sort((a, b) => b.date - a.date);
    const balance = items.reduce((s, x) => s + x.amount, 0);
    return { balance, items };
  }

  // ---------- 后台工具：账号列表 / 日志筛选 ----------
  function realUsers() {
    init();
    return state.users.filter((u) => !u.simulated);
  }
  function simulatedUserCount() {
    init();
    return state.users.filter((u) => u.simulated).length;
  }
  function getLogs(filter) {
    init();
    const f = filter || {};
    let arr = state.logs.slice().sort((a, b) => b.ts - a.ts);
    if (f.type) arr = arr.filter((l) => l.type === f.type);
    if (f.result) arr = arr.filter((l) => l.result === f.result);
    if (f.user) arr = arr.filter((l) => (l.userName + l.userId).toLowerCase().includes(String(f.user).toLowerCase()));
    if (f.keyword) {
      const kw = String(f.keyword).toLowerCase();
      arr = arr.filter((l) => (l.action + l.target + l.path + l.detail).toLowerCase().includes(kw));
    }
    return arr;
  }
  function logTypes() {
    init();
    const set = new Set(['登录', '注册', '账号', '文章', '互动', '审核', '申诉', '搜索', '防刷', '后台', '安全', '其他']);
    state.logs.forEach((l) => set.add(l.type));
    return Array.from(set);
  }

  // ---------- 安全自测（模拟绕过前端直接调接口） ----------
  function simulateSecurity(scenario) {
    init();
    const guestActor = { id: 'guest', name: '游客', role: 'guest', ip: '10.24.1.99' };
    const fakeActor = { id: 'unknown', name: '伪造令牌用户', role: 'guest', ip: '10.24.1.99' };
    const demoUser = getUser('u1') || { id: 'u1', name: '小张同学', role: 'user', ip: '10.24.1.11' };
    const userActor = { id: demoUser.id, name: demoUser.nickname, role: demoUser.role, ip: demoUser.ip };
    const a2 = getArticle('a2');
    let out = null;
    if (scenario === 'anon_collect') {
      const rec = log({ type: '安全', action: '未登录调用收藏接口（401 被拒绝）', target: '文章 a1', method: 'POST', path: '/api/articles/a1/collect', result: 'fail', detail: '401 未认证：未携带登录态，收藏未执行，数据未变更', asUser: guestActor });
      out = { status: 401, statusText: 'Unauthorized', title: '未登录调用收藏接口', request: 'POST /api/articles/a1/collect（无 token）', msg: '401 未认证：请先登录。服务端已拦截，未写入任何数据。', changed: false, logId: rec.id };
    } else if (scenario === 'anon_delete') {
      const rec = log({ type: '安全', action: '未登录调用删除文章接口（401 被拒绝）', target: '文章 a13', method: 'DELETE', path: '/api/articles/a13/delete', result: 'fail', detail: '401 未认证：未携带登录态，删除未执行，数据未变更', asUser: guestActor });
      out = { status: 401, statusText: 'Unauthorized', title: '未登录调用删除文章接口', request: 'DELETE /api/articles/a13/delete（无 token）', msg: '401 未认证：请先登录。服务端已拦截，文章未被删除。', changed: false, logId: rec.id };
    } else if (scenario === 'fake_token_comment') {
      const rec = log({ type: '安全', action: '伪造/过期令牌发表评论（401 被拒绝）', target: '文章 a1', method: 'POST', path: '/api/articles/a1/comments', result: 'fail', detail: '401 令牌无效或已过期：评论未写入，数据未变更', asUser: fakeActor });
      out = { status: 401, statusText: 'Unauthorized', title: '使用过期/伪造 token 发表评论', request: 'POST /api/articles/a1/comments（Authorization: Bearer expired.fake.token）', msg: '401 令牌无效或已过期。前端收到 401 后会清掉本地登录态并提示重新登录。', changed: false, logId: rec.id };
    } else if (scenario === 'user_admin_config') {
      const rec = log({ type: '安全', action: '普通用户调用修改干货值权重接口（403 越权被拒绝）', target: '干货值权重配置', method: 'PUT', path: '/api/admin/config/dry-weights', result: 'fail', detail: '403 权限不足：需要 运营 / 管理员 角色，当前角色为 普通用户', asUser: userActor });
      out = { status: 403, statusText: 'Forbidden', title: '普通用户调用管理员接口', request: 'PUT /api/admin/config/dry-weights（以小张同学登录态）', msg: '403 权限不足：需要运营或管理员角色，配置未被修改。', changed: false, logId: rec.id };
    } else if (scenario === 'user_edit_other') {
      const owner = a2 ? (getUser(a2.authorId) || {}).nickname : '阿哲的技术笔记';
      const rec = log({ type: '安全', action: '普通用户修改他人文章（403 越权被拒绝）', target: '文章 a2', method: 'PUT', path: '/api/articles/a2', result: 'fail', detail: '403 越权：文章 a2 属于 ' + owner + '，非当前用户', asUser: userActor });
      out = { status: 403, statusText: 'Forbidden', title: '用户 A 修改用户 B 的文章', request: 'PUT /api/articles/a2（以小张同学登录态）', msg: '403 越权：文章归属校验失败，只有作者本人可以编辑。', changed: false, logId: rec.id };
    } else if (scenario === 'xss_comment') {
      const rec = log({ type: '安全', action: '评论内容 XSS 注入测试', target: '文章 a1', method: 'POST', path: '/api/articles/a1/comments', result: 'fail', detail: '输入经转义处理，<script> 标签作为纯文本展示，未执行脚本', asUser: userActor });
      out = { status: 200, statusText: 'Blocked (sanitized)', title: '评论中注入 <script> 脚本', request: 'POST /api/articles/a1/comments  body: {"content":"<script>alert(1)</script>"}', msg: '输出已转义：页面显示纯文本 <script>alert(1)</script>，脚本不会执行。', changed: false, logId: rec.id };
    }
    save();
    return out;
  }

  // 记录页面访问日志（用于查看文章等浏览行为）
  function logPageView(action, detail) {
    init();
    log({ type: '浏览', action, method: 'GET', path: detail && detail.path || '/page', target: detail && detail.target || '', detail: detail && detail.detail || '' });
  }

  // 记录未登录访问后台页面尝试
  function logPageAuthFail(action, path) { logAuthFail(action, { method: 'GET', path }); }

  GHP.Store = {
    init, save, reset: function () { state = GHP.createSeed(); save(); },
    getState: function () { init(); return state; },
    currentUser, getUser, getArticle, getComment, roleName, statusName,
    log,
    login, logout, register, updateProfile,
    authCheck, roleCheck, logAuthFail, logPageAuthFail, logPageView,
    dryBreakdown, dryScore,
    recommendedArticles, followFeed, userArticles, articleComments, sortedPublished,
    toggleLike, toggleCollect, addComment, deleteComment, toggleFollow, reportTarget,
    saveArticle, autoSaveDraft, getEditorTemp, findArticleForEdit, deleteArticle, appealArticle,
    reviewQueue, reviewApprove, reviewReject, takedownArticle, resolveReport,
    toggleUserStatus, changeRole,
    saveDryWeights, saveRecommendMode, addSensitiveWord, removeSensitiveWord, saveAntiSpamRules,
    simulateBrush, simulateRepeatComment, simulateFakeRead, appealAnomaly, resolvePenaltyAppeal,
    myNotifications, unreadCount, markRead, markAllRead,
    search, suggest,
    profileStats, isFollowing, earningsOf,
    realUsers, simulatedUserCount, getLogs, logTypes,
    simulateSecurity,
    REPORT_REASONS,
  };
  // 启动时加载
  init();
})();
