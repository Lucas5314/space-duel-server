const express = require("express");
const db = require("./database/db");
const http = require("http");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const { Server } = require("socket.io");
const cors = require("cors");
const googlePlay = require("./economy/googlePlay");
const { OAuth2Client } = require("google-auth-library");

const { createMatchmaking } = require("./matchmaking");
const { createRoomsHandler } = require("./rooms");

const googleClient = new OAuth2Client();

const GOOGLE_WEB_CLIENT_ID =
    "73289370828-9sq2pqa6vnk8ukki4bepa154hoke12eb.apps.googleusercontent.com";

const NO_ADS_SUBSCRIPTION_SKU = process.env.NO_ADS_SUB_SKU || "no_ads_monthly_5";
const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*"
    }
});

app.use(express.json({ limit: "2mb" }));
app.use(cors());

// ======================================
// ARCHIVOS ESTÁTICOS Y SUBIDAS
// ======================================

const webDir = path.join(__dirname, "web");
const uploadsDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

app.use(express.static(webDir));
app.use("/uploads", express.static(uploadsDir));

const appAdsPath = path.join(__dirname, "app-ads.txt");
if (fs.existsSync(appAdsPath)) {
    app.get("/app-ads.txt", (req, res) => {
        res.sendFile(appAdsPath);
    });
}

