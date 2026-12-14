const SERVER_URL = "https://space-duel-server-1.onrender.com";

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140"><rect width="140" height="140" fill="#232834"/><circle cx="70" cy="52" r="24" fill="#6b778d"/><path d="M28 118c4-23 21-35 42-35s38 12 42 35" fill="#6b778d"/></svg>'
);

const backBtn = document.getElementById("backBtn");
const headerTitle = document.getElementById("headerTitle");
const avatarEl = document.getElementById("profileAvatar");
const changePhotoLabel = document.getElementById("changePhotoLabel");
const avatarInput = document.getElementById("avatarInput");
const addPostLabel = document.getElementById("addPostLabel");
const postMediaInput = document.getElementById("postMediaInput");
const nameEl = document.getElementById("profileName");
const bioTextEl = document.getElementById("profileBioText");
const editBioSection = document.getElementById("editBioSection");
const bioInput = document.getElementById("bioInput");
const saveProfileBtn = document.getElementById("saveProfileBtn");
const saveStatus = document.getElementById("saveStatus");
const deleteAccountBtn = document.getElementById("deleteAccountBtn");
const sendMessageBtn = document.getElementById("sendMessageBtn");
const profileMenuWrap = document.getElementById("profileMenuWrap");
const profileMoreBtn = document.getElementById("profileMoreBtn");
const profileMoreMenu = document.getElementById("profileMoreMenu");
const mediaGrid = document.getElementById("mediaGrid");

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
    if (rawUrl.startsWith("http") || rawUrl.startsWith("data:")) return rawUrl;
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
        const vid = document.createElement("video");
        vid.src = url;
        vid.controls = true;
        vid.autoplay = true;
        vid.playsInline = true;
        vid.style.cssText = "max-width:100%;max-height:85vh;border-radius:10px;background:#000;";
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

function renderProfile(profile) {
    const username = profile?.username || `Jugador ${profile?.id || ""}`.trim();
    const avatar = resolveMediaUrl(profile?.avatar_url || profile?.avatar || profile?.photo_url);
    const bio = typeof profile?.bio === "string" ? profile.bio : "";

    if (avatarEl) {
        avatarEl.style.display = "block";
        avatarEl.src = avatar;
        avatarEl.alt = username;
    }
    if (nameEl) {
        nameEl.textContent = username || "Jugador";
    }

    if (isMe) {
        if (headerTitle) headerTitle.textContent = "Mi perfil";
        if (changePhotoLabel) changePhotoLabel.classList.remove("hidden");
        if (avatarInput) avatarInput.disabled = false;
        if (addPostLabel) addPostLabel.classList.remove("hidden");
        if (postMediaInput) postMediaInput.disabled = false;
        if (editBioSection) editBioSection.classList.remove("hidden");
        if (bioInput) {
            bioInput.disabled = false;
            bioInput.readOnly = false;
            bioInput.value = bio;
        }
        if (saveProfileBtn) saveProfileBtn.disabled = false;
        if (bioTextEl) bioTextEl.classList.add("hidden");
        if (sendMessageBtn) sendMessageBtn.classList.add("hidden");
        if (profileMenuWrap) profileMenuWrap.classList.add("hidden");
    } else {
        if (headerTitle) headerTitle.textContent = "Perfil";
        if (changePhotoLabel) changePhotoLabel.classList.add("hidden");
        if (avatarInput) avatarInput.disabled = true;
        if (addPostLabel) addPostLabel.classList.add("hidden");
        if (postMediaInput) postMediaInput.disabled = true;
        if (editBioSection) editBioSection.classList.add("hidden");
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

        const item = posts[i];
        if (item && item.public_url) {
            const url = resolveMediaUrl(item.public_url);
            tile.style.position = "relative";
            tile.style.cursor = "pointer";

            if (item.media_type === "video") {
                const vid = document.createElement("video");
                vid.src = url;
                vid.className = "media-thumb";
                vid.controls = false;
                vid.muted = true;
                vid.playsInline = true;
                vid.preload = "metadata";
                vid.style.pointerEvents = "none";
                tile.appendChild(vid);
            } else {
                const img = document.createElement("img");
                img.src = url;
                img.alt = item.caption || "Publicación";
                img.className = "media-thumb";
                img.style.pointerEvents = "none";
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
                    id: String(found.id),
                    username: found.username || `Jugador ${found.id}`,
                    avatar_url: found.avatar_url || "",
                    bio: found.bio || ""
                };
                if (isMe && myPlayer) {
                    const updatedLocal = { ...myPlayer, avatar_url: found.avatar_url, bio: found.bio };
                    localStorage.setItem("player", JSON.stringify(updatedLocal));
                } else {
                    sessionStorage.setItem("lb_selected_profile", JSON.stringify(activeProfile));
                }
                renderProfile(activeProfile);
            }
        }
    } catch (_) {}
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

        try {
            const res = await fetch(`${SERVER_URL}/api/player/${encodeURIComponent(myPlayerId)}/profile`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    actorId: Number(myPlayerId),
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