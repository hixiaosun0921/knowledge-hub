// 干货铺原型 - 页面渲染（纯函数，返回 HTML 字符串）
(function () {
  const GHP = (window.GHP = window.GHP || {});
  const U = GHP.UI;

  // 跨模块共享的界面状态
  const ctx = (GHP.ctx = GHP.ctx || {
    editor: null,
    replyTarget: null,
    logFilter: { type: '', result: '', user: '', keyword: '' },
    expandedLogId: null,
    lastSecurityResult: null,
    simArticleId: '',
  });

  const ADMIN_PAGES = [
    { key: 'review', label: '审核工作台', href: '#/admin/review', roles: ['auditor', 'admin'] },
    { key: 'ops', label: '运营后台', href: '#/admin/ops', roles: ['operator', 'admin'] },
    { key: 'risk', label: '风控中心', href: '#/admin/risk', roles: ['operator', 'admin'] },
    { key: 'accounts', label: '账号与权限', href: '#/admin/accounts', roles: ['admin'] },
    { key: 'logs', label: '操作日志', href: '#/admin/logs', roles: ['admin'] },
    { key: 'security', label: '安全自测', href: '#/admin/security', roles: ['admin'] },
  ];
  GHP.ADMIN_PAGES = ADMIN_PAGES;

  function statusBadge(a) {
    const map = {
      draft: ['st-draft', '草稿'], pending: ['st-pending', '审核中'], published: ['st-published', '已发布'],
      offline: ['st-offline', '已下架'], appealing: ['st-appealing', '申诉中'], deleted: ['st-deleted', '已删除'],
    };
    const m = map[a.status] || ['st-draft', a.status];
    let extra = '';
    if (a.status === 'published' && a.pendingEdit) extra = ' <span class="status-badge st-pending">编辑重审中</span>';
    return '<span class="status-badge ' + m[0] + '">' + m[1] + '</span>' + extra;
  }
  function rolePill(user) {
    if (!user) return '';
    const map = { admin: 'rp-admin', auditor: 'rp-auditor', operator: 'rp-operator', user: 'rp-user' };
    return '<span class="role-pill ' + (map[user.role] || 'rp-user') + '">' + GHP.Store.roleName(user.role) + '</span>';
  }

  function adminTabs(active) {
    const S = GHP.Store;
    const me = S.currentUser();
    // 只展示当前角色有权访问的入口，不向无权用户暴露其他后台功能
    const visible = ADMIN_PAGES.filter((p) => me && p.roles.includes(me.role));
    if (!visible.length) return '';
    return '<div class="admin-tabs">' + visible.map((p) =>
      '<a class="admin-tab ' + (active === p.key ? 'active' : '') + '" href="' + p.href + '">' + p.label + '</a>'
    ).join('') + '</div>';
  }

  function forbidden(title, desc, isAdmin) {
    return (isAdmin ? adminTabs('') : '') +
      '<div class="card forbidden-card"><div class="forbidden-code">' + U.esc(title) + '</div><p>' + U.esc(desc) + '</p>' +
      '<p class="muted">本次访问已被拒绝并写入操作日志（类型：安全）。</p>' +
      '<a class="btn btn-primary" href="#/home/recommend">返回首页</a></div>';
  }

  function notFound(desc) {
    return '<div class="card empty-state"><div class="empty-icon">🧭</div><h3>页面不存在</h3><p class="muted">' + U.esc(desc || '你访问的内容不存在或已被删除。') + '</p><a class="btn btn-primary" href="#/home/recommend">返回首页</a></div>';
  }

  function loginPrompt(title, desc, actionLabel) {
    return '<div class="card empty-state"><div class="empty-icon">🔐</div><h3>' + U.esc(title) + '</h3><p class="muted">' + U.esc(desc) + '</p>' +
      '<button class="btn btn-primary" data-action="open-login">' + U.esc(actionLabel || '登录 / 注册') + '</button></div>';
  }

  // ---------- 文章卡片 ----------
  function articleCard(a, opts) {
    opts = opts || {};
    const S = GHP.Store;
    const author = S.getUser(a.authorId) || { nickname: '未知用户', avatar: '👤' };
    const score = S.dryScore(a);
    return '<article class="card article-card">' +
      '<div class="card-top">' +
        '<a class="author-mini" href="#/user/' + a.authorId + '"><span class="avatar avatar-sm">' + U.esc(author.avatar) + '</span><span>' + U.esc(author.nickname) + '</span></a>' +
        '<span class="dot">·</span><span class="muted small">' + U.fmtTime(opts.timeField ? a[opts.timeField] : (a.publishedAt || a.updatedAt || a.createdAt)) + '</span>' +
        (opts.showStatus ? ' ' + statusBadge(a) : '') +
      '</div>' +
      '<a class="article-title" href="#/article/' + a.id + '">' + U.esc(a.title) + '</a>' +
      '<p class="excerpt">' + U.esc(U.plainExcerpt(a.content, 86)) + '</p>' +
      '<div class="tags">' + (a.tags || []).map((t) => '<a class="tag" href="#/search?q=' + encodeURIComponent(t) + '">#' + U.esc(t) + '</a>').join('') + '</div>' +
      '<div class="card-foot">' +
        '<span class="foot-item" title="干货值">🔥 干货值 <strong>' + score + '</strong></span>' +
        '<span class="foot-item">👁 ' + (a.stats.views || 0) + '</span>' +
        '<span class="foot-item">👍 ' + (a.stats.likeCount || 0) + '</span>' +
        '<span class="foot-item">⭐ ' + (a.stats.collectCount || 0) + '</span>' +
        '<span class="foot-item">💬 ' + (a.stats.commentCount || 0) + '</span>' +
        (opts.actions ? '<span class="foot-actions">' + opts.actions + '</span>' : '') +
      '</div>' +
    '</article>';
  }

  function homeSidebar() {
    const S = GHP.Store;
    const state = S.getState();
    const tagCount = {};
    S.recommendedArticles().forEach((a) => (a.tags || []).forEach((t) => { tagCount[t] = (tagCount[t] || 0) + 1; }));
    const hotTags = Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a]).slice(0, 10);
    const modeNames = { dryScore: '按干货值降序', balanced: '干货值 + 新作加权', newest: '最新发布优先' };
    return '<aside class="sidebar">' +
      '<div class="card side-card"><h4>📌 推荐规则</h4><p class="muted small">当前排序：<b>' + (modeNames[state.config.recommend.mode] || state.config.recommend.mode) + '</b>。干货值由有效阅读、完读率、停留时长、收藏、点赞、评论、作者历史、举报扣分与时间衰减实时计算，权重可在运营后台配置。</p></div>' +
      '<div class="card side-card"><h4>🏷 热门标签</h4><div class="tags">' + hotTags.map((t) => '<a class="tag" href="#/search?q=' + encodeURIComponent(t) + '">#' + U.esc(t) + '</a>').join('') + '</div></div>' +
      '<div class="card side-card"><h4>🧪 原型演示</h4><p class="muted small">演示账号密码均为 <code>123456</code>：普通用户 demo、作者 author、审核员 auditor、运营 operator、管理员 admin。登录后可切换角色体验审核、运营、风控、日志与安全自测。</p><button class="btn btn-sm" data-action="open-login">切换演示账号</button></div>' +
    '</aside>';
  }

  function home(route, tab) {
    const S = GHP.Store;
    tab = tab || 'recommend';
    const me = S.currentUser();
    const tabs = '<div class="tabs home-tabs">' +
      '<a class="tab ' + (tab === 'recommend' ? 'active' : '') + '" href="#/home/recommend">推荐</a>' +
      '<a class="tab ' + (tab === 'follow' ? 'active' : '') + '" href="#/home/follow">关注</a>' +
      '<a class="tab ' + (tab === 'mine' ? 'active' : '') + '" href="#/home/mine">我的</a>' +
      '</div>';

    if ((tab === 'follow' || tab === 'mine') && !me) {
      return '<div class="page-grid"><div>' + tabs + loginPrompt('登录后查看' + (tab === 'follow' ? '关注流' : '我的内容'), tab === 'follow' ? '关注喜欢的作者，这里会聚合他们发布的最新干货。' : '查看我发布的文章、草稿和审核状态。') + '</div>' + homeSidebar() + '</div>';
    }

    let list;
    if (tab === 'follow') list = S.followFeed();
    else if (tab === 'mine') list = S.userArticles(me.id, true);
    else list = S.recommendedArticles();

    let listHtml = '';
    if (!list.length) {
      if (tab === 'follow') listHtml = '<div class="card empty">你还没有关注任何作者，<a href="#/home/recommend">去推荐页逛逛</a>，关注后他们的干货会出现在这里。</div>';
      else if (tab === 'mine') listHtml = '<div class="card empty">你还没有文章，<button class="link-btn" data-action="new-article">写第一篇干货</button></div>';
      else listHtml = '<div class="card empty">暂时没有已发布的文章。</div>';
    } else {
      listHtml = list.map((a) => {
        let actions = '';
        if (tab === 'mine' && a.status !== 'appealing' && a.status !== 'deleted') {
          actions = '<a class="btn btn-sm" href="#/editor/' + a.id + '">编辑</a>';
        }
        return articleCard(a, { showStatus: tab === 'mine', actions, timeField: tab === 'mine' ? 'updatedAt' : 'publishedAt' });
      }).join('');
    }

    let tip = '';
    if (tab === 'recommend') tip = '<div class="list-head"><h2>推荐</h2><span class="muted small">按干货值实时排序，越有用越靠前</span></div>';
    else if (tab === 'follow') tip = '<div class="list-head"><h2>关注</h2><span class="muted small">你关注作者的最新文章</span></div>';
    else tip = '<div class="list-head"><h2>我的</h2><span class="muted small">包含草稿、审核中、已发布、已下架、申诉中的全部文章</span></div>';

    return '<div class="page-grid"><div>' + tabs + tip + listHtml + '</div>' + homeSidebar() + '</div>';
  }

  // ---------- 文章详情 ----------
  function offlineCollected(a) {
    return '<div class="card empty-state"><div class="empty-icon">📦</div><h3>内容已下架</h3>' +
      '<p class="muted">你收藏的文章《' + U.esc(a.title) + '》已被下架' + (a.offlinedReason ? '：' + U.esc(a.offlinedReason) : '') + '。</p>' +
      '<a class="btn btn-primary" href="#/home/recommend">返回首页</a></div>';
  }

  function commentNode(c, replies, article) {
    const S = GHP.Store;
    const me = S.currentUser();
    if (c.deleted) {
      return '<div class="comment comment-deleted"><span class="muted">该评论已被删除</span></div>';
    }
    const u = S.getUser(c.userId) || { nickname: '用户', avatar: '👤' };
    const canDel = me && (me.id === c.userId || me.role === 'admin' || me.role === 'auditor');
    const repliesHtml = (replies && replies.length)
      ? '<div class="comment-replies">' + replies.map((r) => {
          const ru = S.getUser(r.userId) || { nickname: '用户', avatar: '👤' };
          if (r.deleted) return '<div class="comment comment-deleted"><span class="muted">该回复已被删除</span></div>';
          const rCanDel = me && (me.id === r.userId || me.role === 'admin' || me.role === 'auditor');
          return '<div class="comment comment-reply" id="c-' + r.id + '">' +
            '<div class="comment-head"><a class="avatar avatar-sm" href="#/user/' + r.userId + '">' + U.esc(ru.avatar) + '</a>' +
            '<a class="comment-user" href="#/user/' + r.userId + '">' + U.esc(ru.nickname) + '</a>' +
            '<span class="muted small">' + U.fmtTime(r.createdAt) + '</span></div>' +
            '<div class="comment-body">' + (r.replyToNickname ? '<span class="muted">回复 @' + U.esc(r.replyToNickname) + '：</span>' : '') + U.commentContent(r.content) + '</div>' +
            '<div class="comment-actions"><button class="link-btn" data-action="set-reply" data-id="' + r.id + '" data-nick="' + U.esc(ru.nickname) + '">回复</button>' +
            '<button class="link-btn" data-action="report-comment" data-id="' + r.id + '">举报</button>' +
            (rCanDel ? '<button class="link-btn danger" data-action="delete-comment" data-id="' + r.id + '">删除</button>' : '') +
            '</div></div>';
        }).join('') + '</div>' : '';
    return '<div class="comment" id="c-' + c.id + '">' +
      '<div class="comment-head"><a class="avatar avatar-sm" href="#/user/' + c.userId + '">' + U.esc(u.avatar) + '</a>' +
      '<a class="comment-user" href="#/user/' + c.userId + '">' + U.esc(u.nickname) + '</a>' +
      '<span class="muted small">' + U.fmtTime(c.createdAt) + '</span></div>' +
      '<div class="comment-body">' + (c.replyToNickname ? '<span class="muted">回复 @' + U.esc(c.replyToNickname) + '：</span>' : '') + U.commentContent(c.content) + '</div>' +
      '<div class="comment-actions"><button class="link-btn" data-action="set-reply" data-id="' + c.id + '" data-nick="' + U.esc(u.nickname) + '">回复</button>' +
      '<button class="link-btn" data-action="report-comment" data-id="' + c.id + '">举报</button>' +
      (canDel ? '<button class="link-btn danger" data-action="delete-comment" data-id="' + c.id + '">删除</button>' : '') +
      '</div>' + repliesHtml + '</div>';
  }

  function article(id) {
    const S = GHP.Store;
    const me = S.currentUser();
    const a = S.getArticle(id);
    if (!a || a.status === 'deleted') return notFound('文章不存在或已删除');
    const isAuthor = !!me && me.id === a.authorId;
    const isStaff = !!me && ['auditor', 'operator', 'admin'].includes(me.role);
    const publicView = a.status === 'published';

    if (!publicView && !isAuthor && !isStaff) {
      if (a.status === 'offline' && me && a.collectedBy.includes(me.id)) return offlineCollected(a);
      return '<div class="card empty-state"><div class="empty-icon">🚫</div><h3>文章暂不可见</h3><p class="muted">该文章已下架或尚未公开发布。</p><a class="btn btn-primary" href="#/home/recommend">返回首页</a></div>';
    }

    const author = S.getUser(a.authorId) || { nickname: '未知用户', avatar: '👤', bio: '' };
    const hasPendingEdit = a.status === 'published' && !!a.pendingEdit;
    const mdDoc = U.md(a.content);
    const bd = S.dryBreakdown(a);
    const liked = me ? a.likedBy.includes(me.id) : (S.getState().guestLikes || []).includes(a.id);
    const collected = me ? a.collectedBy.includes(me.id) : false;
    const following = S.isFollowing(a.authorId);

    // 状态提示条
    let statusNotice = '';
    if (a.status === 'draft') statusNotice = '<div class="notice notice-info"><b>草稿</b>：仅自己可见，尚未提交审核。' + (isAuthor ? ' 可继续编辑或提交审核。' : '（工作人员内部预览）') + '</div>';
    else if (a.status === 'pending') statusNotice = '<div class="notice notice-info"><b>审核中</b>：仅自己与审核人员可见，审核通过后才会公开出现在首页与搜索结果中。' + (isAuthor ? ' <a href="#/editor/' + a.id + '">修改并重新提交</a>' : '（内部预览）') + '</div>';
    else if (a.status === 'offline') {
      statusNotice = '<div class="notice notice-danger"><b>已下架</b>：' + U.esc(a.offlinedReason || '违反社区规范') + '。' +
        (isAuthor ? ' <button class="btn btn-sm btn-warn" data-action="appeal-article" data-id="' + a.id + '">发起申诉</button> <a class="btn btn-sm" href="#/editor/' + a.id + '">编辑文章</a>' : '（工作人员内部预览）') + '</div>';
    } else if (a.status === 'appealing') {
      statusNotice = '<div class="notice notice-warn"><b>申诉中</b>：等待审核员处理，申诉期间文章不对外展示。<br><span class="small">申诉理由：' + U.esc(a.appealReason || '') + '</span></div>';
    }
    if (hasPendingEdit) {
      statusNotice += '<div class="notice notice-warn"><b>编辑重审中</b>：新版本正在审核，审核期间旧版本继续可见，通过后自动替换。</div>';
    }
    if (!publicView && isStaff && !isAuthor) {
      statusNotice += '<div class="notice notice-info">内部预览：当前以 ' + U.esc(S.roleName(me.role)) + ' 身份查看非公开文章，普通用户看不到此内容。</div>';
    }

    // 待审核新版本预览
    let pendingEditBlock = '';
    if (hasPendingEdit && (isAuthor || isStaff)) {
      const pe = a.pendingEdit;
      const peMd = U.md(pe.content);
      pendingEditBlock = '<details class="card pending-edit-card"><summary>查看待审核的新版本（' + U.esc(pe.title) + '）</summary>' +
        '<div class="tags">' + (pe.tags || []).map((t) => '<span class="tag">#' + U.esc(t) + '</span>').join('') + '</div>' +
        '<div class="article-body">' + peMd.html + '</div></details>';
    }

    // 目录
    const tocHtml = mdDoc.toc.length
      ? mdDoc.toc.map((t) => '<button type="button" class="toc-link toc-l' + t.level + '" data-action="scroll-to" data-target="' + t.id + '">' + U.esc(t.text) + '</button>').join('')
      : '<span class="muted small">正文暂无小标题</span>';

    // 评论区（仅已发布文章可评论）
    let commentsHtml = '';
    if (publicView) {
      const all = S.articleComments(a.id);
      const tops = all.filter((c) => !c.parentId);
      const repliesOf = (cid) => all.filter((c) => c.parentId === cid);
      const rt = ctx.replyTarget && ctx.replyTarget.articleId === a.id ? ctx.replyTarget : null;
      const formHtml = me
        ? '<form class="comment-form" data-form="comment" data-article="' + a.id + '">' +
            (rt ? '<div class="replying">回复 <b>@' + U.esc(rt.nickname) + '</b> <button type="button" class="link-btn" data-action="cancel-reply">取消</button></div>' : '') +
            '<textarea name="content" class="input" rows="3" placeholder="' + (rt ? '回复 @' + U.esc(rt.nickname) + '：' : '写下你的评论，支持 @昵称 提醒对方…') + '" required></textarea>' +
            '<div class="form-row-end"><span class="muted small">以 ' + U.esc(me.nickname) + ' 身份评论</span><button class="btn btn-primary" type="submit">' + (rt ? '发布回复' : '发表评论') + '</button></div>' +
          '</form>'
        : '<div class="comment-login-hint"><button class="btn" data-action="require-login" data-label="评论" data-method="POST" data-path="/api/articles/' + a.id + '/comments">登录后参与评论</button><span class="muted small">游客可以点赞（登录后继承），收藏 / 评论 / 举报需登录</span></div>';
      const listHtml = tops.length
        ? tops.map((c) => commentNode(c, repliesOf(c.id), a)).join('')
        : '<div class="empty small muted">还没有评论，来抢沙发吧。</div>';
      commentsHtml = '<section class="card comments-card" id="comments"><h3>评论 <span class="muted">' + all.filter((c) => !c.deleted).length + '</span></h3>' + formHtml + '<div class="comment-list">' + listHtml + '</div></section>';
    }

    const actionBar = publicView
      ? '<div class="action-bar">' +
          '<button class="btn ' + (liked ? 'btn-active' : '') + '" data-action="like" data-id="' + a.id + '">👍 点赞 <span>' + a.stats.likeCount + '</span></button>' +
          '<button class="btn ' + (collected ? 'btn-active' : '') + '" data-action="collect" data-id="' + a.id + '">⭐ 收藏 <span>' + a.stats.collectCount + '</span></button>' +
          '<button class="btn" data-action="report-article" data-id="' + a.id + '">🚩 举报</button>' +
          (isAuthor && a.status !== 'appealing' ? '<a class="btn" href="#/editor/' + a.id + '">✏️ 编辑</a>' : '') +
        '</div>' +
        (!me ? '<div class="muted small action-tip">游客可以点赞（登录后自动继承到账号）；收藏、评论、举报需先登录。</div>' : '')
      : '';

    return statusNotice +
      '<div class="article-layout">' +
        '<div class="article-main">' +
          '<article class="card article-full">' +
            '<div class="article-topline">' + (a.tags || []).map((t) => '<a class="tag" href="#/search?q=' + encodeURIComponent(t) + '">#' + U.esc(t) + '</a>').join('') + ' ' + statusBadge(a) + '</div>' +
            '<h1 class="article-h1">' + U.esc(a.title) + '</h1>' +
            '<div class="article-meta muted small">发布于 ' + U.fmtFull(a.publishedAt || a.createdAt) + ' · 最近更新 ' + U.fmtTime(a.updatedAt) + ' · 阅读 ' + a.stats.views + '</div>' +
            '<div class="author-row">' +
              '<a class="author-mini" href="#/user/' + a.authorId + '"><span class="avatar">' + U.esc(author.avatar) + '</span>' +
                '<span><strong>' + U.esc(author.nickname) + '</strong> ' + rolePill(author) + '<br><span class="muted small">' + U.esc(author.bio || '') + '</span></span></a>' +
              (!isAuthor ? '<button class="btn btn-sm ' + (following ? '' : 'btn-primary') + '" data-action="follow" data-id="' + a.authorId + '">' + (following ? '已关注' : '＋ 关注') + '</button>' : '<a class="btn btn-sm" href="#/user/' + a.authorId + '">我的主页</a>') +
            '</div>' +
            '<div class="article-body">' + mdDoc.html + '</div>' +
            actionBar +
          '</article>' +
          pendingEditBlock +
          '<div class="card score-inline"><b>🔥 当前干货值：' + bd.total + '</b><span class="muted small">（有效阅读 ' + bd.effRead + ' · 收藏 ' + a.stats.collectCount + ' · 点赞 ' + a.stats.likeCount + ' · 评论 ' + a.stats.commentCount + ' · 扣分 ' + bd.reportPenalty + '）</span></div>' +
          commentsHtml +
        '</div>' +
        '<aside class="article-side">' +
          '<div class="card side-card toc-card"><h4>📑 目录</h4><div class="toc">' + tocHtml + '</div></div>' +
          '<div class="card side-card"><h4>🔥 干货值构成</h4><div class="score-big">' + bd.total + '</div>' +
            '<ul class="breakdown">' +
              '<li><span>有效阅读</span><b>+' + bd.read + '</b></li>' +
              '<li><span>停留时长</span><b>+' + bd.stay + '</b></li>' +
              '<li><span>收藏</span><b>+' + bd.collect + '</b></li>' +
              '<li><span>点赞</span><b>+' + bd.like + '</b></li>' +
              '<li><span>评论互动</span><b>+' + bd.comment + '</b></li>' +
              '<li><span>作者历史表现</span><b>+' + bd.author + '</b></li>' +
              (bd.reportPenalty ? '<li><span>被举报扣分</span><b class="neg">-' + bd.reportPenalty + '</b></li>' : '') +
              '<li><span>时间衰减（' + bd.days + ' 天）</span><b>×' + bd.decay + '</b></li>' +
            '</ul>' +
            '<p class="muted small">权重由运营在后台配置，实时生效。</p>' +
          '</div>' +
        '</aside>' +
      '</div>';
  }

  // ---------- 个人主页 ----------
  function userPage(id) {
    const S = GHP.Store;
    const user = S.getUser(id);
    if (!user) return notFound('用户不存在');
    const me = S.currentUser();
    const isMe = !!me && me.id === user.id;
    const stats = S.profileStats(id);
    const arts = S.userArticles(id, isMe);
    const following = S.isFollowing(id);
    const joined = new Date(user.joinedAt).toLocaleDateString('zh-CN');

    let actionBtn = '';
    if (isMe) actionBtn = '<button class="btn" data-action="edit-profile">编辑资料</button>';
    else actionBtn = '<button class="btn ' + (following ? '' : 'btn-primary') + '" data-action="follow" data-id="' + user.id + '">' + (following ? '已关注' : '＋ 关注') + '</button>';

    let earningsHtml = '';
    if (isMe) {
      const e = S.earningsOf(user.id);
      earningsHtml = '<div class="card"><h3>💰 创作收益 <span class="muted small">虚拟币，仅展示</span></h3>' +
        '<div class="earn-summary"><div><span class="muted small">当前余额</span><div class="score-big">' + e.balance + ' <span class="small muted">虚拟币</span></div></div>' +
        '<div class="muted small">按有效阅读结算：每 100 次有效阅读（阅读数 × 完读率）发放 1 虚拟币，不要求提现、退款、负余额逻辑。</div></div>' +
        (e.items.length
          ? '<div class="table-wrap"><table class="table"><thead><tr><th>文章</th><th>有效阅读</th><th>虚拟币</th><th>结算时间</th><th>状态</th></tr></thead><tbody>' +
            e.items.map((it) => '<tr><td><a href="#/article/' + it.articleId + '">' + U.esc(it.title) + '</a></td><td>' + it.effReads + '</td><td><b>+' + it.amount + '</b></td><td>' + U.fmtFull(it.date) + '</td><td>' + S.statusName(it.status) + '</td></tr>').join('') +
            '</tbody></table></div>'
          : '<div class="empty small muted">暂无收益明细，发布文章并通过审核后按有效阅读结算。</div>') +
        '</div>';
    }

    const listHtml = arts.length
      ? arts.map((a) => {
          let actions = '';
          if (isMe && a.status !== 'appealing' && a.status !== 'deleted') actions = '<a class="btn btn-sm" href="#/editor/' + a.id + '">编辑</a>';
          return articleCard(a, { showStatus: isMe, actions, timeField: 'updatedAt' });
        }).join('')
      : '<div class="card empty">' + (isMe ? '你还没有文章，<button class="link-btn" data-action="new-article">去写一篇</button>' : '该作者还没有公开发布的文章。') + '</div>';

    return '<div class="card profile-head">' +
        '<div class="profile-avatar">' + U.esc(user.avatar) + '</div>' +
        '<div class="profile-info">' +
          '<h2>' + U.esc(user.nickname) + ' ' + rolePill(user) + (user.status !== 'active' ? ' <span class="status-badge st-offline">已封禁</span>' : '') + '</h2>' +
          '<div class="muted">@' + U.esc(user.username) + ' · 加入于 ' + joined + '</div>' +
          '<p class="profile-bio">' + U.esc(user.bio || '这个人很懒，还没有写简介。') + '</p>' +
          '<div class="profile-stats"><span>文章 <b>' + stats.articleCount + '</b></span><span>获赞 <b>' + stats.likes + '</b></span><span>粉丝 <b>' + stats.fans + '</b></span><span>关注 <b>' + stats.following + '</b></span><span>历史表现分 <b>' + (user.authorHistory || 50) + '</b></span></div>' +
        '</div>' +
        '<div class="profile-actions">' + actionBtn + '</div>' +
      '</div>' +
      earningsHtml +
      '<div class="list-head"><h2>' + (isMe ? '我的文章' : 'TA 的文章') + '</h2><span class="muted small">' + (isMe ? '含草稿、审核中、已下架等全部状态' : '仅展示已发布文章') + '</span></div>' +
      listHtml;
  }

  // ---------- 通知 ----------
  function notificationsPage() {
    const S = GHP.Store;
    const me = S.currentUser();
    if (!me) return loginPrompt('请先登录', '登录后查看你的点赞、评论、回复、@ 与审核结果通知。');
    const list = S.myNotifications();
    const icons = { like: '👍', collect: '⭐', comment: '💬', reply: '↩️', mention: '📣', review: '✅', takedown: '⚠️', follow: '➕' };
    const unread = list.filter((n) => !n.read).length;
    const items = list.length
      ? list.map((n) => '<a class="notification-item ' + (n.read ? '' : 'unread') + '" href="#/notifications" data-action="open-notification" data-id="' + n.id + '" data-link="' + U.esc(n.link || '') + '">' +
          '<span class="notif-icon">' + (icons[n.type] || '🔔') + '</span>' +
          '<span class="notif-main"><span class="notif-text">' + U.esc(n.text) + '</span><span class="muted small">' + U.fmtTime(n.createdAt) + '</span></span>' +
          (n.read ? '' : '<span class="unread-dot"></span>') +
        '</a>').join('')
      : '<div class="empty muted">暂无通知</div>';
    return '<div class="list-head"><h2>通知 ' + (unread ? '<span class="muted small">' + unread + ' 条未读</span>' : '') + '</h2>' +
      (unread ? '<button class="btn btn-sm" data-action="mark-all-read">全部标为已读</button>' : '') + '</div>' +
      '<div class="card notif-card">' + items + '</div>';
  }

  // ---------- 搜索 ----------
  function searchPage(route) {
    const S = GHP.Store;
    const q = (route.query.q || '').trim();
    if (!q) {
      return '<div class="card empty-state"><div class="empty-icon">🔎</div><h3>搜索干货</h3>' +
        '<p class="muted">支持标题、正文、标签；中文分词、同义词与拼音（试试 <code>kaoyan</code>、<code>研究生考试</code>、<code>求职</code>）。</p>' +
        '<div class="tags center">' + ['考研', '研究生考试', 'kaoyan', 'Java', '求职', '副业', '学习'].map((t) => '<a class="tag" href="#/search?q=' + encodeURIComponent(t) + '">' + t + '</a>').join('') + '</div></div>';
    }
    const res = S.search(q);
    const list = res.articles;
    const me = S.currentUser();
    const listHtml = list.length
      ? list.map((a) => {
          const author = S.getUser(a.authorId) || { nickname: '未知用户', avatar: '👤' };
          const own = me && me.id === a.authorId && a.status !== 'published';
          return '<article class="card article-card">' +
            '<div class="card-top"><a class="author-mini" href="#/user/' + a.authorId + '"><span class="avatar avatar-sm">' + U.esc(author.avatar) + '</span><span>' + U.esc(author.nickname) + '</span></a>' +
            '<span class="dot">·</span><span class="muted small">' + U.fmtTime(a.publishedAt || a.updatedAt) + '</span>' + (own ? ' ' + statusBadge(a) + ' <span class="muted small">仅自己可见</span>' : '') + '</div>' +
            '<a class="article-title" href="#/article/' + a.id + '">' + U.highlight(a.title, res.expanded) + '</a>' +
            '<p class="excerpt">' + U.highlight(U.plainExcerpt(a.content, 100), res.expanded) + '</p>' +
            '<div class="tags">' + (a.tags || []).map((t) => '<a class="tag" href="#/search?q=' + encodeURIComponent(t) + '">#' + U.esc(t) + '</a>').join('') + '</div>' +
            '<div class="card-foot"><span class="foot-item">🔥 干货值 <strong>' + S.dryScore(a) + '</strong></span><span class="foot-item">👁 ' + a.stats.views + '</span><span class="foot-item">👍 ' + a.stats.likeCount + '</span><span class="foot-item">⭐ ' + a.stats.collectCount + '</span></div>' +
          '</article>';
        }).join('')
      : '<div class="card empty">没有找到与「' + U.esc(q) + '」相关的公开文章。<span class="muted small">草稿、审核中、下架的文章不会出现在别人的搜索结果里。</span></div>';
    return '<div class="search-head"><h2>搜索「' + U.esc(q) + '」</h2><div class="muted small">共 ' + list.length + ' 条结果 · 已扩展检索词：' + U.esc(res.expanded.join(' / ')) + ' · 已按可见性过滤非公开内容</div></div>' + listHtml;
  }

  // ---------- 后台：审核工作台 ----------
  function adminReview() {
    const S = GHP.Store;
    const state = S.getState();
    const queue = S.reviewQueue();
    const pendingReports = state.reports.filter((r) => r.status === 'pending');
    const handledReports = state.reports.filter((r) => r.status !== 'pending').slice(0, 8);

    let queueHtml = '';
    if (!queue.length) {
      queueHtml = '<div class="card empty">审核队列为空 🎉</div>';
    } else {
      queueHtml = queue.map((item) => {
        const a = item.article;
        const author = S.getUser(a.authorId) || { nickname: '未知用户' };
        const pTag = '<span class="priority-tag p' + item.priority + '">' + (item.priority === 1 ? '优先 1 · 新发布' : item.priority === 2 ? '优先 2 · 编辑重审' : '优先 3 · 申诉') + '</span>';
        let extra = '';
        if (item.kind === '编辑重审' && item.pendingEdit) {
          const peDoc = U.md(item.pendingEdit.content);
          extra = '<div class="muted small">待审新版本标题：<b>' + U.esc(item.pendingEdit.title) + '</b> · 标签：' + U.esc((item.pendingEdit.tags || []).join('、')) + '</div>' +
            '<details><summary>查看新版本正文</summary><div class="preview-box article-body">' + peDoc.html + '</div></details>' +
            '<div class="muted small">规则：编辑重审期间旧版本继续可见，通过后替换为新版本；驳回则保留旧版本。</div>';
        } else if (item.kind === '申诉') {
          extra = '<div class="notice notice-warn">作者申诉理由：' + U.esc(a.appealReason || '') + '</div><div class="muted small">原下架原因：' + U.esc(a.offlinedReason || '-') + '</div>';
        } else {
          extra = '<div class="excerpt">' + U.esc(U.plainExcerpt(a.content, 140)) + '</div>';
        }
        return '<div class="card review-item">' +
          '<div class="review-top">' + pTag + ' <strong>' + U.esc(a.status === 'pending' ? a.title : (a.pendingEdit ? a.pendingEdit.title : a.title)) + '</strong>' +
            (item.hits.length ? ' <span class="status-badge st-offline">命中敏感词：' + U.esc(item.hits.join('、')) + '</span>' : '') + '</div>' +
          '<div class="muted small">作者：' + U.esc(author.nickname) + ' · 提交时间：' + U.fmtFull(item.submittedAt) + ' · 当前状态：' + S.statusName(a.status) + ' · 标签：' + U.esc((a.tags || []).join('、')) + '</div>' +
          extra +
          '<div class="row gap">' +
            '<button class="btn btn-primary" data-action="review-approve" data-id="' + a.id + '">' + (item.kind === '申诉' ? '申诉通过并恢复' : '通过') + '</button>' +
            '<button class="btn btn-danger" data-action="review-reject" data-id="' + a.id + '">驳回</button>' +
            '<a class="btn" href="#/article/' + a.id + '">查看文章</a>' +
          '</div>' +
        '</div>';
      }).join('');
    }

    let reportsHtml = '';
    if (!pendingReports.length) reportsHtml = '<div class="card empty">暂无待处理举报</div>';
    else {
      reportsHtml = pendingReports.map((r) => {
        const reporter = S.getUser(r.reporterId) || { nickname: '用户' };
        let target = '';
        if (r.targetType === 'article') {
          const a = S.getArticle(r.targetId);
          target = a ? '<a href="#/article/' + a.id + '">文章《' + U.esc(a.title) + '》</a> <span class="muted small">（作者：' + U.esc((S.getUser(a.authorId) || {}).nickname || '-') + '，状态：' + S.statusName(a.status) + '）</span>' : '文章 ' + r.targetId;
        } else {
          const c = S.getComment(r.targetId);
          const ca = c ? S.getArticle(c.articleId) : null;
          target = c ? '评论「' + U.esc(c.content.slice(0, 40)) + '」 on <a href="#/article/' + c.articleId + '">《' + U.esc(ca ? ca.title : c.articleId) + '》</a>' : '评论 ' + r.targetId;
        }
        return '<div class="card review-item">' +
          '<div class="review-top"><span class="priority-tag p3">举报</span> <strong>' + U.esc(r.reason) + '</strong></div>' +
          '<div class="small">举报对象：' + target + '</div>' +
          '<div class="muted small">举报人：' + U.esc(reporter.nickname) + ' · 时间：' + U.fmtFull(r.createdAt) + (r.detail ? ' · 说明：' + U.esc(r.detail) : '') + '</div>' +
          '<div class="row gap">' +
            '<button class="btn btn-primary" data-action="resolve-report" data-id="' + r.id + '" data-upheld="1">举报成立（下架 / 删除内容）</button>' +
            '<button class="btn" data-action="resolve-report" data-id="' + r.id + '" data-upheld="0">驳回举报</button>' +
          '</div>' +
        '</div>';
      }).join('');
    }

    const handledHtml = handledReports.length
      ? '<div class="table-wrap"><table class="table"><thead><tr><th>对象</th><th>原因</th><th>处理结果</th><th>处理人</th><th>时间</th></tr></thead><tbody>' +
        handledReports.map((r) => {
          const h = S.getUser(r.handledBy);
          const obj = r.targetType === 'article' ? ('文章 ' + r.targetId) : ('评论 ' + r.targetId);
          return '<tr><td>' + obj + '</td><td>' + U.esc(r.reason) + '</td><td>' + U.esc(r.result || (r.status === 'rejected' ? '驳回举报' : '已处理')) + '</td><td>' + U.esc(h ? h.nickname : '-') + '</td><td>' + U.fmtFull(r.handledAt) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty small muted">暂无已处理举报</div>';

    return adminTabs('review') +
      '<div class="page-head"><h2>审核工作台</h2><span class="muted small">队列优先级：新发布 &gt; 编辑重审 &gt; 申诉</span></div>' +
      '<h3 class="section-title">审核队列（' + queue.length + '）</h3>' + queueHtml +
      '<h3 class="section-title">待处理举报（' + pendingReports.length + '）</h3>' + reportsHtml +
      '<h3 class="section-title">已处理举报</h3>' + handledHtml;
  }

  // ---------- 后台：运营配置 ----------
  function adminOps() {
    const S = GHP.Store;
    const cfg = S.getState().config;
    const w = cfg.dryWeights;
    const fields = [
      ['read', '有效阅读系数', '系数 × log10(1 + 阅读数 × 完读率)'],
      ['stay', '停留时长系数', '系数 × (平均停留秒数 / 60)'],
      ['collect', '收藏系数', '系数 × 收藏数 × 0.1'],
      ['like', '点赞系数', '系数 × 点赞数 × 0.05'],
      ['comment', '评论互动系数', '系数 × 评论数 × 0.2'],
      ['author', '作者历史表现系数', '系数 × 作者历史分 × 0.1'],
      ['report', '被举报扣分系数', '系数 × 有效举报扣分次数'],
      ['decay', '发布时间衰减系数', '最终得分 × 1 / (1 + 系数 × 发布天数)'],
    ];
    const weightsForm = '<form class="card" data-form="dry-weights">' +
      '<h3>干货值权重配置</h3><p class="muted small">权重不写死在代码里，保存后所有文章干货值与首页推荐实时重算。</p>' +
      '<div class="weight-grid">' + fields.map((f) => '<label class="field"><span>' + f[1] + '</span><input class="input" type="number" step="0.01" min="0" name="' + f[0] + '" value="' + w[f[0]] + '"><small class="muted">' + f[2] + '</small></label>').join('') + '</div>' +
      '<div class="row gap"><button class="btn btn-primary" type="submit">保存权重</button>' +
      '<span class="muted small">公式：总分 = max(0, (阅读 + 停留 + 收藏 + 点赞 + 评论 + 作者历史 − 举报扣分) × 时间衰减)</span></div>' +
      '</form>';

    const mode = cfg.recommend.mode;
    const recommendForm = '<form class="card" data-form="recommend-mode">' +
      '<h3>首页推荐规则</h3>' +
      '<div class="row gap align-end"><label class="field grow"><span>推荐排序模式</span>' +
        '<select class="input" name="mode">' +
          '<option value="dryScore" ' + (mode === 'dryScore' ? 'selected' : '') + '>按干货值降序</option>' +
          '<option value="balanced" ' + (mode === 'balanced' ? 'selected' : '') + '>干货值 + 新作加权（发布 10 天内额外加分）</option>' +
          '<option value="newest" ' + (mode === 'newest' ? 'selected' : '') + '>最新发布优先</option>' +
        '</select></label>' +
        '<button class="btn btn-primary" type="submit">保存推荐规则</button>' +
      '</div>' +
      '<p class="muted small">推荐只展示审核通过（已发布）的文章；草稿、审核中、下架内容不会进入推荐与搜索。</p>' +
      '</form>';

    const sensitiveForm = '<div class="card">' +
      '<h3>敏感词库</h3><p class="muted small">命中敏感词的文章进入审核队列并标记，供审核员重点检查。</p>' +
      '<div class="chip-list">' + cfg.sensitiveWords.map((wd) => '<span class="chip">' + U.esc(wd) + ' <button class="chip-x" data-action="remove-sensitive" data-word="' + U.esc(wd) + '" title="删除">×</button></span>').join('') + '</div>' +
      '<form class="row gap" data-form="add-sensitive"><input class="input grow" name="word" placeholder="输入新的敏感词，如：代刷" maxlength="20"><button class="btn" type="submit">添加敏感词</button></form>' +
      '</div>';

    return adminTabs('ops') +
      '<div class="page-head"><h2>运营后台</h2><span class="muted small">配置干货值权重、推荐规则与敏感词</span></div>' +
      weightsForm + recommendForm + sensitiveForm;
  }

  // ---------- 后台：风控中心 ----------
  function adminRisk() {
    const S = GHP.Store;
    const state = S.getState();
    const published = state.articles.filter((a) => a.status === 'published');
    if (!ctx.simArticleId || !published.some((a) => a.id === ctx.simArticleId)) {
      ctx.simArticleId = published.length ? published[0].id : '';
    }
    const rules = state.config.antiSpamRules;
    const rulesForm = '<form class="card" data-form="spam-rules">' +
      '<h3>防刷识别规则</h3><p class="muted small">规则与阈值可配置；每条处置都会记录命中规则、扣回数量与追溯信息。</p>' +
      '<div class="table-wrap"><table class="table"><thead><tr><th>启用</th><th>规则</th><th>说明</th><th>阈值</th></tr></thead><tbody>' +
      rules.map((r) => '<tr>' +
        '<td><input type="checkbox" name="enabled_' + r.id + '" ' + (r.enabled ? 'checked' : '') + '></td>' +
        '<td><b>' + r.id + '</b> ' + U.esc(r.name) + '</td><td class="small muted">' + U.esc(r.desc) + '</td>' +
        '<td><input class="input input-sm" type="number" step="0.01" min="0" name="threshold_' + r.id + '" value="' + r.threshold + '"></td>' +
      '</tr>').join('') + '</tbody></table></div>' +
      '<button class="btn btn-primary" type="submit">保存规则配置</button></form>';

    const simPanel = '<div class="card">' +
      '<h3>异常互动演示</h3><p class="muted small">模拟脚本批量操作，触发对应规则并扣回干货值；扣回分数与时间可追溯，误伤可申诉恢复。</p>' +
      '<div class="row gap wrap align-end">' +
        '<label class="field grow"><span>目标文章（已发布）</span><select class="input" id="sim-article">' +
          published.map((a) => '<option value="' + a.id + '" ' + (a.id === ctx.simArticleId ? 'selected' : '') + '>《' + U.esc(a.title) + '》（当前 ' + S.dryScore(a) + '）</option>').join('') +
        '</select></label>' +
        '<button class="btn btn-primary" data-action="sim-brush">模拟 50 账号同 IP 刷赞</button>' +
        '<button class="btn" data-action="sim-repeat">模拟重复评论（R5）</button>' +
        '<button class="btn" data-action="sim-fake-read">模拟阅读矛盾（R4）</button>' +
      '</div>' +
      '<p class="muted small">模拟 50 账号刷赞会命中 R1 / R2 / R3（同 IP 多账号、新号互赞、间隔整齐），并扣回异常点赞与收藏、记违规扣分。正常用户的点赞不受影响。</p>' +
      '</div>';

    const anomalies = state.anomalies;
    const anomaliesHtml = anomalies.length
      ? anomalies.map((an) => {
          const appeal = state.penaltyAppeals.find((p) => p.id === an.appealId);
          const badge = an.status === 'restored' ? '<span class="status-badge st-published">已申诉恢复</span>' : '<span class="status-badge st-offline">已扣回</span>';
          return '<div class="card anomaly-card">' +
            '<div class="review-top"><strong>文章《' + U.esc(an.articleTitle) + '》</strong> ' + badge +
              '<span class="muted small"> · ' + U.fmtFull(an.time) + '</span></div>' +
            '<div class="small">' + ({
              brush_like: '50 个账号在同一出口 IP 集中点赞 / 收藏',
              repeat_comment: '同一账号短时间重复发布相同评论',
              fake_read: '阅读时长与完读率互相矛盾',
            }[an.type] || an.type) + ' · 涉及账号 ' + an.accountCount + ' 个 · IP ' + U.esc(an.ip) + ' · 设备 ' + U.esc(an.device) + '</div>' +
            '<div class="rule-chips">' + an.ruleHits.map((h) => '<span class="chip chip-hit" title="' + U.esc(h.detail) + '">' + h.id + ' ' + U.esc(h.name) + '</span>').join('') + '</div>' +
            '<div class="score-change">刷量后干货值 <b>' + an.scoreInflated + '</b> → 扣回后 <b>' + an.scoreAfter + '</b>（扣回 <b class="neg">' + an.deducted + '</b> 分）</div>' +
            '<div class="muted small">追溯：文章 ' + an.articleId + ' · 时间 ' + U.fmtFull(an.time) + ' · 扣回点赞 ' + (an.deductedLikes || 0) + ' / 收藏 ' + (an.deductedCollects || 0) + ' / 评论 ' + (an.deductedComments || 0) + ' / 违规扣分 ' + (an.deductedPenalty || 0) + '</div>' +
            '<details class="events"><summary>命中原因与处置记录</summary><ul>' + an.events.map((ev) => '<li><span class="muted small">' + U.fmtFull(ev.time) + '</span> <b>[' + U.esc(ev.type) + ']</b> ' + U.esc(ev.text) + '</li>').join('') + '</ul></details>' +
            '<div class="row gap">' +
              (an.appealId
                ? '<span class="muted small">申诉状态：' + (appeal ? ({ pending: '待处理', approved: '已通过并恢复', rejected: '已驳回' }[appeal.status]) : '-') + '</span>'
                : '<button class="btn btn-sm" data-action="appeal-anomaly" data-id="' + an.id + '">模拟作者申诉</button>') +
              '<a class="btn btn-sm" href="#/article/' + an.articleId + '">查看文章</a>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<div class="card empty">暂无异常互动记录。点击上方「模拟 50 账号同 IP 刷赞」生成一条。</div>';

    const appeals = state.penaltyAppeals;
    const appealsHtml = appeals.length
      ? '<div class="table-wrap"><table class="table"><thead><tr><th>时间</th><th>申诉人</th><th>文章</th><th>申诉理由</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
        appeals.map((p) => {
          const u = S.getUser(p.userId) || { nickname: '用户' };
          const a = S.getArticle(p.articleId);
          const statusText = { pending: '待处理', approved: '已通过', rejected: '已驳回' }[p.status];
          return '<tr><td>' + U.fmtFull(p.createdAt) + '</td><td>' + U.esc(u.nickname) + '</td><td>' + U.esc(a ? a.title : p.articleId) + '</td><td class="small">' + U.esc(p.reason) + '</td><td>' + statusText + '</td>' +
            '<td>' + (p.status === 'pending'
              ? '<button class="btn btn-sm btn-primary" data-action="resolve-appeal" data-id="' + p.id + '" data-approve="1">通过并恢复分数</button> <button class="btn btn-sm" data-action="resolve-appeal" data-id="' + p.id + '" data-approve="0">驳回</button>'
              : '<span class="muted small">' + U.esc((S.getUser(p.handledBy) || {}).nickname || '-') + ' 已处理</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="card empty small muted">暂无申诉记录。对异常记录点击「模拟作者申诉」创建一条。</div>';

    const events = [];
    anomalies.forEach((an) => an.events.forEach((ev) => events.push({ time: ev.time, type: ev.type, text: ev.text, articleId: an.articleId, anomalyId: an.id })));
    events.sort((a, b) => b.time - a.time);
    const eventsHtml = events.length
      ? '<div class="card"><div class="table-wrap"><table class="table"><thead><tr><th>时间</th><th>类型</th><th>异常编号</th><th>处置内容</th></tr></thead><tbody>' +
        events.slice(0, 30).map((ev) => '<tr><td>' + U.fmtFull(ev.time) + '</td><td>' + U.esc(ev.type) + '</td><td>' + ev.anomalyId + '</td><td class="small">' + U.esc(ev.text) + '</td></tr>').join('') +
        '</tbody></table></div></div>'
      : '<div class="card empty small muted">暂无处置记录</div>';

    return adminTabs('risk') +
      '<div class="page-head"><h2>风控中心</h2><span class="muted small">异常记录、处置记录、申诉记录</span></div>' +
      rulesForm + simPanel +
      '<h3 class="section-title">异常互动记录（' + anomalies.length + '）</h3>' + anomaliesHtml +
      '<h3 class="section-title">申诉记录（' + appeals.length + '）</h3>' + appealsHtml +
      '<h3 class="section-title">处置记录</h3>' + eventsHtml;
  }

  // ---------- 后台：账号与权限 ----------
  function adminAccounts() {
    const S = GHP.Store;
    const me = S.currentUser();
    const users = S.realUsers();
    const simCount = S.simulatedUserCount();
    const rows = users.map((u) => {
      const isSelf = me && me.id === u.id;
      const roles = [['user', '普通用户'], ['auditor', '审核员'], ['operator', '运营'], ['admin', '管理员']];
      return '<tr>' +
        '<td><span class="avatar avatar-sm">' + U.esc(u.avatar) + '</span> <a href="#/user/' + u.id + '">' + U.esc(u.nickname) + '</a>' + (isSelf ? ' <span class="muted small">（当前登录）</span>' : '') + '<br><span class="muted small">@' + U.esc(u.username) + '</span></td>' +
        '<td><select class="input input-sm" data-change-action="change-role" data-id="' + u.id + '" ' + (isSelf ? 'disabled' : '') + '>' +
          roles.map((r) => '<option value="' + r[0] + '" ' + (u.role === r[0] ? 'selected' : '') + '>' + r[1] + '</option>').join('') + '</select></td>' +
        '<td>' + (u.status === 'active' ? '<span class="status-badge st-published">正常</span>' : '<span class="status-badge st-offline">已封禁</span>') + '</td>' +
        '<td class="small">' + U.fmtFull(u.joinedAt) + '</td>' +
        '<td>' + (isSelf ? '<span class="muted small">-</span>' : '<button class="btn btn-sm ' + (u.status === 'active' ? 'btn-danger' : '') + '" data-action="toggle-user" data-id="' + u.id + '">' + (u.status === 'active' ? '封禁' : '解封') + '</button>') + '</td>' +
      '</tr>';
    }).join('');
    return adminTabs('accounts') +
      '<div class="page-head"><h2>账号与权限</h2><span class="muted small">基于角色的访问控制（RBAC），账号变更全程留痕</span></div>' +
      (simCount ? '<div class="notice notice-info small">另有 ' + simCount + ' 个风控演示产生的模拟小号（已封禁，不在列表中展开）。</div>' : '') +
      '<div class="card"><div class="table-wrap"><table class="table"><thead><tr><th>用户</th><th>角色</th><th>状态</th><th>注册时间</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
      '<div class="card side-note"><b>权限边界：</b>审核员 → 审核工作台；运营 → 运营后台、风控中心；管理员 → 全部后台与操作日志。越权调用会被拒绝（403）并写入安全日志。</div>';
  }

  // ---------- 后台：操作日志 ----------
  function adminLogs() {
    const S = GHP.Store;
    const f = ctx.logFilter;
    const all = S.getLogs(f);
    const logs = all.slice(0, 100);
    const types = S.logTypes();
    const filterForm = '<form class="card filter-bar" data-form="log-filter">' +
      '<label class="field"><span>用户</span><input class="input" name="user" value="' + U.esc(f.user) + '" placeholder="昵称 / 用户ID"></label>' +
      '<label class="field"><span>类型</span><select class="input" name="type"><option value="">全部</option>' + types.map((t) => '<option value="' + U.esc(t) + '" ' + (f.type === t ? 'selected' : '') + '>' + U.esc(t) + '</option>').join('') + '</select></label>' +
      '<label class="field"><span>结果</span><select class="input" name="result"><option value="">全部</option><option value="success" ' + (f.result === 'success' ? 'selected' : '') + '>成功</option><option value="fail" ' + (f.result === 'fail' ? 'selected' : '') + '>失败</option></select></label>' +
      '<label class="field grow"><span>关键词</span><input class="input" name="keyword" value="' + U.esc(f.keyword) + '" placeholder="动作 / 对象 / 路径 / 详情"></label>' +
      '<button class="btn btn-primary" type="submit">筛选</button>' +
      '<button class="btn" type="button" data-action="reset-log-filter">重置</button>' +
      '</form>';

    const rows = logs.map((l) => {
      const open = ctx.expandedLogId === l.id;
      const detail = open
        ? '<div class="log-detail">' +
            '<div><b>请求：</b>' + U.esc((l.method || '-') + ' ' + (l.path || '-')) + ' · <b>UA：</b>' + U.esc(l.ua || '-') + '</div>' +
            (l.detail ? '<div><b>详情：</b>' + U.esc(l.detail) + '</div>' : '') +
            (l.before !== null || l.after !== null
              ? '<div class="snap-grid"><div><b>变更前快照</b><pre class="json-box">' + U.esc(JSON.stringify(l.before, null, 2)) + '</pre></div><div><b>变更后快照</b><pre class="json-box">' + U.esc(JSON.stringify(l.after, null, 2)) + '</pre></div></div>'
              : '') +
          '</div>'
        : '';
      return '<div class="log-row ' + (open ? 'open' : '') + '">' +
        '<div class="log-line" data-action="toggle-log" data-id="' + l.id + '">' +
          '<span class="log-time">' + U.fmtFull(l.ts) + '</span>' +
          '<span class="log-user">' + U.esc(l.userName) + ' <small class="muted">' + S.roleName(l.role) + '</small></span>' +
          '<span><span class="type-chip">' + U.esc(l.type) + '</span></span>' +
          '<span class="log-action">' + U.esc(l.action) + '</span>' +
          '<span class="log-target" title="' + U.esc(l.target) + '">' + U.esc(l.target) + '</span>' +
          '<span class="log-result ' + (l.result === 'success' ? 'ok' : 'fail') + '">' + (l.result === 'success' ? '成功' : '失败') + '</span>' +
          '<span class="log-ip">' + U.esc(l.ip) + '</span>' +
          '<span class="log-arrow">' + (open ? '▾' : '▸') + '</span>' +
        '</div>' + detail +
      '</div>';
    }).join('');

    return adminTabs('logs') +
      '<div class="page-head"><h2>操作日志</h2><span class="muted small">所有用户操作（含失败与越权）只追加、可检索、含关键操作前后快照</span></div>' +
      filterForm +
      '<div class="muted small log-count">共 ' + all.length + ' 条记录' + (all.length > 100 ? '，显示最近 100 条' : '') + ' · 点击行展开请求信息与快照</div>' +
      '<div class="card log-card"><div class="log-head"><span>时间</span><span>操作人</span><span>类型</span><span>动作</span><span>对象</span><span>结果</span><span>IP</span><span></span></div>' +
      (rows || '<div class="empty muted">没有符合条件的日志</div>') +
      '</div>' +
      '<div class="row gap end"><button class="btn btn-danger btn-sm" data-action="reset-data">重置演示数据</button></div>';
  }

  // ---------- 后台：安全自测 ----------
  function adminSecurity() {
    const scenarios = [
      ['anon_collect', '未登录调用收藏接口', 'POST /api/articles/a1/collect', '预期 401，数据未变更'],
      ['anon_delete', '未登录调用删除文章接口', 'DELETE /api/articles/a13/delete', '预期 401，文章未被删除'],
      ['fake_token_comment', '过期 / 伪造 token 发表评论', 'POST /api/articles/a1/comments', '预期 401，评论未写入'],
      ['user_admin_config', '普通用户调用管理员接口', 'PUT /api/admin/config/dry-weights', '预期 403，配置未被修改'],
      ['user_edit_other', '用户 A 修改用户 B 的文章', 'PUT /api/articles/a2', '预期 403，越权被拒'],
      ['xss_comment', '评论 / Markdown 中注入脚本', 'POST /api/articles/a1/comments', '预期转义展示，脚本不执行'],
    ];
    const res = ctx.lastSecurityResult;
    const resHtml = res
      ? '<div class="card result-card">' +
          '<div class="review-top"><span class="status-badge ' + (res.status === 401 || res.status === 403 ? 'st-offline' : 'st-published') + '">HTTP ' + res.status + ' ' + res.statusText + '</span> <strong>' + U.esc(res.title) + '</strong></div>' +
          '<div class="small"><b>模拟请求：</b>' + U.esc(res.request) + '</div>' +
          '<div class="small"><b>返回结果：</b>' + U.esc(res.msg) + '</div>' +
          '<div class="small"><b>数据是否变更：</b>' + (res.changed ? '是' : '否（请求在鉴权阶段被拦截）') + ' · <b>审计日志ID：</b>' + U.esc(res.logId || '-') + ' <a href="#/admin/logs">去操作日志查看</a></div>' +
        '</div>'
      : '';
    return adminTabs('security') +
      '<div class="page-head"><h2>安全自测</h2><span class="muted small">模拟绕过前端页面，直接向后端接口发请求</span></div>' +
      '<div class="notice notice-info">前端未登录点击受限操作时，会同时模拟这次 401 并弹出登录框（体验上提示登录，接口层面返回 401，两者不冲突）。普通浏览与游客点赞不受影响。</div>' +
      '<div class="scenario-grid">' + scenarios.map((s) => '<div class="card scenario-card"><div><b>' + s[1] + '</b><div class="muted small"><code>' + s[2] + '</code></div><div class="small">' + s[3] + '</div></div><button class="btn btn-sm btn-primary" data-action="sim-security" data-scenario="' + s[0] + '">发送模拟请求</button></div>').join('') + '</div>' +
      resHtml +
      '<div class="card side-note"><b>安全要点：</b>需登录接口在服务端统一校验登录态（401）；后台接口校验角色（403）；数据操作校验资源归属（403）；所有失败请求实时写入安全日志。上传与 XSS 防护见文档「安全性」章节；本原型仅演示核心鉴权与注入转义。</div>';
  }

  GHP.Pages = {
    home, article, userPage, notificationsPage, searchPage,
    adminReview, adminOps, adminRisk, adminAccounts, adminLogs, adminSecurity,
    adminTabs, forbidden, notFound, loginPrompt, articleCard, statusBadge, rolePill, homeSidebar,
  };
})();