const storage = multer.diskStorage({
    destination(req, file, cb) {
        cb(null, uploadsDir);
    },
    filename(req, file, cb) {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});

const upload = multer({ storage });

app.post("/upload", upload.single("video"), (req, res) => {
    if (!req.file) {
        return res.json({ success: false });
    }

    res.json({
        success: true,
        url: "/uploads/" + req.file.filename
    });
});

// ======================================
// GOOGLE LOGIN (SOLO VINCULAR / SUSCRIBIR)
// ======================================

app.post("/api/auth/google", async (req, res) => {
    try {
        const { idToken, username } = req.body;

        if (!idToken || !username) {
            return res.status(400).json({
                success: false,
                error: "Faltan datos de autenticación."
            });
        }

        const cleanUsername = username.trim();

        if (cleanUsername.length < 3 || cleanUsername.length > 20) {
            return res.status(400).json({
                success: false,
                error: "Nombre de usuario inválido."
            });
        }

        const ticket = await googleClient.verifyIdToken({
            idToken,
            audience: GOOGLE_WEB_CLIENT_ID
        });

        const payload = ticket.getPayload();

        if (!payload || !payload.email || !payload.sub || payload.email_verified !== true) {
            return res.status(401).json({
                success: false,
                error: "La identidad de Google no es válida."
            });
        }

        const googleId = payload.sub;
        const email = payload.email.toLowerCase();

        const byGoogle = await db.query(
            `SELECT * FROM public.players WHERE google_id = $1 LIMIT 1`,
            [googleId]
        );

        if (byGoogle.rows.length > 0) {
            const player = byGoogle.rows[0];
            if (player.email && player.email.toLowerCase() !== email) {
                return res.status(409).json({
                    success: false,
                    error: "La cuenta de Google no coincide con el correo registrado."
                });
            }
            return res.json({ success: true, isNewPlayer: false, player });
        }

        const byEmail = await db.query(
            `SELECT * FROM public.players WHERE email = $1 LIMIT 1`,
            [email]
        );

        if (byEmail.rows.length > 0) {
            const player = byEmail.rows[0];
            if (player.google_id && player.google_id !== googleId) {
                return res.status(409).json({
                    success: false,
                    error: "Este correo ya está vinculado a otra cuenta."
                });
            }
            const updated = await db.query(
                `UPDATE public.players
                 SET google_id = $1, is_guest = FALSE
                 WHERE id = $2
                 RETURNING *`,
                [googleId, player.id]
            );
            return res.json({ success: true, isNewPlayer: false, player: updated.rows[0] });
        }

        const inserted = await db.query(
            `INSERT INTO public.players (google_id, email, username, is_guest)
             VALUES ($1, $2, $3, FALSE)
             RETURNING *`,
            [googleId, email, cleanUsername]
        );

        return res.json({
            success: true,
            isNewPlayer: true,
            player: inserted.rows[0]
        });
    } catch (error) {
        console.error("ERROR GOOGLE LOGIN:", error);
        return res.status(500).json({
            success: false,
            error: "Error al autenticar con Google."
        });
    }
});

// ======================================
// ESTADO DE SUSCRIPCIÓN SIN ANUNCIOS ($5/MES)
// ======================================

app.get("/api/player/:id/subscription", async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    try {
        const result = await db.query(
            `SELECT id, username, email, no_ads_until
             FROM public.players
             WHERE id = $1
             LIMIT 1`,
            [playerId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        const player = result.rows[0];
        const active = player.no_ads_until
            ? new Date(player.no_ads_until).getTime() > Date.now()
            : false;

        return res.json({
            success: true,
            noAdsActive: active,
            noAdsUntil: player.no_ads_until
        });
    } catch (error) {
        console.error("ERROR CONSULTANDO SUSCRIPCIÓN:", error);
        return res.status(500).json({ success: false, error: "SUBSCRIPTION_CHECK_ERROR" });
    }
});

app.post("/api/purchases/subscription", async (req, res) => {
    const { playerId, productId, purchaseToken } = req.body;
    const numericPlayerId = Number(playerId);

    if (!Number.isInteger(numericPlayerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    const sku = typeof productId === "string" && productId.trim()
        ? productId.trim()
        : NO_ADS_SUBSCRIPTION_SKU;

    if (typeof purchaseToken !== "string" || purchaseToken.length === 0) {
        return res.status(400).json({ success: false, error: "INVALID_PURCHASE_TOKEN" });
    }

    try {
        let expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

        if (typeof googlePlay.getSubscriptionPurchase === "function") {
            const subData = await googlePlay.getSubscriptionPurchase(sku, purchaseToken);
            if (subData?.expiryTimeMillis) {
                const ms = Number(subData.expiryTimeMillis);
                if (Number.isFinite(ms) && ms > Date.now()) {
                    expiresAt = new Date(ms);
                } else {
                    return res.status(409).json({
                        success: false,
                        error: "SUBSCRIPTION_EXPIRED"
                    });
                }
            }
        }

        await db.query(
            `INSERT INTO public.google_purchases
                (player_id, product_id, purchase_token, expires_at, status)
             VALUES ($1, $2, $3, $4, 'active')
             ON CONFLICT (purchase_token) DO UPDATE
             SET expires_at = EXCLUDED.expires_at, status = 'active'`,
            [numericPlayerId, sku, purchaseToken, expiresAt.toISOString()]
        );

        const updatedPlayer = await db.query(
            `UPDATE public.players
             SET no_ads_until = GREATEST(COALESCE(no_ads_until, NOW()), $1::timestamptz)
             WHERE id = $2
             RETURNING *`,
            [expiresAt.toISOString(), numericPlayerId]
        );

        if (updatedPlayer.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        const player = updatedPlayer.rows[0];
        return res.json({
            success: true,
            noAdsActive: true,
            noAdsUntil: player.no_ads_until,
            player
        });
    } catch (error) {
        console.error("ERROR ACTIVANDO SUSCRIPCIÓN:", error);
        return res.status(500).json({
            success: false,
            error: error.message || "SUBSCRIPTION_PURCHASE_ERROR"
        });
    }
});

// ======================================
// PERFIL Y USUARIOS DE CHAT DESDE SUPABASE
// ======================================

app.get("/api/chat/users", async (req, res) => {
    const excludeId = Number(req.query.excludeId);

    try {
        const result = Number.isInteger(excludeId) && excludeId > 0
            ? await db.query(
                `SELECT id, username, avatar_url, bio
                 FROM public.players
                 WHERE id <> $1
                 ORDER BY id DESC`,
                [excludeId]
            )
            : await db.query(
                `SELECT id, username, avatar_url, bio
                 FROM public.players
                 ORDER BY id DESC`
            );

        return res.json({
            success: true,
            users: result.rows
        });
    } catch (error) {
        console.error("ERROR CARGANDO USUARIOS DE CHAT:", error);
        return res.status(500).json({
            success: false,
            error: "CHAT_USERS_LOAD_ERROR"
        });
    }
});

app.post("/api/player/:id/avatar", upload.single("avatar"), async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId) || !req.file) {
        return res.status(400).json({ success: false, error: "INVALID_AVATAR_UPLOAD" });
    }

    const avatarUrl = "/uploads/" + req.file.filename;

    try {
        const updated = await db.query(
            `UPDATE public.players
             SET avatar_url = $1
             WHERE id = $2
             RETURNING *`,
            [avatarUrl, playerId]
        );

        if (updated.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        return res.json({
            success: true,
            avatarUrl,
            player: updated.rows[0]
        });
    } catch (error) {
        console.error("ERROR GUARDANDO AVATAR:", error);
        return res.status(500).json({ success: false, error: "AVATAR_SAVE_ERROR" });
    }
});

app.post("/api/player/:id/profile", async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    const cleanBio = typeof req.body?.bio === "string"
        ? req.body.bio.trim().slice(0, 220)
        : null;

    const cleanAvatar = typeof req.body?.avatarUrl === "string"
        ? req.body.avatarUrl.trim()
        : null;

    try {
        const updated = await db.query(
            `UPDATE public.players
             SET bio = COALESCE($1, bio),
                 avatar_url = COALESCE($2, avatar_url)
             WHERE id = $3
             RETURNING *`,
            [cleanBio, cleanAvatar, playerId]
        );

        if (updated.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        return res.json({
            success: true,
            player: updated.rows[0]
        });
    } catch (error) {
        console.error("ERROR ACTUALIZANDO PERFIL:", error);
        return res.status(500).json({ success: false, error: "PROFILE_SAVE_ERROR" });
    }
});

// ======================================
// CHAT GLOBAL (PERSISTENCIA EN SUPABASE)
// ======================================

app.get("/api/chat/global", async (req, res) => {
    try {
        const result = await db.query(
            `SELECT id, sender_username, message, created_at
             FROM public.global_messages
             ORDER BY created_at DESC
             LIMIT 50`
        );
        return res.json({
            success: true,
            messages: result.rows.reverse()
        });
    } catch (error) {
        console.error("ERROR CARGANDO CHAT GLOBAL:", error);
        return res.status(500).json({ success: false, error: "CHAT_LOAD_ERROR" });
    }
});

// ======================================
// SOCKET.IO - MATCHMAKING, SALAS, CHAT DIRECTO Y GLOBAL
// ======================================

const matchmaking = createMatchmaking(io, {
    allowSamePlayerId: false // pon true solo si pruebas dos pestañas con el mismo playerId
});

const roomsHandler = createRoomsHandler(io, matchmaking);

// Mensajes en tránsito en memoria: se eliminan al recibir chat:ack
const ephemeralMessages = new Map();

io.on("connection", (socket) => {
    console.log("Nuevo usuario:", socket.id);

    matchmaking.registerSocket(socket);
    roomsHandler.registerSocket(socket);

    const queryUserId = socket.handshake?.query?.userId;
    if (queryUserId) {
        const cleanId = String(queryUserId);
        socket.data.userId = cleanId;
        socket.join(`user:${cleanId}`);
    }

    socket.on("chat:register", ({ userId } = {}) => {
        if (!userId) return;
        const cleanId = String(userId);
        socket.data.userId = cleanId;
        socket.join(`user:${cleanId}`);
    });

    socket.on("chat:send", (payload = {}) => {
        const { id, senderId, targetUserId, text, timestamp } = payload;
        const cleanText = typeof text === "string" ? text.trim() : "";
        if (!id || !targetUserId || !cleanText) return;

        const cleanPayload = {
            id: String(id),
            senderId: String(senderId || socket.data.userId || ""),
            targetUserId: String(targetUserId),
            text: cleanText.slice(0, 500),
            timestamp: timestamp || Date.now()
        };

        if (!cleanPayload.senderId) return;

        ephemeralMessages.set(cleanPayload.id, cleanPayload);
        io.to(`user:${cleanPayload.targetUserId}`).emit("chat:message", cleanPayload);
    });

    socket.on("chat:ack", ({ messageId } = {}) => {
        if (!messageId) return;
        ephemeralMessages.delete(String(messageId));
    });

    socket.on("global-message", async (data) => {
        const text = (data?.message || "").trim();
        const username = (data?.username || "Invitado").trim().slice(0, 20);
        if (!text) return;

        try {
            const saved = await db.query(
                `INSERT INTO public.global_messages (sender_username, message)
                 VALUES ($1, $2)
                 RETURNING id, sender_username, message, created_at`,
                [username, text.slice(0, 500)]
            );
            io.emit("global-message", saved.rows[0]);
        } catch (err) {
            io.emit("global-message", {
                id: Date.now(),
                sender_username: username,
                message: text.slice(0, 500),
                created_at: new Date().toISOString()
            });
        }
    });

    socket.on("disconnect", () => {
        console.log("Desconectado:", socket.id);
    });
});

// ======================================
// INICIAR SERVIDOR
// ======================================

server.listen(PORT, () => {
    console.log("Servidor iniciado en puerto", PORT);
});