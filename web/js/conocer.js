const SERVER_URL = "https://space-duel-server-1.onrender.com";

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#232834"/><circle cx="60" cy="44" r="21" fill="#6b778d"/><path d="M24 102c3-20 18-30 36-30s33 10 36 30" fill="#6b778d"/></svg>'
);

const cardsGrid = document.getElementById("cardsGrid");
const statusEl = document.getElementById("discoverStatus");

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

function openProfile(user) {
    const cleanUser = {
        id: String(user.id),
        username: user.username || `Jugador ${user.id}`,
        avatar: user.avatar_url || user.photo_url || DEFAULT_AVATAR
    };

    try {
        sessionStorage.setItem("lb_selected_profile", JSON.stringify(cleanUser));
    } catch (_) {}

    location.href = `perfil.html?userId=${encodeURIComponent(cleanUser.id)}`;
}

async function loadPeople() {
    if (!cardsGrid) return;
    if (statusEl) statusEl.textContent = "Cargando...";

    try {
        const myId = getCurrentPlayerId();
        const numericId = Number(myId);
        const query = Number.isInteger(numericId) && numericId > 0
            ? `?excludeId=${encodeURIComponent(numericId)}`
            : "";

        const res = await fetch(`${SERVER_URL}/api/chat/users${query}`);
        const data = await res.json();

        if (!data.success || !Array.isArray(data.users)) {
            if (statusEl) statusEl.textContent = "Error";
            return;
        }

        cardsGrid.innerHTML = "";

        if (data.users.length === 0) {
            if (statusEl) statusEl.textContent = "0";
            const empty = document.createElement("div");
            empty.className = "empty-state";
            empty.textContent = "No hay personas disponibles por ahora.";
            cardsGrid.appendChild(empty);
            return;
        }

        if (statusEl) statusEl.textContent = `${data.users.length}`;

        data.users.forEach((user) => {
            const card = document.createElement("button");
            card.type = "button";
            card.className = "person-card";
            card.setAttribute("role", "listitem");

            const avatar = document.createElement("img");
            avatar.className = "person-avatar";
            avatar.src = user.avatar_url || user.photo_url || DEFAULT_AVATAR;
            avatar.alt = user.username || "Jugador";

            const name = document.createElement("span");
            name.className = "person-name";
            name.textContent = user.username || `Jugador ${user.id}`;

            card.appendChild(avatar);
            card.appendChild(name);

            card.addEventListener("click", () => {
                openProfile(user);
            });

            cardsGrid.appendChild(card);
        });
    } catch (_) {
        if (statusEl) statusEl.textContent = "Sin conexión";
    }
}

loadPeople();