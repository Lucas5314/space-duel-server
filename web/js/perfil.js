const SERVER_URL = "https://space-duel-server-1.onrender.com";

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140"><rect width="140" height="140" fill="#232834"/><circle cx="70" cy="52" r="24" fill="#6b778d"/><path d="M28 118c4-23 21-35 42-35s38 12 42 35" fill="#6b778d"/></svg>'
);

const DEFAULT_VIDEO_POSTER = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><rect width="320" height="320" fill="#131018"/><circle cx="160" cy="160" r="34" fill="rgba(237,27,82,0.22)" stroke="rgba(237,27,82,0.85)" stroke-width="2"/><polygon points="150,144 150,176 177,160" fill="#ed1b52"/></svg>'
);

const backBtn = document.getElementById("backBtn");
const editProfilePencilBtn = document.getElementById("editProfilePencilBtn");
const headerTitle = document.getElementById("headerTitle");
const fansCountText = document.getElementById("fansCountText");
const avatarWrapper = document.querySelector(".avatar-wrapper");
const avatarEl = document.getElementById("profileAvatar");
const changePhotoLabel = document.getElementById("changePhotoLabel");
const avatarInput = document.getElementById("avatarInput");
const addPostLabel = document.getElementById("addPostLabel");
const postMediaInput = document.getElementById("postMediaInput");
const addMediaFabBtn = document.getElementById("addMediaFabBtn");
const nameEl = document.getElementById("profileName");
const bioTextEl = document.getElementById("profileBioText");
const editBioSection = document.getElementById("editBioSection");
const editNameInput = document.getElementById("editNameInput");
const bioInput = document.getElementById("bioInput");
const saveProfileBtn = document.getElementById("saveProfileBtn");
const saveStatus = document.getElementById("saveStatus");
const deleteAccountBtn = document.getElementById("deleteAccountBtn");
const sendMessageBtn = document.getElementById("sendMessageBtn");
const profileMenuWrap = document.getElementById("profileMenuWrap");
const profileMoreBtn = document.getElementById("profileMoreBtn");
const profileMoreMenu = document.getElementById("profileMoreMenu");
const mediaGrid = document.getElementById("mediaGrid");
const avatarLightbox = document.getElementById("avatarLightbox");
const avatarLightboxImg = document.getElementById("avatarLightboxImg");

const params = new URLSearchParams(location.search);
const isOwnMode = params.get("me") === "1";
const paramUserId = params.get("userId");

function getCurrentPlayer() {
    try {
        const raw = localStorage.getItem("player");
        return raw ? JSON.parse(raw) : null;
    } catch (_) {
        return null;
    }
}

function resolveMediaUrl(rawUrl) {
    if (!rawUrl) return DEFAULT_AVATAR;
    if (rawUrl.startsWith("http") || rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) return rawUrl;
    return `${SERVER_URL}${rawUrl}`;
}

function loadSavedProfile() {
    try {
        const raw = sessionStorage.getItem("lb_selected_profile");
        return raw ? JSON.parse(raw) : null;
    } catch (_) {
        return null;
    }
}

let activeProfile = loadSavedProfile();
const myPlayer = getCurrentPlayer();
const myPlayerId = myPlayer?.id ? String(myPlayer.id) : null;
const isMe = Boolean(myPlayerId) && (isOwnMode || (paramUserId && String(paramUserId) === myPlayerId));
const targetUserId = isMe ? myPlayerId : (paramUserId || (activeProfile && String(activeProfile.id)));

function applyPlatformNameFont() {
    if (!nameEl) return;
    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/.test(ua);
    nameEl.style.fontFamily = isIOS
        ? '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", sans-serif'
        : '"Roboto", -apple-system, BlinkMacSystemFont, sans-serif';
}

function openAvatarLightbox() {
    const src = avatarEl?.getAttribute("src") || DEFAULT_AVATAR;
    if (avatarLightbox && avatarLightboxImg) {
        avatarLightboxImg.src = src;
        avatarLightbox.classList.remove("hidden");
    }
}

function closeAvatarLightbox() {
    if (avatarLightbox) {
        avatarLightbox.classList.add("hidden");
    }
}
window.closeAvatarLightbox = closeAvatarLightbox;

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
                canvas.width = vid.videoWidth || 320;
                canvas.height = vid.videoHeight || 320;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
                done(canvas.toDataURL("image/jpeg", 0.72));
            } catch (_) {
                done(null);
            }
        };
    });
}

