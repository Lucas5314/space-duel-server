const SERVER_URL = "https://space-duel-server-1.onrender.com";
const REFRESH_INTERVAL_MS = 45000;

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#232834"/><circle cx="60" cy="44" r="21" fill="#6b778d"/><path d="M24 102c3-20 18-30 36-30s33 10 36 30" fill="#6b778d"/></svg>'
);

const cardsGrid = document.getElementById("cardsGrid");
const statusEl = document.getElementById("discoverStatus");

let refreshTimerId = null;
let isFetchingPeople = false;

function getCurrentPlayerId() {
    try {
        const raw = localStorage.getItem("player");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.id ? String(parsed.id) : null;
    } catch (_) {
        return null;
    }
}

function resolvePhotoUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed === DEFAULT_AVATAR || trimmed.startsWith("data:image/svg+xml")) {
        return "";
    }
    if (trimmed.startsWith("/")) {
        return `${SERVER_URL}${trimmed}`;
    }
    return trimmed;
}

function hasValidPhoto(user) {
    if (!user || typeof user !== "object") return false;
    const myId = getCurrentPlayerId();
    if (myId && String(user.id) === myId) return false;

    const photo = resolvePhotoUrl(user.avatar_url || user.photo_url || "");
    return photo.length > 0;
}

function shuffleArray(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function openProfile(user, resolvedPhoto) {
    const cleanUser = {
        id: String(user.id),
        username: user.username || `Jugador ${user.id}`,
        avatar: resolvedPhoto || DEFAULT_AVATAR,
        bio: typeof user.bio === "string" ? user.bio : ""
    };

    try {
        sessionStorage.setItem("lb_selected_profile", JSON.stringify(cleanUser));
    } catch (_) {}

    location.href = `perfil.html?userId=${encodeURIComponent(cleanUser.id)}`;
}

function updateVisibleCount() {
    if (!cardsGrid || !statusEl) return;
    const visibleCards = cardsGrid.querySelectorAll(".person-card").length;
    statusEl.textContent = `${visibleCards}`;
    if (visibleCards === 0 && !cardsGrid.querySelector(".empty-state")) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = "No hay personas con foto disponibles por ahora.";
        cardsGrid.appendChild(empty);
    }
}

async function loadPeople({ silent = false } = {}) {
    if (!cardsGrid || isFetchingPeople) return;
    isFetchingPeople = true;

    if (!silent && statusEl) {
        statusEl.textContent = "Cargando...";
    }

    try {
        const myId = getCurrentPlayerId();
        const numericId = Number(myId);
        const query = Number.isInteger(numericId) && numericId > 0
            ? `?excludeId=${encodeURIComponent(numericId)}`
            : "";

        const res = await fetch(`${SERVER_URL}/api/chat/users${query}`);
        const data = await res.json();

        if (!data.success || !Array.isArray(data.users)) {
            if (!silent && statusEl) statusEl.textContent = "Error";
            return;
        }

        const withPhoto = shuffleArray(data.users.filter(hasValidPhoto));

        cardsGrid.innerHTML = "";

        if (withPhoto.length === 0) {
            if (statusEl) statusEl.textContent = "0";
            const empty = document.createElement("div");
            empty.className = "empty-state";
            empty.textContent = "No hay personas con foto disponibles por ahora.";
            cardsGrid.appendChild(empty);
            return;
        }

        if (statusEl) statusEl.textContent = `${withPhoto.length}`;

        withPhoto.forEach((user) => {
            const photoUrl = resolvePhotoUrl(user.avatar_url || user.photo_url || "");

            const card = document.createElement("button");
            card.type = "button";
            card.className = "person-card";
            card.setAttribute("role", "listitem");

            const avatar = document.createElement("img");
            avatar.className = "person-avatar";
            avatar.src = photoUrl;
            avatar.alt = user.username || "Jugador";
            avatar.loading = "lazy";
            avatar.style.objectFit = "cover";
            avatar.style.objectPosition = "center";
            avatar.addEventListener("error", () => {
                card.remove();
                updateVisibleCount();
            });

            const name = document.createElement("span");
            name.className = "person-name";
            name.textContent = user.username || `Jugador ${user.id}`;

            card.appendChild(avatar);
            card.appendChild(name);

            card.addEventListener("click", () => {
                openProfile(user, photoUrl);
            });

            cardsGrid.appendChild(card);
        });
    } catch (_) {
        if (!silent && statusEl) statusEl.textContent = "Sin conexión";
    } finally {
        isFetchingPeople = false;
    }
}

function startPeriodicRefresh() {
    stopPeriodicRefresh();
    refreshTimerId = setInterval(() => {
        if (document.visibilityState === "visible") {
            loadPeople({ silent: true });
        }
    }, REFRESH_INTERVAL_MS);
}

function stopPeriodicRefresh() {
    if (refreshTimerId !== null) {
        clearInterval(refreshTimerId);
        refreshTimerId = null;
    }
}

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        loadPeople({ silent: true });
        startPeriodicRefresh();
    } else {
        stopPeriodicRefresh();
    }
});

loadPeople();
startPeriodicRefresh();