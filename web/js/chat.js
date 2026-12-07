// ========================================
// LAUGH BATTLES - CHAT MODULE
// ========================================

const SERVER_URL = "https://space-duel-server-1.onrender.com";
const MAX_CACHED_MESSAGES = 100;

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" fill="#232834"/><circle cx="40" cy="30" r="14" fill="#6b778d"/><path d="M16 68c2-13 12-20 24-20s22 7 24 20" fill="#6b778d"/></svg>'
);

const userListView = document.getElementById("userListView");
const chatRoomView = document.getElementById("chatRoomView");
const userListEl = document.getElementById("userList");
const usersStatusEl = document.getElementById("usersStatus");
const backToUsersBtn = document.getElementById("backToUsersBtn");
const peerAvatarEl = document.getElementById("peerAvatar");
const chatTitleEl = document.getElementById("chatTitle");
const chatStatusEl = document.getElementById("chatStatus");

const input = document.getElementById("messageInput");
const button = document.getElementById("sendBtn");
const messages = document.getElementById("messages");
const form = document.getElementById("chatForm");

function resolveAvatarUrl(user) {
    if (!user || typeof user !== "object") return DEFAULT_AVATAR;
    const raw = user.avatar_url || user.photo_url || user.avatar || user.photo || "";
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return DEFAULT_AVATAR;
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("data:")) {
        return trimmed;
    }
    return `${SERVER_URL}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

function getCurrentPlayer() {
    try {
        const raw = localStorage.getItem("player");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.id) return null;
        return {
            id: String(parsed.id),
            username: parsed.username || `Jugador ${parsed.id}`,
            avatarUrl: resolveAvatarUrl(parsed)
        };
    } catch (_) {
        return null;
    }
}

const currentPlayer = getCurrentPlayer();
const myUserId = currentPlayer ? currentPlayer.id : null;
let selectedUser = null;

const socket = typeof io === "function" && myUserId
    ? io(SERVER_URL, { query: { userId: myUserId } })
    : null;

function getPairCacheKey(otherUserId) {
    return `lb_chat_${myUserId}_${otherUserId}`;
}

function loadPairCache(otherUserId) {
    if (!myUserId || !otherUserId) return [];
    try {
        const raw = localStorage.getItem(getPairCacheKey(otherUserId));
        return raw ? JSON.parse(raw) : [];
    } catch (_) {
        return [];
    }
}

function saveToPairCache(otherUserId, msg) {
    if (!myUserId || !otherUserId) return;
    try {
        const list = loadPairCache(otherUserId);
        if (list.some((item) => item.id === msg.id)) return;
        list.push(msg);
        const trimmed = list.slice(-MAX_CACHED_MESSAGES);
        localStorage.setItem(getPairCacheKey(otherUserId), JSON.stringify(trimmed));
    } catch (_) {}
}

function getChattedUserIds() {
    if (!myUserId) return new Set();
    const prefix = `lb_chat_${myUserId}_`;
    const ids = new Set();

    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith(prefix)) continue;

            const otherId = key.slice(prefix.length);
            if (!otherId) continue;

            const history = loadPairCache(otherId);
            if (Array.isArray(history) && history.length > 0) {
                ids.add(String(otherId));
            }
        }
    } catch (_) {}

    return ids;
}

function renderMessage({ text, sender }) {
    if (!messages) return;
    const div = document.createElement("div");
    div.className = sender === "me" ? "message me" : "message other";
    div.textContent = text;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
}

function openChatWithUser(user) {
    selectedUser = {
        id: String(user.id),
        username: user.username || `Jugador ${user.id}`,
        avatar: resolveAvatarUrl(user)
    };

    if (chatTitleEl) chatTitleEl.textContent = selectedUser.username;
    if (peerAvatarEl) {
        peerAvatarEl.onerror = () => {
            peerAvatarEl.onerror = null;
            peerAvatarEl.src = DEFAULT_AVATAR;
        };
        peerAvatarEl.src = selectedUser.avatar;
        peerAvatarEl.alt = selectedUser.username;
    }

    if (messages) {
        messages.innerHTML = "";
        loadPairCache(selectedUser.id).forEach((item) => {
            renderMessage({ text: item.text, sender: item.sender });
        });
    }

    if (userListView) userListView.classList.remove("active");
    if (chatRoomView) chatRoomView.classList.add("active");
    if (input) input.focus();
}

function showUserList() {
    selectedUser = null;
    if (chatRoomView) chatRoomView.classList.remove("active");
    if (userListView) userListView.classList.add("active");
    loadUsers();
}

async function loadUsers(preselectUserId = null) {
    if (!userListEl) return;

    if (!myUserId) {
        if (usersStatusEl) usersStatusEl.textContent = "Sin sesión";
        userListEl.innerHTML = "";
        const notice = document.createElement("div");
        notice.className = "empty-users";
        notice.textContent = "Inicia sesión para ver tus chats.";
        userListEl.appendChild(notice);
        return;
    }

    if (usersStatusEl) usersStatusEl.textContent = "Cargando...";

    try {
        const numericId = Number(myUserId);
        const query = Number.isInteger(numericId) && numericId > 0
            ? `?excludeId=${encodeURIComponent(numericId)}`
            : "";

        const res = await fetch(`${SERVER_URL}/api/chat/users${query}`);
        const data = await res.json();

        if (!data.success || !Array.isArray(data.users)) {
            if (usersStatusEl) usersStatusEl.textContent = "Error";
            return;
        }

        const chattedIds = getChattedUserIds();
        const filteredUsers = data.users.filter((user) => chattedIds.has(String(user.id)));

        filteredUsers.sort((a, b) => {
            const histA = loadPairCache(String(a.id));
            const histB = loadPairCache(String(b.id));
            const lastA = histA.length ? (histA[histA.length - 1].timestamp || 0) : 0;
            const lastB = histB.length ? (histB[histB.length - 1].timestamp || 0) : 0;
            return lastB - lastA;
        });

        userListEl.innerHTML = "";

        if (filteredUsers.length === 0) {
            if (usersStatusEl) usersStatusEl.textContent = "0";
            const empty = document.createElement("div");
            empty.className = "empty-users";
            empty.textContent = "Aún no tienes conversaciones.";
            userListEl.appendChild(empty);
        } else {
            if (usersStatusEl) usersStatusEl.textContent = `${filteredUsers.length}`;

            filteredUsers.forEach((user) => {
                const item = document.createElement("button");
                item.type = "button";
                item.className = "user-item";

                const avatar = document.createElement("img");
                avatar.className = "avatar-md";
                avatar.onerror = () => {
                    avatar.onerror = null;
                    avatar.src = DEFAULT_AVATAR;
                };
                avatar.src = resolveAvatarUrl(user);
                avatar.alt = user.username || "Jugador";

                const name = document.createElement("span");
                name.className = "user-name";
                name.textContent = user.username || `Jugador ${user.id}`;

                item.appendChild(avatar);
                item.appendChild(name);

                item.addEventListener("click", () => {
                    openChatWithUser(user);
                });

                userListEl.appendChild(item);
            });
        }

        if (preselectUserId) {
            const found = data.users.find((u) => String(u.id) === String(preselectUserId));
            if (found) {
                openChatWithUser(found);
            }
        }
    } catch (_) {
        if (usersStatusEl) usersStatusEl.textContent = "Sin conexión";
    }
}

function createMessageId() {
    return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function sendMessage() {
    if (!input || !selectedUser || !myUserId) return;
    const text = input.value.trim();
    if (text === "") return;

    const payload = {
        id: createMessageId(),
        senderId: myUserId,
        targetUserId: selectedUser.id,
        text,
        timestamp: Date.now()
    };

    renderMessage({ text: payload.text, sender: "me" });
    saveToPairCache(selectedUser.id, { ...payload, sender: "me" });

    if (socket && socket.connected) {
        socket.emit("chat:send", payload);
    }

    input.value = "";
    input.focus();

    if (typeof onChatMessageSent === "function") {
        onChatMessageSent();
    }
}

if (socket) {
    socket.on("connect", () => {
        if (chatStatusEl) chatStatusEl.textContent = "En línea";
        socket.emit("chat:register", { userId: myUserId });
    });

    socket.on("disconnect", () => {
        if (chatStatusEl) chatStatusEl.textContent = "Desconectado";
    });

    socket.on("chat:message", (payload) => {
        if (!payload || !payload.id || !payload.senderId || typeof payload.text !== "string") return;

        const senderId = String(payload.senderId);
        const msgRecord = {
            id: String(payload.id),
            senderId,
            targetUserId: myUserId,
            text: payload.text,
            timestamp: payload.timestamp || Date.now(),
            sender: "other"
        };

        saveToPairCache(senderId, msgRecord);

        if (selectedUser && selectedUser.id === senderId) {
            renderMessage({ text: msgRecord.text, sender: "other" });
        } else if (userListView && userListView.classList.contains("active")) {
            loadUsers();
        }

        socket.emit("chat:ack", {
            messageId: msgRecord.id,
            userId: myUserId
        });
    });
}

if (backToUsersBtn) {
    backToUsersBtn.addEventListener("click", showUserList);
}

if (button) {
    button.addEventListener("click", (event) => {
        event.preventDefault();
        sendMessage();
    });
}

if (input) {
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendMessage();
        }
    });
}

if (form) {
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        sendMessage();
    });
}

const initialTargetUserId = new URLSearchParams(window.location.search).get("userId");
loadUsers(initialTargetUserId);