function guardarMiniaturaPostLocal(itemId, dataUrl) {
    if (!itemId || !dataUrl) return;
    try {
        localStorage.setItem(`brvshli_post_thumb_${itemId}`, dataUrl);
    } catch (_) {}
}

function obtenerMiniaturaPost(item) {
    if (!item) return DEFAULT_VIDEO_POSTER;
    if (item.thumbnail_url) return resolveMediaUrl(item.thumbnail_url);
    if (item.id) {
        try {
            const cached = localStorage.getItem(`brvshli_post_thumb_${item.id}`);
            if (cached) return cached;
        } catch (_) {}
    }
    return DEFAULT_VIDEO_POSTER;
}

// ======================================
// VISOR EN PANTALLA COMPLETA (LIGHTBOX)
// ======================================

let lightboxOverlay = null;
let lightboxContent = null;

function ensureLightbox() {
    if (lightboxOverlay) return;

    lightboxOverlay = document.createElement("div");
    lightboxOverlay.id = "postLightbox";
    lightboxOverlay.style.cssText = [
        "position:fixed",
        "inset:0",
        "background:rgba(0,0,0,0.95)",
        "z-index:9999",
        "display:none",
        "align-items:center",
        "justify-content:center",
        "padding:16px"
    ].join(";");

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Cerrar vista completa");
    closeBtn.textContent = "✕";
    closeBtn.style.cssText = [
        "position:fixed",
        "top:16px",
        "right:16px",
        "width:42px",
        "height:42px",
        "border-radius:50%",
        "border:1px solid rgba(255,255,255,0.28)",
        "background:rgba(20,22,28,0.85)",
        "color:#ffffff",
        "font-size:20px",
        "font-weight:700",
        "cursor:pointer",
        "z-index:10001"
    ].join(";");

    lightboxContent = document.createElement("div");
    lightboxContent.style.cssText = [
        "width:100%",
        "height:100%",
        "max-width:920px",
        "max-height:92vh",
        "display:flex",
        "flex-direction:column",
        "align-items:center",
        "justify-content:center",
        "gap:10px"
    ].join(";");

    closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeLightbox();
    });

    lightboxOverlay.addEventListener("click", (e) => {
        if (e.target === lightboxOverlay || e.target === lightboxContent) {
            closeLightbox();
        }
    });

    lightboxOverlay.appendChild(closeBtn);
    lightboxOverlay.appendChild(lightboxContent);
    document.body.appendChild(lightboxOverlay);
}

function openLightbox(item, url) {
    ensureLightbox();
    lightboxContent.innerHTML = "";

    if (item.media_type === "video") {
        const posterUrl = obtenerMiniaturaPost(item);
        const vid = document.createElement("video");
        vid.src = url;
        vid.poster = posterUrl;
        vid.controls = true;
        vid.autoplay = true;
        vid.playsInline = true;
        vid.setAttribute("webkit-playsinline", "true");
        vid.style.cssText = "max-width:100%;max-height:85vh;border-radius:10px;background:#0d0a10;";
        lightboxContent.appendChild(vid);
    } else {
        const img = document.createElement("img");
        img.src = url;
        img.alt = item.caption || "Publicación";
        img.style.cssText = "max-width:100%;max-height:85vh;object-fit:contain;border-radius:10px;";
        lightboxContent.appendChild(img);
    }

    if (item.caption) {
        const cap = document.createElement("div");
        cap.textContent = item.caption;
        cap.style.cssText = "color:#ffffff;font-size:14px;text-align:center;max-width:90%;";
        lightboxContent.appendChild(cap);
    }

    lightboxOverlay.style.display = "flex";
}

function closeLightbox() {
    if (!lightboxOverlay) return;
    const vid = lightboxOverlay.querySelector("video");
    if (vid) {
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
    }
    lightboxOverlay.style.display = "none";
    if (lightboxContent) lightboxContent.innerHTML = "";
}

if (avatarEl) {
    avatarEl.style.objectFit = "cover";
    avatarEl.addEventListener("error", () => {
        avatarEl.src = DEFAULT_AVATAR;
    });
}

if (avatarWrapper) {
    avatarWrapper.addEventListener("click", () => {
        openAvatarLightbox();
    });
}

