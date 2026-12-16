(() => {
  "use strict";

  const REELS_BUILD_TAG = "v5";

  const CUSTOM_ICON_URLS = {
    sparkle: "",
    search: "",
    camera: "",
    heart: "",
    comment: "",
    share: "",
    more: "",
    avatarFlame: ""
  };

  const FEED_BATCH_SIZE = 10;
  const PREFETCH_AHEAD_THRESHOLD = 3;

  function resolveApiBaseUrl() {
    if (typeof window.API_BASE_URL === "string" && window.API_BASE_URL.trim()) {
      return window.API_BASE_URL.trim().replace(/\/+$/, "");
    }
    if (typeof window.SERVER_URL === "string" && window.SERVER_URL.trim()) {
      return window.SERVER_URL.trim().replace(/\/+$/, "");
    }
    if (window.location && /^https?:/i.test(window.location.origin)) {
      return window.location.origin;
    }
    return "";
  }

  function resolveCurrentPlayerId() {
    const candidates = [
      window.CURRENT_PLAYER_ID,
      window.playerId,
      window.userInfo?.id,
      window.currentUser?.id,
      localStorage.getItem("playerId"),
      localStorage.getItem("userId"),
      sessionStorage.getItem("playerId")
    ];

    for (const val of candidates) {
      const num = Number(val);
      if (Number.isInteger(num) && num > 0) return num;
    }

    for (const key of ["brvshli_player", "player", "user", "userinfo"]) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const num = Number(parsed?.id || parsed?.playerId || parsed?.user?.id);
        if (Number.isInteger(num) && num > 0) return num;
      } catch (_) {}
    }
    return null;
  }

  const API_BASE = resolveApiBaseUrl();
  const viewerId = resolveCurrentPlayerId();
  const apiUrl = (p) => `${API_BASE}${p}`;

  const dom = {
    reelDevice: document.getElementById("reelDevice"),
    viewport: document.getElementById("reelViewport"),
    brandBtn: document.getElementById("brandBtn"),
    searchBtn: document.getElementById("searchBtn"),
    cameraBtn: document.getElementById("cameraBtn"),
    reelFileInput: document.getElementById("reelFileInput"),
    likeBtn: document.getElementById("likeBtn"),
    likeCount: document.getElementById("likeCount"),
    commentBtn: document.getElementById("commentBtn"),
    commentCount: document.getElementById("commentCount"),
    shareBtn: document.getElementById("shareBtn"),
    shareCount: document.getElementById("shareCount"),
    moreBtn: document.getElementById("moreBtn"),
    avatarBox: document.getElementById("avatarBox"),
    creatorHandle: document.getElementById("creatorHandle"),
    admirarBtn: document.getElementById("admirarBtn"),
    captionBlock: document.getElementById("captionBlock"),
    reelCaption: document.getElementById("reelCaption"),
    reelAudio: document.getElementById("reelAudio"),
    progressFill: document.getElementById("progressFill"),
    toastBanner: document.getElementById("toastBanner"),
    commentsDrawer: document.getElementById("commentsDrawer"),
    drawerTitle: document.getElementById("drawerTitle"),
    closeCommentsBtn: document.getElementById("closeCommentsBtn"),
    commentsList: document.getElementById("commentsList"),
    commentForm: document.getElementById("commentForm"),
    commentInput: document.getElementById("commentInput"),
    actionSheet: document.getElementById("actionSheet"),
    closeSheetBtn: document.getElementById("closeSheetBtn"),
    inspectorToggleBtn: document.getElementById("inspectorToggleBtn"),
    inspectorPanel: document.getElementById("inspectorPanel"),
    reelCounterBadge: document.getElementById("reelCounterBadge"),
    toggleGuidesBtn: document.getElementById("toggleGuidesBtn"),
    guidesStatus: document.getElementById("guidesStatus"),
    toggleCaptionBtn: document.getElementById("toggleCaptionBtn"),
    captionStatus: document.getElementById("captionStatus"),
    prevReelBtn: document.getElementById("prevReelBtn"),
    nextReelBtn: document.getElementById("nextReelBtn")
  };

  const state = {
    reels: [],
    activeIndex: 0,
    nextCursor: null,
    hasMore: true,
    isLoading: false,
    muted: false,
    showCaption: true,
    commentsCache: new Map(),
    toastTimer: null,
    progressRaf: null,
    dragStartY: null,
    dragDeltaY: 0,
    isDragging: false,
    lastTapTime: 0
  };

  function formatCompact(n) {
    const val = Number(n) || 0;
    if (val >= 1000000) return `${(val / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    return String(val);
  }

  function escapeHtml(s) {
    const map = {
      "\u0026": "\u0026amp;",
      "\u003c": "\u0026lt;",
      "\u003e": "\u0026gt;",
      "\u0022": "\u0026quot;",
      "\u0027": "\u0026#39;"
    };
    return String(s ?? "").replace(/[\u0026\u003c\u003e\u0022\u0027]/g, (ch) => map[ch]);
  }

  function showToast(msg) {
    if (!dom.toastBanner) return;
    dom.toastBanner.textContent = msg;
    dom.toastBanner.style.opacity = "1";
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      dom.toastBanner.style.opacity = "0";
    }, 2000);
  }

  function applyCustomIcons() {
    document.querySelectorAll("[data-icon-key]").forEach((slot) => {
      const key = slot.getAttribute("data-icon-key");
      const url = CUSTOM_ICON_URLS[key];
      const img = slot.querySelector("img.custom-icon");
      if (!url || !img) return;
      img.onload = () => img.classList.add("is-loaded");
      img.onerror = () => img.classList.remove("is-loaded");
      img.src = url;
    });
  }

  function generarMiniaturaDesdeArchivo(file) {
    return new Promise((resolve) => {
      if (!file) return resolve(null);
      const url = URL.createObjectURL(file);
      const vid = document.createElement("video");
      vid.preload = "metadata";
      vid.muted = true;
      vid.playsInline = true;
      vid.src = url;

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          URL.revokeObjectURL(url);
        } catch (_) {}
        resolve(val);
      };

      const timer = setTimeout(() => done(null), 4000);

      vid.onerror = () => done(null);

      vid.onloadedmetadata = () => {
        const destino = Number.isFinite(vid.duration) && vid.duration > 0
          ? Math.min(0.5, vid.duration * 0.1)
          : 0;
        try {
          vid.currentTime = destino;
        } catch (_) {
          done(null);
        }
      };

      vid.onseeked = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = vid.videoWidth || 480;
          canvas.height = vid.videoHeight || 854;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
          done(canvas.toDataURL("image/jpeg", 0.72));
        } catch (_) {
          done(null);
        }
      };
    });
  }

  function guardarMiniaturaLocal(reelId, dataUrl) {
    if (!reelId || !dataUrl) return;
    try {
      localStorage.setItem(`brvshli_thumb_${reelId}`, dataUrl);
    } catch (_) {}
  }

  function obtenerMiniaturaReel(reel) {
    if (!reel) return "";
    if (reel.thumbnail_url) return reel.thumbnail_url;
    if (reel.id) {
      try {
        const cached = localStorage.getItem(`brvshli_thumb_${reel.id}`);
        if (cached) return cached;
      } catch (_) {}
    }
    return reel.avatar_url || "";
  }

  function capturarMiniaturaEnVivo(videoEl, reel) {
    if (!videoEl || !reel) return;
    try {
      if (!videoEl.videoWidth || !videoEl.videoHeight) return;
      const canvas = document.createElement("canvas");
      canvas.width = videoEl.videoWidth;
      canvas.height = videoEl.videoHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
      if (dataUrl && dataUrl.startsWith("data:image/")) {
        reel.thumbnail_url = dataUrl;
        if (reel.id) guardarMiniaturaLocal(reel.id, dataUrl);
        const slot = videoEl.closest(".reel-slot");
        let thumbImg = slot?.querySelector("img.reel-thumb");
        if (!thumbImg && slot) {
          thumbImg = document.createElement("img");
          thumbImg.className = "reel-thumb absolute inset-0 w-full h-full object-cover z-0 pointer-events-none transition-opacity duration-200";
          slot.prepend(thumbImg);
        }
        if (thumbImg) {
          thumbImg.src = dataUrl;
        }
      }
    } catch (_) {}
  }

  function getActiveReel() {
    return state.reels[state.activeIndex] || null;
  }

  function syncOverlayUI() {
    const reel = getActiveReel();
    const total = state.reels.length;

    if (dom.reelCounterBadge) {
      dom.reelCounterBadge.textContent = total ? `${state.activeIndex + 1} / ${total}` : "0 / 0";
    }

    if (!reel) {
      if (dom.creatorHandle) dom.creatorHandle.textContent = "brvshli";
      if (dom.likeCount) dom.likeCount.textContent = "0";
      if (dom.commentCount) dom.commentCount.textContent = "0";
      if (dom.shareCount) dom.shareCount.textContent = "0";
      if (dom.reelCaption) dom.reelCaption.textContent = "";
      return;
    }

    if (dom.creatorHandle) dom.creatorHandle.textContent = reel.username || "brvshli";

    if (dom.avatarBox) {
      if (reel.avatar_url) {
        dom.avatarBox.innerHTML = `<img src="${escapeHtml(reel.avatar_url)}" alt="${escapeHtml(reel.username || "Avatar")}" class="w-full h-full object-cover" />`;
      } else {
        dom.avatarBox.innerHTML = `<span class="custom-icon-slot w-7 h-7" data-icon-key="avatarFlame"><img class="custom-icon" alt="" /><svg class="icon-fallback w-7 h-7 fill-current text-brvshli-pink" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2.5C13.7 6.1 11.4 8.4 9.5 10.4C7.7 12.3 6.5 14.1 6.5 16.5C6.5 19.8 9.1 22 12.3 22C15.8 22 18.5 19.3 18.5 15.7C18.5 12.6 16.7 10.2 15.2 8.2C14.3 7 13.7 5.2 13.5 2.5Z" /></svg></span>`;
        applyCustomIcons();
      }
    }

    if (dom.likeCount) dom.likeCount.textContent = formatCompact(reel.likes_count);
    if (dom.commentCount) dom.commentCount.textContent = formatCompact(reel.comments_count);
    if (dom.shareCount) dom.shareCount.textContent = formatCompact(reel.shares_count ?? 0);

    if (dom.likeBtn) {
      const liked = Boolean(reel.liked_by_me);
      dom.likeBtn.classList.toggle("heart-active", liked);
      dom.likeBtn.setAttribute("aria-pressed", String(liked));
    }

    if (dom.admirarBtn) {
      const admiring = Boolean(reel.admiring_creator);
      dom.admirarBtn.classList.toggle("is-admiring", admiring);
      dom.admirarBtn.setAttribute("aria-pressed", String(admiring));
      dom.admirarBtn.textContent = admiring ? "Admirando" : "Admirar";
    }

    if (dom.reelCaption) {
      dom.reelCaption.textContent = reel.caption || "";
      dom.reelCaption.style.display = reel.caption ? "" : "none";
    }
    if (dom.reelAudio) {
      dom.reelAudio.querySelector("span:last-child").textContent = `Video original — @${reel.username || "brvshli"}`;
    }
    if (dom.captionBlock) {
      dom.captionBlock.style.display = state.showCaption ? "" : "none";
    }
  }

  function buildSlotHTML(reel, slotPos, index) {
    if (!reel) {
      return `<div class="reel-slot" data-slot="${slotPos}" style="transform:translate3d(0,${slotPos * 100}%,0);opacity:0;pointer-events:none;"></div>`;
    }
    const yPercent = slotPos * 100;
    const preloadAttr = slotPos === 0 ? "auto" : (slotPos === 1 ? "metadata" : "none");
    const thumbUrl = obtenerMiniaturaReel(reel);
    const thumbHtml = thumbUrl
      ? `<img src="${escapeHtml(thumbUrl)}" alt="" class="reel-thumb absolute inset-0 w-full h-full object-cover z-0 pointer-events-none transition-opacity duration-200" />`
      : "";

    return `
      <div class="reel-slot bg-[#0d0a10]" data-slot="${slotPos}" data-reel-index="${index}" style="transform:translate3d(0,${yPercent}%,0);opacity:${slotPos === 0 ? 1 : 0.92};">
        ${thumbHtml}
        <video
          class="reel-video relative z-10 w-full h-full object-cover bg-transparent opacity-0 transition-opacity duration-200"
          src="${escapeHtml(reel.video_url)}"
          playsinline
          webkit-playsinline="true"
          muted
          loop
          preload="${preloadAttr}"
        ></video>
      </div>
    `;
  }

  function renderViewportSlots(instant = false) {
    if (!dom.viewport) return;
    const idx = state.activeIndex;

    if (state.reels.length === 0) {
      const msg = state.isLoading ? "Cargando reels..." : "Aún no hay videos de posts disponibles.";
      const retryBtn = !state.isLoading ? `<button id="retryFeedBtn" type="button" class="px-4 py-2 rounded-full bg-brvshli-pink text-white text-xs font-semibold">Reintentar</button>` : "";
      dom.viewport.innerHTML = `<div class="w-full h-full flex flex-col items-center justify-center px-6 text-center gap-3 text-white/80"><p class="text-sm font-medium">${msg}</p>${retryBtn}</div>`;
      document.getElementById("retryFeedBtn")?.addEventListener("click", () => loadReels({ reset: true }));
      syncOverlayUI();
      return;
    }

    const prevReel = idx > 0 ? state.reels[idx - 1] : null;
    const currReel = state.reels[idx] || null;
    const nextReel = idx < state.reels.length - 1 ? state.reels[idx + 1] : null;

    dom.viewport.innerHTML =
      buildSlotHTML(prevReel, -1, idx - 1) +
      buildSlotHTML(currReel, 0, idx) +
      buildSlotHTML(nextReel, 1, idx + 1);

    if (instant) {
      dom.viewport.querySelectorAll(".reel-slot").forEach((el) => el.classList.add("no-transition"));
      requestAnimationFrame(() => {
        dom.viewport?.querySelectorAll(".reel-slot").forEach((el) => el.classList.remove("no-transition"));
      });
    }

    syncOverlayUI();
    playCurrentSlotVideo();
    prefetchNextBatchIfNeeded();
  }

  function pauseAllViewportVideos() {
    dom.viewport?.querySelectorAll("video.reel-video").forEach((v) => {
      if (!v.paused) v.pause();
    });
  }

  function playCurrentSlotVideo() {
    pauseAllViewportVideos();
    const activeSlot = dom.viewport?.querySelector('.reel-slot[data-slot="0"]');
    const activeVideo = activeSlot?.querySelector("video.reel-video");
    const activeThumb = activeSlot?.querySelector("img.reel-thumb");
    const reel = getActiveReel();
    if (!activeVideo) return;

    activeVideo.classList.remove("opacity-100");
    activeVideo.classList.add("opacity-0");
    if (activeThumb) activeThumb.style.opacity = "1";

    activeVideo.muted = state.muted;
    activeVideo.playsInline = true;
    activeVideo.setAttribute("webkit-playsinline", "true");

    const revelarVideo = () => {
      activeVideo.classList.remove("opacity-0");
      activeVideo.classList.add("opacity-100");
      if (activeThumb) activeThumb.style.opacity = "0";
      if (!reel?.thumbnail_url) {
        capturarMiniaturaEnVivo(activeVideo, reel);
      }
    };

    activeVideo.oncanplay = revelarVideo;
    activeVideo.onplaying = revelarVideo;
    activeVideo.onerror = () => {
      activeVideo.classList.remove("opacity-100");
      activeVideo.classList.add("opacity-0");
      if (activeThumb) activeThumb.style.opacity = "1";
    };

    const p = activeVideo.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        activeVideo.muted = true;
        state.muted = true;
        activeVideo.play().catch(() => {});
      });
    }
    startProgressLoop(activeVideo);
  }

  function startProgressLoop(videoEl) {
    cancelAnimationFrame(state.progressRaf);
    const tick = () => {
      if (dom.progressFill && videoEl && !videoEl.paused && Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        const pct = Math.min(100, Math.max(0, (videoEl.currentTime / videoEl.duration) * 100));
        dom.progressFill.style.width = `${pct}%`;
      }
      state.progressRaf = requestAnimationFrame(tick);
    };
    state.progressRaf = requestAnimationFrame(tick);
  }

  async function loadReels({ reset = false } = {}) {
    if (state.isLoading) return;
    if (!reset && !state.hasMore) return;

    state.isLoading = true;
    if (reset && state.reels.length === 0) renderViewportSlots(true);

    try {
      const params = new URLSearchParams();
      params.set("limit", String(FEED_BATCH_SIZE));
      if (viewerId) params.set("viewerId", String(viewerId));
      if (!reset && state.nextCursor) params.set("beforeId", String(state.nextCursor));

      const res = await fetch(apiUrl(`/api/reels?${params.toString()}`));
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "FEED_ERROR");

      const list = Array.isArray(data.reels) ? data.reels : [];
      if (reset) {
        state.reels = list;
        state.activeIndex = 0;
      } else {
        const seen = new Set(state.reels.map((r) => Number(r.id)));
        state.reels = state.reels.concat(list.filter((r) => !seen.has(Number(r.id))));
      }

      state.nextCursor = data.nextCursor ?? null;
      state.hasMore = Boolean(data.hasMore) && list.length > 0;
      renderViewportSlots(true);
    } catch (err) {
      console.error("Error cargando reels:", err);
      if (state.reels.length === 0) {
        state.isLoading = false;
        renderViewportSlots(true);
        return;
      }
      showToast("No se pudieron cargar más videos");
    } finally {
      state.isLoading = false;
    }
  }

  function prefetchNextBatchIfNeeded() {
    if (state.reels.length - state.activeIndex <= PREFETCH_AHEAD_THRESHOLD && state.hasMore && !state.isLoading) {
      loadReels({ reset: false });
    }
  }

  function navigateReel(delta) {
    const nextIdx = state.activeIndex + delta;
    if (nextIdx < 0) {
      showToast("Estás en el primer reel");
      return;
    }
    if (nextIdx >= state.reels.length) {
      if (state.hasMore) loadReels({ reset: false });
      else showToast("No hay más reels por ahora");
      return;
    }
    state.activeIndex = nextIdx;
    if (dom.progressFill) dom.progressFill.style.width = "0%";
    renderViewportSlots(false);
  }

  function onPointerDown(e) {
    if (e.target.closest("button, input, form")) return;
    state.dragStartY = e.clientY ?? e.touches?.[0]?.clientY ?? null;
    state.dragDeltaY = 0;
    state.isDragging = state.dragStartY !== null;
    dom.viewport?.querySelectorAll(".reel-slot").forEach((s) => s.classList.add("no-transition"));
  }

  function onPointerMove(e) {
    if (!state.isDragging || state.dragStartY === null) return;
    const y = e.clientY ?? e.touches?.[0]?.clientY ?? state.dragStartY;
    state.dragDeltaY = y - state.dragStartY;
    const h = dom.viewport?.clientHeight || 1;
    const deltaPct = (state.dragDeltaY / h) * 100;

    dom.viewport?.querySelectorAll(".reel-slot").forEach((slot) => {
      const basePos = Number(slot.getAttribute("data-slot")) || 0;
      slot.style.transform = `translate3d(0, ${basePos * 100 + deltaPct}%, 0)`;
    });
  }

  function onPointerUp(e) {
    if (!state.isDragging) return;
    state.isDragging = false;
    dom.viewport?.querySelectorAll(".reel-slot").forEach((s) => s.classList.remove("no-transition"));

    const h = dom.viewport?.clientHeight || 1;
    const threshold = Math.min(90, h * 0.16);

    if (Math.abs(state.dragDeltaY) > threshold) {
      if (state.dragDeltaY < 0) navigateReel(1);
      else navigateReel(-1);
      return;
    }

    dom.viewport?.querySelectorAll(".reel-slot").forEach((slot) => {
      const basePos = Number(slot.getAttribute("data-slot")) || 0;
      slot.style.transform = `translate3d(0, ${basePos * 100}%, 0)`;
    });

    if (Math.abs(state.dragDeltaY) < 8) {
      const now = Date.now();
      if (now - state.lastTapTime < 260) {
        state.lastTapTime = 0;
        spawnDoubleTapHeart(e.clientX, e.clientY);
        const reel = getActiveReel();
        if (reel && !reel.liked_by_me) handleLikeToggle();
      } else {
        state.lastTapTime = now;
        const v = dom.viewport?.querySelector('.reel-slot[data-slot="0"] video.reel-video');
        if (v) {
          if (v.paused) {
            v.play().catch(() => {});
            showToast("Reproduciendo");
          } else {
            v.pause();
            showToast("Pausado");
          }
        }
      }
    }
  }

  function spawnDoubleTapHeart(clientX, clientY) {
    if (!dom.viewport) return;
    const rect = dom.viewport.getBoundingClientRect();
    const x = clientX ? clientX - rect.left : rect.width / 2;
    const y = clientY ? clientY - rect.top : rect.height * 0.48;

    const el = document.createElement("div");
    el.className = "double-tap-heart";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.innerHTML = `<svg class="w-20 h-20 fill-brvshli-pink" viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
    dom.viewport.appendChild(el);
    setTimeout(() => el.remove(), 820);
  }

  async function handleLikeToggle() {
    const reel = getActiveReel();
    if (!reel) return;
    if (!viewerId) {
      showToast("Inicia sesión para dar corazón");
      return;
    }

    const prevLiked = Boolean(reel.liked_by_me);
    const prevCount = Number(reel.likes_count) || 0;
    reel.liked_by_me = !prevLiked;
    reel.likes_count = Math.max(0, prevCount + (reel.liked_by_me ? 1 : -1));
    syncOverlayUI();

    try {
      const res = await fetch(apiUrl(`/api/reels/${reel.id}/like`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: viewerId })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "LIKE_FAIL");
      reel.liked_by_me = Boolean(data.liked);
      reel.likes_count = Number(data.likesCount) ?? reel.likes_count;
      syncOverlayUI();
    } catch (_) {
      reel.liked_by_me = prevLiked;
      reel.likes_count = prevCount;
      syncOverlayUI();
      showToast("No se pudo guardar el corazón");
    }
  }

  async function handleAdmirarToggle() {
    const reel = getActiveReel();
    if (!reel) return;
    if (!viewerId) {
      showToast("Inicia sesión para admirar");
      return;
    }
    const targetId = Number(reel.player_id);
    if (targetId === Number(viewerId)) {
      showToast("Es tu propio perfil");
      return;
    }

    const prevState = Boolean(reel.admiring_creator);
    const nextState = !prevState;
    state.reels.forEach((r) => {
      if (Number(r.player_id) === targetId) r.admiring_creator = nextState;
    });
    syncOverlayUI();

    try {
      const res = await fetch(apiUrl(`/api/users/${targetId}/admirar`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admirerId: viewerId })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "ADMIRAR_FAIL");
      const confirmed = Boolean(data.admiring);
      state.reels.forEach((r) => {
        if (Number(r.player_id) === targetId) r.admiring_creator = confirmed;
      });
      syncOverlayUI();
      showToast(confirmed ? `Ahora admiras a ${reel.username || "este creador"}` : "Dejaste de admirar");
    } catch (_) {
      state.reels.forEach((r) => {
        if (Number(r.player_id) === targetId) r.admiring_creator = prevState;
      });
      syncOverlayUI();
      showToast("No se pudo actualizar Admirar");
    }
  }

  async function openCommentsDrawer() {
    const reel = getActiveReel();
    if (!reel || !dom.commentsDrawer) return;
    dom.commentsDrawer.classList.remove("hidden");
    dom.commentsDrawer.classList.add("flex");
    if (dom.drawerTitle) dom.drawerTitle.textContent = `Comentarios (${formatCompact(reel.comments_count)})`;
    if (dom.commentsList) dom.commentsList.innerHTML = `<p class="text-white/50 text-xs">Cargando comentarios...</p>`;

    try {
      const res = await fetch(apiUrl(`/api/reels/${reel.id}/comments`));
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error("COMMENTS_FAIL");
      const list = Array.isArray(data.comments) ? data.comments : [];
      state.commentsCache.set(reel.id, list);
      renderComments(list);
    } catch (_) {
      if (dom.commentsList) dom.commentsList.innerHTML = `<p class="text-white/50 text-xs">No se pudieron cargar los comentarios.</p>`;
    }
  }

  function closeCommentsDrawer() {
    if (!dom.commentsDrawer) return;
    dom.commentsDrawer.classList.add("hidden");
    dom.commentsDrawer.classList.remove("flex");
  }

  function renderComments(list) {
    if (!dom.commentsList) return;
    if (!list.length) {
      dom.commentsList.innerHTML = `<p class="text-white/50 text-xs">Aún no hay comentarios. ¡Escribe el primero!</p>`;
      return;
    }
    dom.commentsList.innerHTML = list.map((c) => `<div class="rounded-2xl bg-white/5 px-3.5 py-2.5"><div class="text-xs font-semibold text-brvshli-pink">${escapeHtml(c.username || "Usuario")}</div><div class="text-xs text-white/90 mt-0.5">${escapeHtml(c.comment_text)}</div></div>`).join("");
    dom.commentsList.scrollTop = dom.commentsList.scrollHeight;
  }

  dom.commentForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const reel = getActiveReel();
    if (!reel) return;
    if (!viewerId) {
      showToast("Inicia sesión para comentar");
      return;
    }
    const text = (dom.commentInput?.value || "").trim();
    if (!text) return;

    try {
      const res = await fetch(apiUrl(`/api/reels/${reel.id}/comments`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: viewerId, text })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error("COMMENT_POST_FAIL");
      if (dom.commentInput) dom.commentInput.value = "";
      const list = state.commentsCache.get(reel.id) || [];
      list.push(data.comment);
      state.commentsCache.set(reel.id, list);
      if (typeof data.commentsCount === "number") reel.comments_count = data.commentsCount;
      renderComments(list);
      syncOverlayUI();
    } catch (_) {
      showToast("No se pudo enviar el comentario");
    }
  });

  function openActionSheet() {
    dom.actionSheet?.classList.remove("hidden");
    dom.actionSheet?.classList.add("flex");
  }

  function closeActionSheet() {
    dom.actionSheet?.classList.add("hidden");
    dom.actionSheet?.classList.remove("flex");
  }

  dom.actionSheet?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-sheet-action]");
    const reel = getActiveReel();
    if (!btn) {
      if (e.target === dom.actionSheet) closeActionSheet();
      return;
    }
    const act = btn.getAttribute("data-sheet-action");
    closeActionSheet();
    if (!reel) return;

    if (act === "copy") {
      try {
        await navigator.clipboard?.writeText(reel.video_url || window.location.href);
        showToast("Enlace copiado");
      } catch (_) {
        showToast("Enlace listo");
      }
    } else if (act === "not-interested") {
      state.reels.splice(state.activeIndex, 1);
      renderViewportSlots(false);
      showToast("Ocultado del feed");
    } else if (act === "report") {
      try {
        await fetch(apiUrl("/api/report"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reporterId: viewerId || null,
            reportedUserId: reel.player_id,
            reportedUsername: reel.username,
            actionType: "Reportar",
            source: "reels",
            reason: `Media #${reel.id}`
          })
        });
        showToast("Reporte enviado");
      } catch (_) {
        showToast("No se pudo reportar");
      }
    }
  });

  dom.cameraBtn?.addEventListener("click", () => {
    if (!viewerId) {
      showToast("Inicia sesión para subir un video");
      return;
    }
    dom.reelFileInput?.click();
  });

  dom.reelFileInput?.addEventListener("change", async () => {
    const file = dom.reelFileInput.files?.[0];
    dom.reelFileInput.value = "";
    if (!file || !viewerId) return;

    showToast("Subiendo video...");
    const thumbDataUrl = await generarMiniaturaDesdeArchivo(file);

    const formData = new FormData();
    formData.append("playerId", String(viewerId));
    formData.append("video", file);

    try {
      const res = await fetch(apiUrl("/api/reels"), {
        method: "POST",
        body: formData
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.reel) throw new Error("UPLOAD_FAIL");

      if (thumbDataUrl && data.reel?.id) {
        data.reel.thumbnail_url = thumbDataUrl;
        guardarMiniaturaLocal(data.reel.id, thumbDataUrl);
      }

      state.reels.unshift(data.reel);
      state.activeIndex = 0;
      renderViewportSlots(true);
      showToast("¡Video publicado!");
    } catch (_) {
      showToast("Error al subir el video");
    }
  });

  dom.brandBtn?.addEventListener("click", () => {
    state.activeIndex = 0;
    renderViewportSlots(false);
  });
  dom.searchBtn?.addEventListener("click", () => {
    window.location.href = "conocer.html";
  });
  dom.likeBtn?.addEventListener("click", handleLikeToggle);
  dom.admirarBtn?.addEventListener("click", handleAdmirarToggle);
  dom.commentBtn?.addEventListener("click", openCommentsDrawer);
  dom.closeCommentsBtn?.addEventListener("click", closeCommentsDrawer);
  dom.commentsDrawer?.addEventListener("click", (e) => {
    if (e.target === dom.commentsDrawer) closeCommentsDrawer();
  });
  dom.shareBtn?.addEventListener("click", async () => {
    const reel = getActiveReel();
    if (!reel) return;
    reel.shares_count = (Number(reel.shares_count) || 0) + 1;
    syncOverlayUI();
    try {
      if (navigator.share) {
        await navigator.share({ title: `brvshli — @${reel.username}`, url: reel.video_url });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(reel.video_url);
        showToast("Enlace copiado");
      }
    } catch (_) {}
  });
  dom.moreBtn?.addEventListener("click", openActionSheet);
  dom.closeSheetBtn?.addEventListener("click", closeActionSheet);

  dom.inspectorToggleBtn?.addEventListener("click", () => {
    dom.inspectorPanel?.classList.toggle("hidden");
  });
  dom.toggleGuidesBtn?.addEventListener("click", () => {
    const active = dom.reelDevice?.classList.toggle("inspector-active");
    if (dom.guidesStatus) dom.guidesStatus.textContent = active ? "ON" : "OFF";
  });
  dom.toggleCaptionBtn?.addEventListener("click", () => {
    state.showCaption = !state.showCaption;
    if (dom.captionStatus) dom.captionStatus.textContent = state.showCaption ? "ON" : "OFF";
    syncOverlayUI();
  });
  dom.prevReelBtn?.addEventListener("click", () => navigateReel(-1));
  dom.nextReelBtn?.addEventListener("click", () => navigateReel(1));

  dom.viewport?.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      pauseAllViewportVideos();
    } else {
      playCurrentSlotVideo();
    }
  });
  window.addEventListener("pagehide", pauseAllViewportVideos);

  applyCustomIcons();
  loadReels({ reset: true });
})();
