const SERVER_URL = "https://space-duel-server-1.onrender.com";

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140"><rect width="140" height="140" fill="#232834"/><circle cx="70" cy="52" r="24" fill="#6b778d"/><path d="M28 118c4-23 21-35 42-35s38 12 42 35" fill="#6b778d"/></svg>'
);

const backBtn = document.getElementById("backBtn");
const headerTitle = document.getElementById("headerTitle");
const avatarEl = document.getElementById("profileAvatar");
const changePhotoLabel = document.getElementById("changePhotoLabel");
const avatarInput = document.getElementById("avatarInput");
const nameEl = document.getElementById("profileName");
const bioTextEl = document.getElementById("profileBioText");
const editBioSection = document.getElementById("editBioSection");
const bioInput = document.getElementById("bioInput");
const saveProfileBtn = document.getElementById("saveProfileBtn");
const saveStatus = document.getElementById("saveStatus");
const sendMessageBtn = document.getElementById("sendMessageBtn");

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

function resolveAvatarUrl(rawUrl) {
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

if (avatarEl) {
    avatarEl.style.objectFit = "cover";
    avatarEl.addEventListener("error", () => {
        avatarEl.src = DEFAULT_AVATAR;
    });
}

function renderProfile(profile) {
    const username = profile?.username || `Jugador ${profile?.id || ""}`.trim();
    const avatar = resolveAvatarUrl(profile?.avatar_url || profile?.avatar || profile?.photo_url);
    const bio = typeof profile?.bio === "string" ? profile.bio : "";

    if (avatarEl) {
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
        if (editBioSection) editBioSection.classList.remove("hidden");
        if (bioInput) {
            bioInput.disabled = false;
            bioInput.readOnly = false;
            bioInput.value = bio;
        }
        if (saveProfileBtn) saveProfileBtn.disabled = false;
        if (bioTextEl) bioTextEl.classList.add("hidden");
        if (sendMessageBtn) sendMessageBtn.classList.add("hidden");
    } else {
        if (headerTitle) headerTitle.textContent = "Perfil";
        if (changePhotoLabel) changePhotoLabel.classList.add("hidden");
        if (avatarInput) avatarInput.disabled = true;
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
    }
}

async function initProfile() {
    if (!targetUserId) {
        if (nameEl) nameEl.textContent = "Usuario no encontrado";
        if (sendMessageBtn) sendMessageBtn.classList.add("hidden");
        if (editBioSection) editBioSection.classList.add("hidden");
        if (changePhotoLabel) changePhotoLabel.classList.add("hidden");
        return;
    }

    if (isMe && myPlayer) {
        renderProfile(myPlayer);
    } else if (activeProfile && String(activeProfile.id) === String(targetUserId)) {
        renderProfile(activeProfile);
    } else {
        renderProfile({ id: targetUserId, username: `Jugador ${targetUserId}` });
    }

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