function formatFansLabel(profile) {
    const rawCount =
        profile?.fans_count ??
        profile?.fansCount ??
        profile?.followers_count ??
        profile?.likes_count ??
        0;
    const count = Number.isFinite(Number(rawCount)) ? Math.max(0, Number(rawCount)) : 0;
    return `${count} ${count === 1 ? "admirador" : "admiradores"}`;
}

function renderProfile(profile) {
    const username = profile?.username || `Jugador ${profile?.id || ""}`.trim();
    const avatar = resolveMediaUrl(profile?.avatar_url || profile?.avatar || profile?.photo_url);
    const bio = typeof profile?.bio === "string" ? profile.bio : "";

    applyPlatformNameFont();

    if (avatarEl) {
        avatarEl.style.display = "block";
        avatarEl.src = avatar;
        avatarEl.alt = username;
    }
    if (nameEl) {
        nameEl.textContent = username || "Jugador";
    }
    if (headerTitle) {
        headerTitle.textContent = isMe ? "Mi perfil" : "Perfil";
    }
    if (fansCountText) {
        fansCountText.textContent = formatFansLabel(profile);
    }

    if (isMe) {
        if (editProfilePencilBtn) editProfilePencilBtn.classList.remove("hidden");
        if (changePhotoLabel) changePhotoLabel.classList.remove("hidden");
        if (avatarInput) avatarInput.disabled = false;
        if (addPostLabel) addPostLabel.classList.remove("hidden");
        if (postMediaInput) postMediaInput.disabled = false;
        if (addMediaFabBtn) addMediaFabBtn.classList.remove("hidden");
        if (editNameInput) {
            editNameInput.disabled = false;
            editNameInput.value = username;
        }
        if (bioInput) {
            bioInput.disabled = false;
            bioInput.readOnly = false;
            bioInput.value = bio;
        }
        if (saveProfileBtn) saveProfileBtn.disabled = false;
        if (bioTextEl) {
            bioTextEl.classList.remove("hidden");
            bioTextEl.textContent = bio || "";
        }
        if (sendMessageBtn) sendMessageBtn.classList.add("hidden");
        if (profileMenuWrap) profileMenuWrap.classList.add("hidden");
    } else {
        if (editProfilePencilBtn) editProfilePencilBtn.classList.add("hidden");
        if (changePhotoLabel) changePhotoLabel.classList.add("hidden");
        if (avatarInput) avatarInput.disabled = true;
        if (addPostLabel) addPostLabel.classList.add("hidden");
        if (postMediaInput) postMediaInput.disabled = true;
        if (addMediaFabBtn) addMediaFabBtn.classList.add("hidden");
        if (editBioSection) editBioSection.classList.add("hidden");
        if (editNameInput) {
            editNameInput.value = "";
            editNameInput.disabled = true;
        }
        if (bioInput) {
            bioInput.value = "";
            bioInput.readOnly = true;
            bioInput.disabled = true;
        }
        if (saveProfileBtn) saveProfileBtn.disabled = true;
        if (bioTextEl) {
            bioTextEl.classList.remove("hidden");
            bioTextEl.textContent = bio || "Sin descripción todavía.";
        }
        if (sendMessageBtn) sendMessageBtn.classList.remove("hidden");
        if (profileMenuWrap) profileMenuWrap.classList.remove("hidden");
    }
}

