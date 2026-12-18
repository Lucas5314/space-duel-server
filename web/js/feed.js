(() => {
  const BACKEND_URL = "https://space-duel-server-1.onrender.com";
  const API_BASE =
    window.API_BASE ||
    (window.location.hostname.includes("onrender.com")
      ? window.location.origin
      : BACKEND_URL);

  const feedEl = document.getElementById("feedStream");
  if (!feedEl) return;

  const style = document.createElement("style");
  style.textContent = `
    .feed-meta { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:0.86rem; color:#d1d1d6; }
    .feed-author-box { display:flex; align-items:center; gap:8px; min-width:0; }
    .feed-avatar { width:26px; height:26px; border-radius:50%; object-fit:cover; background:#2c2c2e; flex-shrink:0; }
    .feed-avatar-fallback { display:inline-flex; align-items:center; justify-content:center; font-size:0.78rem; font-weight:600; color:#f2f2f7; }
    .feed-author { font-weight:600; color:#f2f2f7; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .feed-tag { font-size:0.7rem; letter-spacing:0.08em; color:#8e8e93; text-transform:uppercase; }
    .feed-actions { display:flex; align-items:center; gap:14px; padding-top:2px; }
    .feed-action-btn { background:transparent; border:none; color:#d1d1d6; font-size:0.88rem; padding:4px 2px; cursor:pointer; display:inline-flex; align-items:center; gap:5px; }
    .feed-action-btn.is-liked { color:#ff4d6d; font-weight:600; }
    .feed-comments { display:flex; flex-direction:column; gap:8px; padding:10px; background:#141416; }
    .feed-comments-list { display:flex; flex-direction:column; gap:6px; max-height:220px; overflow-y:auto; }
    .feed-comment-row { font-size:0.86rem; line-height:1.4; color:#e5e5ea; }
    .feed-comment-row strong { color:#ffffff; margin-right:6px; }
    .feed-comment-empty { font-size:0.82rem; color:#8e8e93; }
    .feed-comment-form { display:flex; gap:8px; }
    .feed-comment-input { flex:1; background:#1c1c1e; border:1px solid #2c2c2e; color:#f2f2f7; padding:8px 10px; font-size:0.88rem; outline:none; }
    .feed-comment-send { background:#2c2c2e; border:none; color:#ffffff; padding:8px 12px; font-size:0.85rem; cursor:pointer; }
  `;
  document.head.appendChild(style);

  const state = {
    posts: [],
    commentsByPost: {},
    openComments: new Set(),
    loading: false
  };

  function getPlayerSession() {
    let saved = null;
    try {
      const raw = localStorage.getItem("player");
      saved = raw ? JSON.parse(raw) : null;
    } catch (_) {
      saved = null;
    }

    const playerId = Number(
      window.currentPlayer?.id ||
      saved?.id ||
      saved?.playerId ||
      new URLSearchParams(window.location.search).get("playerId") ||
      localStorage.getItem("brvshli_player_id") ||
      localStorage.getItem("playerId") ||
      0
    );

    return {
      playerId: Number.isInteger(playerId) && playerId > 0 ? playerId : 0
    };
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&")
      .replace(/</g, "<")
      .replace(/>/g, ">")
      .replace(/"/g, """)
      .replace(/'/g, "'");
  }

  function resolveUrl(url) {
    if (!url) return "";
    if (url.startsWith("http") || url.startsWith("data:") || url.startsWith("blob:")) {
      return url;
    }
    return `${API_BASE}${url}`;
  }

  async function loadFeed() {
    if (state.loading) return;
    state.loading = true;

    if (!feedEl.children.length) {
      feedEl.innerHTML = `<p class="feed-empty">Cargando feed...</p>`;
    }

    try {
      const res = await fetch(`${API_BASE}/api/feed?limit=30`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `FEED_ERROR_${res.status}`);
      }

      state.posts = Array.isArray(data.posts) ? data.posts : [];
      renderFeed();
    } catch (err) {
      console.error("[Feed] Error cargando feed:", err);
      feedEl.innerHTML = `<p class="feed-empty">No se pudo cargar el feed.</p>`;
    } finally {
      state.loading = false;
    }
  }

  function renderPostContent(post) {
    const type = post.media_type || post.context_type || "thread";
    const src = escapeHtml(resolveUrl(post.public_url));
    const caption = post.caption ? `<p class="feed-caption">${escapeHtml(post.caption)}</p>` : "";

    if (type === "thread") {
      return `<p class="feed-thread-text">${escapeHtml(post.caption || "")}</p>`;
    }
    if (type === "video" && src) {
      return `
        <video class="feed-media" src="${src}" controls playsinline preload="metadata"></video>
        ${caption}
      `;
    }
    if (type === "image" && src) {
      return `
        <img class="feed-media" src="${src}" alt="${escapeHtml(post.username || "Publicación")}" loading="lazy">
        ${caption}
      `;
    }
    return caption;
  }

  function renderComments(postId) {
    if (!state.openComments.has(postId)) return "";
    const list = state.commentsByPost[postId] || [];
    const rows = list.length
      ? list.map((c) => `
          <div class="feed-comment-row">
            <strong>@${escapeHtml(c.username || "Usuario")}</strong>
            <span>${escapeHtml(c.comment_text || "")}</span>
          </div>
        `).join("")
      : `<div class="feed-comment-empty">Sin comentarios todavía.</div>`;

    return `
      <div class="feed-comments">
        <div class="feed-comments-list">${rows}</div>
        <form class="feed-comment-form" onsubmit="window.__feedSendComment(event, ${postId})">
          <input class="feed-comment-input" type="text" maxlength="400" placeholder="Escribe un comentario..." required>
          <button class="feed-comment-send" type="submit">Enviar</button>
        </form>
      </div>
    `;
  }

  function renderFeed() {
    if (!state.posts.length) {
      feedEl.innerHTML = `<p class="feed-empty">Todavía no hay publicaciones en el feed.</p>`;
      return;
    }

    feedEl.innerHTML = state.posts.map((post) => {
      const id = Number(post.id);
      const author = escapeHtml(post.username || "Usuario");
      const avatar = post.avatar_url
        ? `<img class="feed-avatar" src="${escapeHtml(resolveUrl(post.avatar_url))}" alt="${author}">`
        : `<span class="feed-avatar feed-avatar-fallback">${author.slice(0, 1).toUpperCase()}</span>`;

      const tag = escapeHtml((post.context_type || post.media_type || "post").toUpperCase());
      const liked = Boolean(post.liked_by_me);
      const likesCount = Number(post.likes_count ?? 0);
      const commentsCount = Number(post.comments_count ?? 0);

      return `
        <article class="feed-item" data-post-id="${id}">
          <div class="feed-meta">
            <div class="feed-author-box">
              ${avatar}
              <span class="feed-author">@${author}</span>
            </div>
            <span class="feed-tag">${tag}</span>
          </div>
          ${renderPostContent(post)}
          <div class="feed-actions">
            <button type="button" class="feed-action-btn ${liked ? "is-liked" : ""}" onclick="window.__feedLike(${id})">
              ♥ <span>${likesCount}</span>
            </button>
            <button type="button" class="feed-action-btn" onclick="window.__feedComments(${id})">
              Comentarios <span>${commentsCount}</span>
            </button>
          </div>
          ${renderComments(id)}
        </article>
      `;
    }).join("");
  }

  window.__feedLike = async (postId) => {
    const { playerId } = getPlayerSession();
    if (!playerId) return alert("Inicia sesión para dar corazón.");

    const post = state.posts.find((p) => Number(p.id) === Number(postId));
    if (!post) return;

    try {
      const res = await fetch(`${API_BASE}/api/media/${postId}/like`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return;

      post.liked_by_me = Boolean(data.liked);
      post.likes_count = Number(data.likesCount ?? 0);
      renderFeed();
    } catch (err) {
      console.error("[Feed] Error en like:", err);
    }
  };

  window.__feedComments = async (postId) => {
    const id = Number(postId);
    if (state.openComments.has(id)) {
      state.openComments.delete(id);
      renderFeed();
      return;
    }

    state.openComments.add(id);
    renderFeed();

    try {
      const res = await fetch(`${API_BASE}/api/reels/${id}/comments`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        state.commentsByPost[id] = Array.isArray(data.comments) ? data.comments : [];
        renderFeed();
      }
    } catch (err) {
      console.error("[Feed] Error cargando comentarios:", err);
    }
  };

  window.__feedSendComment = async (event, postId) => {
    event.preventDefault();
    const { playerId } = getPlayerSession();
    if (!playerId) return alert("Inicia sesión para comentar.");

    const input = event.currentTarget.querySelector(".feed-comment-input");
    const text = (input?.value || "").trim();
    if (!text) return;

    const id = Number(postId);
    try {
      const res = await fetch(`${API_BASE}/api/reels/${id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, text })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return;

      state.commentsByPost[id] = state.commentsByPost[id] || [];
      if (data.comment) state.commentsByPost[id].push(data.comment);

      const post = state.posts.find((p) => Number(p.id) === id);
      if (post) {
        post.comments_count = Number(data.commentsCount ?? state.commentsByPost[id].length);
      }

      input.value = "";
      renderFeed();
    } catch (err) {
      console.error("[Feed] Error enviando comentario:", err);
    }
  };

  loadFeed();
})();