function renderMediaGrid(items = []) {
    if (!mediaGrid) return;
    mediaGrid.innerHTML = "";

    const posts = Array.isArray(items)
        ? items.filter((item) => {
            const ctx = String(item?.context_type || "post").toLowerCase();
            return ctx !== "avatar" && ctx !== "chat";
        })
        : [];

    const totalTiles = Math.max(4, posts.length);

    for (let i = 0; i < totalTiles; i++) {
        const tile = document.createElement("div");
        tile.className = "media-tile";
        tile.style.height = "190px";
        tile.style.maxHeight = "190px";
        tile.style.overflow = "hidden";

        const item = posts[i];
        if (item && item.public_url) {
            const url = resolveMediaUrl(item.public_url);
            tile.style.position = "relative";
            tile.style.cursor = "pointer";
            tile.style.background = "#0d0a10";

            if (item.media_type === "video") {
                const thumbImg = document.createElement("img");
                thumbImg.src = obtenerMiniaturaPost(item);
                thumbImg.alt = item.caption || "Video";
                thumbImg.className = "media-thumb";
                thumbImg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:cover;display:block;pointer-events:none;";
                thumbImg.onerror = function () {
                    this.onerror = null;
                    this.src = DEFAULT_VIDEO_POSTER;
                };
                tile.appendChild(thumbImg);

                const badge = document.createElement("span");
                badge.textContent = "▶";
                badge.style.cssText = [
                    "position:absolute",
                    "bottom:6px",
                    "left:6px",
                    "padding:2px 6px",
                    "border-radius:999px",
                    "background:rgba(13,10,16,0.72)",
                    "color:#ffffff",
                    "font-size:10px",
                    "line-height:1.2",
                    "pointer-events:none",
                    "z-index:3"
                ].join(";");
                tile.appendChild(badge);

                const probeVid = document.createElement("video");
                probeVid.muted = true;
                probeVid.playsInline = true;
                probeVid.preload = "metadata";
                probeVid.style.display = "none";
                probeVid.src = url;

                probeVid.addEventListener("loadeddata", () => {
                    try {
                        if (probeVid.videoWidth && probeVid.videoHeight && !item.thumbnail_url) {
                            const canvas = document.createElement("canvas");
                            canvas.width = probeVid.videoWidth;
                            canvas.height = probeVid.videoHeight;
                            const ctx = canvas.getContext("2d");
                            ctx.drawImage(probeVid, 0, 0, canvas.width, canvas.height);
                            const dataUrl = canvas.toDataURL("image/jpeg", 0.68);
                            if (dataUrl && dataUrl.startsWith("data:image/")) {
                                thumbImg.src = dataUrl;
                                if (item.id) guardarMiniaturaPostLocal(item.id, dataUrl);
                            }
                        }
                    } catch (_) {}
                    try {
                        probeVid.removeAttribute("src");
                        probeVid.load();
                    } catch (_) {}
                });
            } else {
                const img = document.createElement("img");
                img.src = url;
                img.alt = item.caption || "Publicación";
                img.className = "media-thumb";
                img.style.cssText = "position:absolute;inset:0;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:cover;display:block;pointer-events:none;";
                img.onerror = function () {
                    this.onerror = null;
                    this.style.display = "none";
                };
                tile.appendChild(img);
            }

            tile.addEventListener("click", () => {
                openLightbox(item, url);
            });

            if (isMe && myPlayerId) {
                const delBtn = document.createElement("button");
                delBtn.type = "button";
                delBtn.className = "media-delete-btn";
                delBtn.setAttribute("aria-label", "Eliminar publicación");
                delBtn.textContent = "✕";
                delBtn.style.cssText = [
                    "position:absolute",
                    "top:6px",
                    "right:6px",
                    "width:26px",
                    "height:26px",
                    "border-radius:50%",
                    "border:none",
                    "background:rgba(0,0,0,0.72)",
                    "color:#ffffff",
                    "font-size:13px",
                    "font-weight:700",
                    "line-height:1",
                    "cursor:pointer",
                    "z-index:5"
                ].join(";");

                delBtn.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    if (!confirm("¿Eliminar esta publicación?")) return;
                    try {
                        const res = await fetch(`${SERVER_URL}/api/media/${encodeURIComponent(item.id)}`, {
                            method: "DELETE",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ playerId: Number(myPlayerId) })
                        });
                        const data = await res.json();
                        if (res.ok && data.success) {
                            try {
                                localStorage.removeItem(`brvshli_post_thumb_${item.id}`);
                            } catch (_) {}
                            await loadUserMedia();
                            if (saveStatus) saveStatus.textContent = "Publicación eliminada";
                        } else if (saveStatus) {
                            saveStatus.textContent = "No se pudo eliminar";
                        }
                    } catch (_) {
                        if (saveStatus) saveStatus.textContent = "Error de conexión";
                    }
                });
                tile.appendChild(delBtn);
            }
        }

        mediaGrid.appendChild(tile);
    }
}

async function loadUserMedia() {
    if (!targetUserId) return;
    try {
        const res = await fetch(`${SERVER_URL}/api/player/${encodeURIComponent(targetUserId)}/media`);
        const data = await res.json();
        if (res.ok && data.success) {
            renderMediaGrid(data.media || []);
        }
    } catch (_) {}
}

async function initProfile() {
    if (!targetUserId) {
        if (nameEl) nameEl.textContent = "Usuario no encontrado";
        if (editProfilePencilBtn) editProfilePencilBtn.classList.add("hidden");
        if (addMediaFabBtn) addMediaFabBtn.classList.add("hidden");
        if (sendMessageBtn) sendMessageBtn.classList.add("hidden");
        if (editBioSection) editBioSection.classList.add("hidden");
        if (changePhotoLabel) changePhotoLabel.classList.add("hidden");
        if (addPostLabel) addPostLabel.classList.add("hidden");
        if (profileMenuWrap) profileMenuWrap.classList.add("hidden");
        return;
    }

    if (isMe && myPlayer) {
        renderProfile(myPlayer);
    } else if (activeProfile && String(activeProfile.id) === String(targetUserId)) {
        renderProfile(activeProfile);
    } else {
        renderProfile({ id: targetUserId, username: `Jugador ${targetUserId}` });
    }

    loadUserMedia();

    try {
        const res = await fetch(`${SERVER_URL}/api/chat/users`);
        const data = await res.json();
        if (data.success && Array.isArray(data.users)) {
            const found = data.users.find((u) => String(u.id) === String(targetUserId));
            if (found) {
                activeProfile = {
                    ...found,
                    id: String(found.id),
                    username: found.username || `Jugador ${found.id}`,
                    avatar_url: found.avatar_url || "",
                    bio: found.bio || ""
                };
                if (isMe && myPlayer) {
                    const updatedLocal = {
                        ...myPlayer,
                        username: found.username || myPlayer.username,
                        avatar_url: found.avatar_url,
                        bio: found.bio
                    };
                    localStorage.setItem("player", JSON.stringify(updatedLocal));
                    renderProfile(updatedLocal);
                } else {
                    sessionStorage.setItem("lb_selected_profile", JSON.stringify(activeProfile));
                    renderProfile(activeProfile);
                }
            }
        }
    } catch (_) {}
}

if (editProfilePencilBtn) {
    editProfilePencilBtn.addEventListener("click", () => {
        if (!isMe || !editBioSection) return;
        editBioSection.classList.toggle("hidden");
        if (!editBioSection.classList.contains("hidden") && editNameInput) {
            editNameInput.focus();
        }
    });
}

if (addMediaFabBtn) {
    addMediaFabBtn.addEventListener("click", () => {
        if (!isMe || !postMediaInput) return;
        postMediaInput.click();
    });
}

if (avatarInput) {
    avatarInput.addEventListener("change", async () => {
        if (!isMe || !myPlayerId) return;
        const file = avatarInput.files && avatarInput.files[0];
        if (!file) return;

        if (saveStatus) saveStatus.textContent = "Subiendo foto...";
        const formData = new FormData();
        formData.append("avatar", file);

        try {
            const res = await fetch(`${SERVER_URL}/api/player/${encodeURIComponent(myPlayerId)}/avatar`, {
                method: "POST",
                body: formData
            });
            const data = await res.json();
            if (data.success && data.player) {
                localStorage.setItem("player", JSON.stringify(data.player));
                renderProfile(data.player);
                if (saveStatus) saveStatus.textContent = "Foto actualizada";
            } else if (saveStatus) {
                saveStatus.textContent = "No se pudo subir la foto";
            }
        } catch (_) {
            if (saveStatus) saveStatus.textContent = "Error de conexión";
        }
    });
}

if (postMediaInput) {
    postMediaInput.addEventListener("change", async () => {
        if (!isMe || !myPlayerId) return;
        const file = postMediaInput.files && postMediaInput.files[0];
        if (!file) return;

        if (saveStatus) saveStatus.textContent = "Publicando...";
        const isVideo = String(file.type || "").startsWith("video/") || /\.(mp4|mov|webm|m4v|3gp)$/i.test(file.name || "");
        const thumbDataUrl = isVideo ? await generarMiniaturaDesdeArchivo(file) : null;

        const formData = new FormData();
        formData.append("file", file);
        formData.append("contextType", "post");

        try {
            const res = await fetch(`${SERVER_URL}/api/player/${encodeURIComponent(myPlayerId)}/media`, {
                method: "POST",
                body: formData
            });
            const data = await res.json();
            postMediaInput.value = "";
            if (res.ok && data.success) {
                const createdId = data.media?.id || data.id;
                if (thumbDataUrl && createdId) {
                    guardarMiniaturaPostLocal(createdId, thumbDataUrl);
                }
                await loadUserMedia();
                if (saveStatus) saveStatus.textContent = "Publicado";
            } else if (saveStatus) {
                saveStatus.textContent = "No se pudo publicar";
            }
        } catch (_) {
            postMediaInput.value = "";
            if (saveStatus) saveStatus.textContent = "Error de conexión";
        }
    });
}

if (saveProfileBtn) {
    saveProfileBtn.addEventListener("click", async () => {
        if (!isMe || !myPlayerId || !bioInput) return;
        if (saveStatus) saveStatus.textContent = "Guardando...";

        const nextUsername = editNameInput && editNameInput.value.trim()
            ? editNameInput.value.trim()
            : (myPlayer?.username || "");

        try {
            const res = await fetch(`${SERVER_URL}/api/player/${encodeURIComponent(myPlayerId)}/profile`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    actorId: Number(myPlayerId),
                    username: nextUsername,
                    bio: bioInput.value
                })
            });
            const data = await res.json();
            if (data.success && data.player) {
                localStorage.setItem("player", JSON.stringify(data.player));
                renderProfile(data.player);
                if (saveStatus) saveStatus.textContent = "Perfil guardado";
            } else if (saveStatus) {
                saveStatus.textContent = "No se pudo guardar";
            }
        } catch (_) {
            if (saveStatus) saveStatus.textContent = "Error de conexión";
        }
    });
}

if (deleteAccountBtn) {
    deleteAccountBtn.addEventListener("click", async () => {
        if (!isMe || !myPlayerId) return;
        const confirmed = confirm("¿Seguro que quieres eliminar tu cuenta y todas tus fotos y videos de forma permanente?");
        if (!confirmed) return;

        if (saveStatus) saveStatus.textContent = "Eliminando cuenta...";
        try {
            const res = await fetch(`${SERVER_URL}/api/account/delete`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerId: Number(myPlayerId) })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                localStorage.removeItem("player");
                sessionStorage.removeItem("lb_selected_profile");
                alert("Tu cuenta ha sido eliminada.");
                location.href = "index.html";
            } else if (saveStatus) {
                saveStatus.textContent = "No se pudo eliminar la cuenta";
            }
        } catch (_) {
            if (saveStatus) saveStatus.textContent = "Error de conexión";
        }
    });
}

if (profileMoreBtn && profileMoreMenu) {
    profileMoreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        profileMoreMenu.classList.toggle("hidden");
    });

    document.addEventListener("click", (e) => {
        if (!profileMenuWrap?.contains(e.target)) {
            profileMoreMenu.classList.add("hidden");
        }
    });

    profileMoreMenu.querySelectorAll("[data-report-action]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const actionType = btn.getAttribute("data-report-action") || "Reportar";
            profileMoreMenu.classList.add("hidden");

            const reportedName = activeProfile?.username || nameEl?.textContent || `Jugador ${targetUserId}`;
            const reason = prompt(`Motivo para ${actionType.toLowerCase()} a ${reportedName} (opcional):`);
            if (reason === null) return;

            try {
                await fetch(`${SERVER_URL}/api/report`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        reporterId: myPlayerId,
                        reportedUserId: targetUserId ? String(targetUserId) : null,
                        reportedUsername: reportedName,
                        actionType,
                        source: "perfil",
                        reason: reason.trim() || null
                    })
                });
                alert(`${actionType} enviado. Revisaremos este perfil.`);
            } catch (_) {
                alert("No se pudo enviar el reporte en este momento.");
            }
        });
    });
}

if (backBtn) {
    backBtn.addEventListener("click", () => {
        location.href = "conocer.html";
    });
}

if (sendMessageBtn) {
    sendMessageBtn.addEventListener("click", () => {
        if (!targetUserId || isMe) return;

        const payload = activeProfile || {
            id: String(targetUserId),
            username: `Jugador ${targetUserId}`,
            avatar_url: ""
        };

        try {
            sessionStorage.setItem("lb_chat_target", JSON.stringify(payload));
        } catch (_) {}

        location.href = `chat.html?userId=${encodeURIComponent(String(targetUserId))}`;
    });
}

initProfile();
