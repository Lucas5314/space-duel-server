const express = require("express");
const db = require("./database/db");
const http = require("http");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const { Server } = require("socket.io");
const cors = require("cors");
const googlePlay = require("./economy/googlePlay");
const { getSubscriptionConfig } = require("./economy/googlePurchases");
const { registerSubscriptionPurchase } = require("./economy/googleTransactions");
const { OAuth2Client } = require("google-auth-library");

const { createMatchmaking } = require("./matchmaking");
const { createRoomsHandler } = require("./rooms");

const googleClient = new OAuth2Client();

const GOOGLE_WEB_CLIENT_ID =
    "73289370828-9sq2pqa6vnk8ukki4bepa154hoke12eb.apps.googleusercontent.com";

const NO_ADS_SUBSCRIPTION_SKU = process.env.NO_ADS_SUB_SKU || "premium";
const PORT = process.env.PORT || 3000;

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SUPABASE_MEDIA_BUCKET = process.env.SUPABASE_MEDIA_BUCKET || "media";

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
// ARCHIVOS ESTÁTICOS Y SUPABASE STORAGE
// ======================================

const webDir = path.join(__dirname, "web");
app.use(express.static(webDir));

const appAdsPath = path.join(__dirname, "app-ads.txt");
if (fs.existsSync(appAdsPath)) {
    app.get("/app-ads.txt", (req, res) => {
        res.sendFile(appAdsPath);
    });
}

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 25 * 1024 * 1024 // 25 MB máximo
    }
});

function getSafeExtension(file, fallbackExt) {
    const extFromName = path.extname(file?.originalname || "").toLowerCase();
    if (/^\.[a-z0-9]{2,5}$/.test(extFromName)) {
        return extFromName;
    }

    const mimeMap = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif",
        "video/mp4": ".mp4",
        "video/webm": ".webm",
        "video/quicktime": ".mov"
    };

    return mimeMap[file?.mimetype] || fallbackExt;
}

async function uploadBufferToSupabase(file, folder, fallbackExt = ".bin") {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno");
    }

    const ext = getSafeExtension(file, fallbackExt);
    const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}${ext}`;
    const objectPath = `${folder}/${fileName}`;
    const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_MEDIA_BUCKET)}/${objectPath}`;

    const response = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            "Content-Type": file.mimetype || "application/octet-stream",
            "x-upsert": "true"
        },
        body: file.buffer
    });

    if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Supabase Storage (${response.status}): ${errorBody}`);
    }

    return `${SUPABASE_URL}/storage/v1/object/public/${encodeURIComponent(SUPABASE_MEDIA_BUCKET)}/${objectPath}`;
}

function extractStoragePathFromPublicUrl(publicUrl) {
    if (!publicUrl || typeof publicUrl !== "string") return null;
    const marker = `/storage/v1/object/public/${encodeURIComponent(SUPABASE_MEDIA_BUCKET)}/`;
    const idx = publicUrl.indexOf(marker);
    if (idx === -1) return null;
    return decodeURIComponent(publicUrl.slice(idx + marker.length));
}

async function deleteObjectFromSupabase(storagePath) {
    if (!storagePath || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return;
    const deleteUrl = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_MEDIA_BUCKET)}/${storagePath}`;
    try {
        await fetch(deleteUrl, {
            method: "DELETE",
            headers: {
                Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                apikey: SUPABASE_SERVICE_ROLE_KEY
            }
        });
    } catch (err) {
        console.warn("No se pudo borrar archivo en Storage:", storagePath, err.message);
    }
}

app.post("/upload", upload.single("video"), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, error: "NO_FILE" });
    }

    try {
        const url = await uploadBufferToSupabase(req.file, "videos", ".mp4");
        return res.json({
            success: true,
            url
        });
    } catch (error) {
        console.error("ERROR SUBIENDO ARCHIVO A SUPABASE:", error);
        return res.status(500).json({
            success: false,
            error: "UPLOAD_ERROR"
        });
    }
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
// ESTADO DE SUSCRIPCIÓN PREMIUM SIN ANUNCIOS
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

function extraerExpiracionSub(subData, fallbackDays = 30) {
    const firstItem = Array.isArray(subData?.lineItems) ? subData.lineItems[0] : null;
    const rawExpiry = firstItem?.expiryTime || subData?.expiryTime || subData?.expiryTimeMillis;

    if (rawExpiry) {
        const parsedMs = typeof rawExpiry === "number" || /^\d+$/.test(String(rawExpiry))
            ? Number(rawExpiry)
            : Date.parse(String(rawExpiry));

        if (Number.isFinite(parsedMs) && parsedMs > 0) {
            return new Date(parsedMs);
        }
    }

    return new Date(Date.now() + fallbackDays * 24 * 60 * 60 * 1000);
}

app.post("/api/purchases/subscription", async (req, res) => {
    const { playerId, productId, purchaseToken } = req.body;
    const numericPlayerId = Number(playerId);

    if (!Number.isInteger(numericPlayerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    const sku = typeof productId === "string" && productId.trim()
        ? productId.trim()
        : NO_ADS_SUBSCRIPTION_SKU;

    const subConfig = getSubscriptionConfig(sku);
    if (!subConfig) {
        return res.status(400).json({ success: false, error: "INVALID_SUBSCRIPTION_SKU" });
    }

    if (typeof purchaseToken !== "string" || purchaseToken.trim().length === 0) {
        return res.status(400).json({ success: false, error: "INVALID_PURCHASE_TOKEN" });
    }

    const cleanToken = purchaseToken.trim();

    try {
        let subData = null;
        if (typeof googlePlay.getSubscriptionPurchase === "function") {
            subData = await googlePlay.getSubscriptionPurchase(cleanToken);
        }

        const expiresAt = extraerExpiracionSub(subData, subConfig.grantDays || 30);
        if (expiresAt.getTime() <= Date.now()) {
            return res.status(409).json({
                success: false,
                error: "SUBSCRIPTION_EXPIRED"
            });
        }

        const { player } = await registerSubscriptionPurchase({
            playerId: numericPlayerId,
            productId: sku,
            purchaseToken: cleanToken,
            noAdsUntil: expiresAt.toISOString()
        });

        if (!player) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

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

    try {
        const avatarUrl = await uploadBufferToSupabase(req.file, "avatars", ".jpg");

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

app.post("/api/player/:id/banner", upload.single("banner"), async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId) || !req.file) {
        return res.status(400).json({ success: false, error: "INVALID_BANNER_UPLOAD" });
    }

    try {
        const bannerUrl = await uploadBufferToSupabase(req.file, `users/${playerId}/banners`, ".jpg");

        const updated = await db.query(
            `UPDATE public.players
             SET banner_url = $1
             WHERE id = $2
             RETURNING *`,
            [bannerUrl, playerId]
        );

        if (updated.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        return res.json({
            success: true,
            bannerUrl,
            player: updated.rows[0]
        });
    } catch (error) {
        console.error("ERROR GUARDANDO BANNER:", error);
        return res.status(500).json({ success: false, error: "BANNER_SAVE_ERROR" });
    }
});

app.post("/api/player/:id/profile", async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    const actorId = Number(req.body?.actorId);
    if (Number.isInteger(actorId) && actorId > 0 && actorId !== playerId) {
        return res.status(403).json({ success: false, error: "FORBIDDEN_PROFILE_EDIT" });
    }

    const cleanUsername = typeof req.body?.username === "string"
        ? req.body.username.trim().slice(0, 24)
        : null;

    if (cleanUsername !== null && cleanUsername.length < 3) {
        return res.status(400).json({ success: false, error: "USERNAME_TOO_SHORT" });
    }

    const cleanBio = typeof req.body?.bio === "string"
        ? req.body.bio.trim().slice(0, 220)
        : null;

    const cleanAvatar = typeof req.body?.avatarUrl === "string"
        ? req.body.avatarUrl.trim()
        : null;

    const cleanBanner = typeof req.body?.bannerUrl === "string"
        ? req.body.bannerUrl.trim()
        : null;

    try {
        const updated = await db.query(
            `UPDATE public.players
             SET username   = COALESCE($1, username),
                 bio        = COALESCE($2, bio),
                 avatar_url = COALESCE($3, avatar_url),
                 banner_url = COALESCE($4, banner_url)
             WHERE id = $5
             RETURNING *`,
            [cleanUsername, cleanBio, cleanAvatar, cleanBanner, playerId]
        );

        if (updated.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        return res.json({
            success: true,
            player: updated.rows[0]
        });
    } catch (error) {
        if (error?.code === "23505") {
            return res.status(409).json({ success: false, error: "USERNAME_TAKEN" });
        }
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
// REPORTES Y DENUNCIAS (MODERATION)
// ======================================

async function saveUserReport(data = {}) {
    const reporterId = data.reporterId ? String(data.reporterId).slice(0, 100) : null;
    const reportedUserId = data.reportedUserId ? String(data.reportedUserId).slice(0, 100) : null;
    const reportedUsername = data.reportedUsername ? String(data.reportedUsername).trim().slice(0, 80) : null;
    const actionType = data.actionType ? String(data.actionType).trim().slice(0, 40) : "Reportar";
    const source = data.source ? String(data.source).trim().slice(0, 40) : "app";
    const reason = data.reason ? String(data.reason).trim().slice(0, 500) : null;

    const result = await db.query(
        `INSERT INTO public.user_reports
         (reporter_id, reported_user_id, reported_username, action_type, source, reason)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [reporterId, reportedUserId, reportedUsername, actionType, source, reason]
    );
    return result.rows[0];
}

app.post("/api/report", async (req, res) => {
    try {
        const saved = await saveUserReport(req.body || {});
        return res.json({ success: true, report: saved });
    } catch (error) {
        console.error("ERROR GUARDANDO REPORTE:", error);
        return res.status(500).json({ success: false, error: "REPORT_SAVE_ERROR" });
    }
});

// ======================================
// MULTIMEDIA DE PERFIL Y POSTS (FOTOS Y VIDEOS)
// ======================================

app.get("/api/player/:id/media", async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    try {
        const result = await db.query(
            `SELECT id, player_id, user_id, context_type, media_type, storage_path, public_url, caption, created_at
             FROM public.user_media
             WHERE player_id = $1
               AND COALESCE(context_type, 'post') <> 'chat'
             ORDER BY created_at DESC`,
            [playerId]
        );
        return res.json({ success: true, media: result.rows });
    } catch (error) {
        console.error("ERROR LISTANDO MEDIA:", error);
        return res.status(500).json({ success: false, error: "MEDIA_LIST_ERROR" });
    }
});

app.post("/api/player/:id/media", upload.single("file"), async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId) || !req.file) {
        return res.status(400).json({ success: false, error: "INVALID_MEDIA_UPLOAD" });
    }

    const mime = req.file.mimetype || "";
    const isVideo = mime.startsWith("video/");
    const isImage = mime.startsWith("image/");
    if (!isVideo && !isImage) {
        return res.status(400).json({ success: false, error: "UNSUPPORTED_MEDIA_TYPE" });
    }

    const rawContext = String(req.body?.contextType || "").trim().toLowerCase();
    const contextType = rawContext === "avatar"
        ? "avatar"
        : rawContext === "chat"
            ? "chat"
            : "post";

    const caption = typeof req.body?.caption === "string"
        ? req.body.caption.trim().slice(0, 300)
        : null;

    try {
        const subFolder = contextType === "chat"
            ? (isVideo ? "chat/videos" : "chat/images")
            : (isVideo ? "videos" : "images");
        const folder = `users/${playerId}/${subFolder}`;
        const fallbackExt = isVideo ? ".mp4" : ".jpg";
        const publicUrl = await uploadBufferToSupabase(req.file, folder, fallbackExt);
        const storagePath = extractStoragePathFromPublicUrl(publicUrl) || `${folder}/${Date.now()}`;

        const inserted = await db.query(
            `INSERT INTO public.user_media
             (player_id, user_id, context_type, media_type, storage_path, public_url, caption)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING *`,
            [
                playerId,
                String(playerId),
                contextType,
                isVideo ? "video" : "image",
                storagePath,
                publicUrl,
                caption
            ]
        );

        if (contextType === "avatar" && isImage) {
            await db.query(
                `UPDATE public.players SET avatar_url = $1 WHERE id = $2`,
                [publicUrl, playerId]
            );
        }

        return res.json({
            success: true,
            item: inserted.rows[0],
            publicUrl
        });
    } catch (error) {
        console.error("ERROR SUBIENDO MEDIA:", error);
        return res.status(500).json({ success: false, error: "MEDIA_UPLOAD_ERROR" });
    }
});

app.post("/api/media/:id/like", async (req, res) => {
    const mediaId = Number(req.params.id);
    const playerId = Number(req.body?.playerId);

    if (!Number.isInteger(mediaId) || mediaId <= 0 || !Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_MEDIA_LIKE_DATA" });
    }

    try {
        const existing = await db.query(
            `SELECT 1 FROM public.media_likes WHERE media_id = $1 AND player_id = $2 LIMIT 1`,
            [mediaId, playerId]
        );

        let liked = false;
        if (existing.rows.length > 0) {
            await db.query(
                `DELETE FROM public.media_likes WHERE media_id = $1 AND player_id = $2`,
                [mediaId, playerId]
            );
            liked = false;
        } else {
            await db.query(
                `INSERT INTO public.media_likes (media_id, player_id)
                 VALUES ($1, $2)
                 ON CONFLICT DO NOTHING`,
                [mediaId, playerId]
            );
            liked = true;
        }

        const countRes = await db.query(
            `SELECT COUNT(*)::int AS likes_count FROM public.media_likes WHERE media_id = $1`,
            [mediaId]
        );

        return res.json({
            success: true,
            mediaId,
            liked,
            likesCount: countRes.rows[0]?.likes_count ?? 0
        });
    } catch (error) {
        console.error("ERROR EN LIKE DE MEDIA:", error);
        return res.status(500).json({ success: false, error: "MEDIA_LIKE_ERROR" });
    }
});

app.delete("/api/media/:mediaId", async (req, res) => {
    const mediaId = Number(req.params.mediaId);
    const actorId = Number(req.body?.playerId || req.query?.playerId);
    if (!Number.isInteger(mediaId)) {
        return res.status(400).json({ success: false, error: "INVALID_MEDIA_ID" });
    }

    try {
        const found = await db.query(
            `SELECT * FROM public.user_media WHERE id = $1 LIMIT 1`,
            [mediaId]
        );
        if (found.rows.length === 0) {
            return res.status(404).json({ success: false, error: "MEDIA_NOT_FOUND" });
        }

        const media = found.rows[0];
        if (Number.isInteger(actorId) && actorId > 0 && Number(media.player_id) !== actorId) {
            return res.status(403).json({ success: false, error: "FORBIDDEN_MEDIA_DELETE" });
        }

        await deleteObjectFromSupabase(media.storage_path);
        await db.query(`DELETE FROM public.user_media WHERE id = $1`, [mediaId]);

        return res.json({ success: true });
    } catch (error) {
        console.error("ERROR ELIMINANDO MEDIA:", error);
        return res.status(500).json({ success: false, error: "MEDIA_DELETE_ERROR" });
    }
});

// ======================================
// HILOS Y FEED GENERAL (FOTOS, VIDEOS E HILOS)
// ======================================

app.post("/api/player/:id/threads", async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    const rawText = typeof req.body?.caption === "string"
        ? req.body.caption
        : (typeof req.body?.content === "string" ? req.body.content : "");
    const cleanText = rawText.trim().slice(0, 1000);

    if (!cleanText) {
        return res.status(400).json({ success: false, error: "EMPTY_THREAD" });
    }

    try {
        const playerRes = await db.query(
            `SELECT id, username, avatar_url FROM public.players WHERE id = $1 LIMIT 1`,
            [playerId]
        );
        if (playerRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        const inserted = await db.query(
            `INSERT INTO public.user_media
             (player_id, user_id, context_type, media_type, storage_path, public_url, caption)
             VALUES ($1, $2, 'thread', 'thread', NULL, NULL, $3)
             RETURNING id, player_id, user_id, context_type, media_type, public_url, caption, created_at`,
            [playerId, String(playerId), cleanText]
        );

        const creator = playerRes.rows[0];
        return res.json({
            success: true,
            thread: {
                ...inserted.rows[0],
                username: creator.username,
                avatar_url: creator.avatar_url
            }
        });
    } catch (error) {
        console.error("ERROR CREANDO HILO:", error);
        return res.status(500).json({ success: false, error: "THREAD_CREATE_ERROR" });
    }
});

app.get("/api/feed", async (req, res) => {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit)
        ? Math.min(Math.max(rawLimit, 1), 60)
        : 30;

    try {
        const result = await db.query(
            `SELECT
                um.id,
                um.player_id,
                um.user_id,
                COALESCE(um.context_type, 'post') AS context_type,
                um.media_type,
                um.public_url,
                um.caption,
                um.created_at,
                p.username,
                p.avatar_url
             FROM public.user_media um
             JOIN public.players p ON p.id = um.player_id
             WHERE COALESCE(um.context_type, 'post') NOT IN ('chat', 'avatar')
             ORDER BY um.id DESC
             LIMIT $1`,
            [limit]
        );

        return res.json({
            success: true,
            posts: result.rows
        });
    } catch (error) {
        console.error("ERROR CARGANDO FEED:", error);
        return res.status(500).json({ success: false, error: "FEED_LOAD_ERROR" });
    }
});

// ======================================
// REELS DESDE POSTS DE VIDEO DE USUARIOS (public.user_media)
// ======================================

app.get("/api/reels", async (req, res) => {
    const viewerId = Number(req.query.viewerId);
    const hasViewer = Number.isInteger(viewerId) && viewerId > 0;
    const beforeId = Number(req.query.beforeId);
    const hasBeforeId = Number.isInteger(beforeId) && beforeId > 0;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit)
        ? Math.min(Math.max(rawLimit, 1), 30)
        : 10;

    try {
        const params = [];
        const whereClauses = [
            `um.media_type = 'video'`,
            `COALESCE(um.context_type, 'post') <> 'chat'`,
            `um.public_url IS NOT NULL AND um.public_url <> ''`
        ];

        if (hasBeforeId) {
            params.push(beforeId);
            whereClauses.push(`um.id < $${params.length}`);
        }

        let viewerSelect = `
            FALSE AS liked_by_me,
            FALSE AS admiring_creator
        `;

        if (hasViewer) {
            params.push(viewerId);
            const vIdx = params.length;
            viewerSelect = `
                EXISTS (
                    SELECT 1 FROM public.reel_likes rl2
                    WHERE rl2.reel_id = um.id AND rl2.player_id = $${vIdx}
                ) AS liked_by_me,
                EXISTS (
                    SELECT 1 FROM public.user_admirations ua
                    WHERE ua.admirer_id = $${vIdx} AND ua.target_player_id = um.player_id
                ) AS admiring_creator
            `;
        }

        params.push(limit);
        const limitIdx = params.length;

        const sql = `
            SELECT
                um.id,
                um.player_id,
                um.public_url AS video_url,
                NULL::text AS thumbnail_url,
                COALESCE(um.caption, '') AS caption,
                um.context_type,
                um.created_at,
                p.username,
                p.avatar_url,
                COALESCE(lk.likes_count, 0)::int AS likes_count,
                COALESCE(cm.comments_count, 0)::int AS comments_count,
                COALESCE(adm.admirers_count, 0)::int AS admirers_count,
                ${viewerSelect}
            FROM public.user_media um
            JOIN public.players p ON p.id = um.player_id
            LEFT JOIN (
                SELECT reel_id, COUNT(*)::int AS likes_count
                FROM public.reel_likes
                GROUP BY reel_id
            ) lk ON lk.reel_id = um.id
            LEFT JOIN (
                SELECT reel_id, COUNT(*)::int AS comments_count
                FROM public.reel_comments
                GROUP BY reel_id
            ) cm ON cm.reel_id = um.id
            LEFT JOIN (
                SELECT target_player_id, COUNT(*)::int AS admirers_count
                FROM public.user_admirations
                GROUP BY target_player_id
            ) adm ON adm.target_player_id = um.player_id
            WHERE ${whereClauses.join(" AND ")}
            ORDER BY um.id DESC
            LIMIT $${limitIdx}
        `;

        const result = await db.query(sql, params);
        const rows = result.rows;
        const nextCursor = rows.length > 0 ? rows[rows.length - 1].id : null;

        return res.json({
            success: true,
            reels: rows,
            nextCursor,
            hasMore: rows.length === limit
        });
    } catch (error) {
        console.error("ERROR CARGANDO REELS:", error);
        return res.status(500).json({
            success: false,
            error: "REELS_FEED_ERROR"
        });
    }
});

app.post("/api/reels", upload.single("video"), async (req, res) => {
    const playerId = Number(req.body?.playerId);
    const videoFile = req.file || null;

    if (!Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    if (!videoFile) {
        return res.status(400).json({ success: false, error: "NO_VIDEO_FILE" });
    }

    const mime = videoFile.mimetype || "";
    if (!mime.startsWith("video/")) {
        return res.status(400).json({ success: false, error: "UNSUPPORTED_VIDEO_TYPE" });
    }

    const caption = typeof req.body?.caption === "string"
        ? req.body.caption.trim().slice(0, 220)
        : "";

    try {
        const playerRes = await db.query(
            `SELECT id, username, avatar_url FROM public.players WHERE id = $1 LIMIT 1`,
            [playerId]
        );
        if (playerRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        const folder = `users/${playerId}/videos`;
        const videoUrl = await uploadBufferToSupabase(videoFile, folder, ".mp4");
        const storagePath = extractStoragePathFromPublicUrl(videoUrl) || `${folder}/${Date.now()}.mp4`;

        const inserted = await db.query(
            `INSERT INTO public.user_media
             (player_id, user_id, context_type, media_type, storage_path, public_url, caption)
             VALUES ($1, $2, 'post', 'video', $3, $4, $5)
             RETURNING id, player_id, public_url, caption, context_type, created_at`,
            [playerId, String(playerId), storagePath, videoUrl, caption]
        );

        const row = inserted.rows[0];
        const creator = playerRes.rows[0];

        return res.json({
            success: true,
            reel: {
                id: row.id,
                player_id: row.player_id,
                video_url: row.public_url,
                thumbnail_url: null,
                caption: row.caption || "",
                context_type: row.context_type,
                created_at: row.created_at,
                username: creator.username,
                avatar_url: creator.avatar_url,
                likes_count: 0,
                comments_count: 0,
                admirers_count: 0,
                liked_by_me: false,
                admiring_creator: false
            }
        });
    } catch (error) {
        console.error("ERROR SUBIENDO REEL:", error);
        return res.status(500).json({
            success: false,
            error: "REEL_UPLOAD_ERROR"
        });
    }
});

app.post("/api/reels/:id/like", async (req, res) => {
    const reelId = Number(req.params.id);
    const playerId = Number(req.body?.playerId);

    if (!Number.isInteger(reelId) || reelId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_REEL_ID" });
    }
    if (!Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    try {
        const existing = await db.query(
            `SELECT 1 FROM public.reel_likes WHERE reel_id = $1 AND player_id = $2 LIMIT 1`,
            [reelId, playerId]
        );

        let liked = false;
        if (existing.rows.length > 0) {
            await db.query(
                `DELETE FROM public.reel_likes WHERE reel_id = $1 AND player_id = $2`,
                [reelId, playerId]
            );
            liked = false;
        } else {
            await db.query(
                `INSERT INTO public.reel_likes (reel_id, player_id)
                 VALUES ($1, $2)
                 ON CONFLICT DO NOTHING`,
                [reelId, playerId]
            );
            liked = true;
        }

        const countRes = await db.query(
            `SELECT COUNT(*)::int AS likes_count FROM public.reel_likes WHERE reel_id = $1`,
            [reelId]
        );

        return res.json({
            success: true,
            reelId,
            liked,
            likesCount: countRes.rows[0]?.likes_count ?? 0
        });
    } catch (error) {
        console.error("ERROR EN LIKE DE REEL:", error);
        return res.status(500).json({
            success: false,
            error: "REEL_LIKE_ERROR"
        });
    }
});

app.get("/api/users/:id/stats", async (req, res) => {
    const targetId = Number(req.params.id);
    const viewerId = Number(req.query.viewerId);

    if (!Number.isInteger(targetId) || targetId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_USER_ID" });
    }

    try {
        const countRes = await db.query(
            `SELECT COUNT(*)::int AS admirers_count
             FROM public.user_admirations
             WHERE target_player_id = $1`,
            [targetId]
        );

        let admiring = false;
        if (Number.isInteger(viewerId) && viewerId > 0 && viewerId !== targetId) {
            const admRes = await db.query(
                `SELECT 1 FROM public.user_admirations
                 WHERE admirer_id = $1 AND target_player_id = $2
                 LIMIT 1`,
                [viewerId, targetId]
            );
            admiring = admRes.rows.length > 0;
        }

        return res.json({
            success: true,
            targetId,
            admirersCount: countRes.rows[0]?.admirers_count ?? 0,
            admiring
        });
    } catch (error) {
        console.error("ERROR CONSULTANDO STATS DE USUARIO:", error);
        return res.status(500).json({ success: false, error: "USER_STATS_ERROR" });
    }
});

app.post("/api/users/:targetId/admirar", async (req, res) => {
    const targetId = Number(req.params.targetId);
    const admirerId = Number(req.body?.admirerId || req.body?.playerId);

    if (!Number.isInteger(targetId) || targetId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_TARGET_ID" });
    }
    if (!Number.isInteger(admirerId) || admirerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_ADMIRER_ID" });
    }
    if (targetId === admirerId) {
        return res.status(400).json({ success: false, error: "CANNOT_ADMIRE_SELF" });
    }

    try {
        const existing = await db.query(
            `SELECT 1 FROM public.user_admirations
             WHERE admirer_id = $1 AND target_player_id = $2
             LIMIT 1`,
            [admirerId, targetId]
        );

        let admiring = false;
        if (existing.rows.length > 0) {
            await db.query(
                `DELETE FROM public.user_admirations
                 WHERE admirer_id = $1 AND target_player_id = $2`,
                [admirerId, targetId]
            );
            admiring = false;
        } else {
            await db.query(
                `INSERT INTO public.user_admirations (admirer_id, target_player_id)
                 VALUES ($1, $2)
                 ON CONFLICT DO NOTHING`,
                [admirerId, targetId]
            );
            admiring = true;
        }

        const countRes = await db.query(
            `SELECT COUNT(*)::int AS admirers_count
             FROM public.user_admirations
             WHERE target_player_id = $1`,
            [targetId]
        );

        return res.json({
            success: true,
            targetId,
            admiring,
            admirersCount: countRes.rows[0]?.admirers_count ?? 0
        });
    } catch (error) {
        console.error("ERROR EN ADMIRAR:", error);
        return res.status(500).json({
            success: false,
            error: "ADMIRAR_ERROR"
        });
    }
});

app.get("/api/reels/:id/comments", async (req, res) => {
    const reelId = Number(req.params.id);
    if (!Number.isInteger(reelId) || reelId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_REEL_ID" });
    }

    try {
        const result = await db.query(
            `SELECT
                c.id,
                c.reel_id,
                c.player_id,
                c.comment_text,
                c.created_at,
                p.username,
                p.avatar_url
             FROM public.reel_comments c
             JOIN public.players p ON p.id = c.player_id
             WHERE c.reel_id = $1
             ORDER BY c.created_at ASC, c.id ASC
             LIMIT 100`,
            [reelId]
        );

        return res.json({
            success: true,
            comments: result.rows
        });
    } catch (error) {
        console.error("ERROR LISTANDO COMENTARIOS:", error);
        return res.status(500).json({
            success: false,
            error: "COMMENTS_LOAD_ERROR"
        });
    }
});

app.post("/api/reels/:id/comments", async (req, res) => {
    const reelId = Number(req.params.id);
    const playerId = Number(req.body?.playerId);
    const cleanText = typeof req.body?.text === "string"
        ? req.body.text.trim().slice(0, 400)
        : "";

    if (!Number.isInteger(reelId) || reelId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_REEL_ID" });
    }
    if (!Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }
    if (!cleanText) {
        return res.status(400).json({ success: false, error: "EMPTY_COMMENT" });
    }

    try {
        const mediaCheck = await db.query(
            `SELECT id FROM public.user_media WHERE id = $1 LIMIT 1`,
            [reelId]
        );
        if (mediaCheck.rows.length === 0) {
            return res.status(404).json({ success: false, error: "REEL_NOT_FOUND" });
        }

        const inserted = await db.query(
            `INSERT INTO public.reel_comments (reel_id, player_id, comment_text)
             VALUES ($1, $2, $3)
             RETURNING id, reel_id, player_id, comment_text, created_at`,
            [reelId, playerId, cleanText]
        );

        const userRes = await db.query(
            `SELECT username, avatar_url FROM public.players WHERE id = $1 LIMIT 1`,
            [playerId]
        );

        const countRes = await db.query(
            `SELECT COUNT(*)::int AS comments_count FROM public.reel_comments WHERE reel_id = $1`,
            [reelId]
        );

        const creator = userRes.rows[0] || {};
        return res.json({
            success: true,
            comment: {
                ...inserted.rows[0],
                username: creator.username || "Usuario",
                avatar_url: creator.avatar_url || null
            },
            commentsCount: countRes.rows[0]?.comments_count ?? 0
        });
    } catch (error) {
        console.error("ERROR GUARDANDO COMENTARIO:", error);
        return res.status(500).json({
            success: false,
            error: "COMMENT_SAVE_ERROR"
        });
    }
});

// ======================================
// ELIMINACIÓN DE CUENTA Y DATOS ASOCIADOS
// ======================================

async function deletePlayerAccount(playerId) {
    const playerRes = await db.query(
        `SELECT id, avatar_url FROM public.players WHERE id = $1 LIMIT 1`,
        [playerId]
    );
    if (playerRes.rows.length === 0) {
        return false;
    }

    const player = playerRes.rows[0];
    const avatarPath = extractStoragePathFromPublicUrl(player.avatar_url);
    if (avatarPath) {
        await deleteObjectFromSupabase(avatarPath);
    }

    const mediaRes = await db.query(
        `SELECT storage_path FROM public.user_media WHERE player_id = $1`,
        [playerId]
    );
    for (const row of mediaRes.rows) {
        if (row.storage_path) {
            await deleteObjectFromSupabase(row.storage_path);
        }
    }

    await db.query(`DELETE FROM public.user_media WHERE player_id = $1`, [playerId]);
    await db.query(`DELETE FROM public.players WHERE id = $1`, [playerId]);
    return true;
}

app.delete("/api/player/:id", async (req, res) => {
    const playerId = Number(req.params.id);
    if (!Number.isInteger(playerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    try {
        const deleted = await deletePlayerAccount(playerId);
        if (!deleted) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }
        return res.json({ success: true });
    } catch (error) {
        console.error("ERROR ELIMINANDO CUENTA:", error);
        return res.status(500).json({ success: false, error: "ACCOUNT_DELETE_ERROR" });
    }
});

app.post("/api/account/delete", async (req, res) => {
    const playerId = Number(req.body?.playerId);
    if (!Number.isInteger(playerId)) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    try {
        const deleted = await deletePlayerAccount(playerId);
        if (!deleted) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }
        return res.json({ success: true });
    } catch (error) {
        console.error("ERROR ELIMINANDO CUENTA:", error);
        return res.status(500).json({ success: false, error: "ACCOUNT_DELETE_ERROR" });
    }
});

// ======================================
// TRIBUS PRIVADAS (SUPABASE POSTGRES + STORAGE)
// ======================================

async function getTribeMembership(tribeId, playerId) {
    const res = await db.query(
        `SELECT role, is_banned
         FROM public.tribe_members
         WHERE tribe_id = $1 AND player_id = $2
         LIMIT 1`,
        [tribeId, playerId]
    );
    return res.rows[0] || null;
}

// Catálogo público de tribus (sin exponer access_code)
app.get("/api/tribes/discover", async (req, res) => {
    const viewerId = Number(req.query.playerId || req.query.viewerId);
    const hasViewer = Number.isInteger(viewerId) && viewerId > 0;

    try {
        const params = [];
        let viewerCols = `
            FALSE AS is_member,
            NULL::text AS role,
            FALSE AS is_banned
        `;

        if (hasViewer) {
            params.push(viewerId);
            viewerCols = `
                EXISTS (
                    SELECT 1 FROM public.tribe_members tm_me
                    WHERE tm_me.tribe_id = t.id
                      AND tm_me.player_id = $1
                      AND tm_me.is_banned = FALSE
                ) AS is_member,
                (
                    SELECT tm_role.role FROM public.tribe_members tm_role
                    WHERE tm_role.tribe_id = t.id
                      AND tm_role.player_id = $1
                    LIMIT 1
                ) AS role,
                EXISTS (
                    SELECT 1 FROM public.tribe_members tm_ban
                    WHERE tm_ban.tribe_id = t.id
                      AND tm_ban.player_id = $1
                      AND tm_ban.is_banned = TRUE
                ) AS is_banned
            `;
        }

        const result = await db.query(
            `SELECT
                t.id,
                t.name,
                t.description,
                t.avatar_url,
                t.owner_id,
                t.created_at,
                (
                    SELECT COUNT(*)::int
                    FROM public.tribe_members m2
                    WHERE m2.tribe_id = t.id AND m2.is_banned = FALSE
                ) AS members_count,
                ${viewerCols}
             FROM public.tribes t
             ORDER BY t.id DESC
             LIMIT 100`,
            params
        );

        return res.json({ success: true, tribes: result.rows });
    } catch (error) {
        console.error("ERROR DESCUBRIENDO TRIBUS:", error);
        return res.status(500).json({ success: false, error: "TRIBES_DISCOVER_ERROR" });
    }
});

// Listar tribus donde pertenece el usuario
app.get("/api/tribes", async (req, res) => {
    const playerId = Number(req.query.playerId);
    if (!Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }

    try {
        const result = await db.query(
            `SELECT
                t.id,
                t.name,
                t.description,
                t.access_code,
                t.avatar_url,
                t.owner_id,
                t.created_at,
                tm.role,
                (
                    SELECT COUNT(*)::int
                    FROM public.tribe_members m2
                    WHERE m2.tribe_id = t.id AND m2.is_banned = FALSE
                ) AS members_count
             FROM public.tribes t
             JOIN public.tribe_members tm
               ON tm.tribe_id = t.id AND tm.player_id = $1 AND tm.is_banned = FALSE
             ORDER BY t.id DESC`,
            [playerId]
        );

        return res.json({ success: true, tribes: result.rows });
    } catch (error) {
        console.error("ERROR LISTANDO TRIBUS:", error);
        return res.status(500).json({ success: false, error: "TRIBES_LOAD_ERROR" });
    }
});

// Crear tribu privada (acepta foto opcional en campo "avatar")
app.post("/api/tribes", upload.single("avatar"), async (req, res) => {
    const ownerId = Number(req.body?.playerId);
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : "";
    const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 300) : "";
    const accessCode = typeof req.body?.accessCode === "string"
        ? req.body.accessCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24)
        : "";

    if (!Number.isInteger(ownerId) || ownerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PLAYER_ID" });
    }
    if (!name || accessCode.length < 4) {
        return res.status(400).json({ success: false, error: "NAME_OR_CODE_INVALID" });
    }

    try {
        const ownerRes = await db.query(
            `SELECT id FROM public.players WHERE id = $1 LIMIT 1`,
            [ownerId]
        );
        if (ownerRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: "PLAYER_NOT_FOUND" });
        }

        let avatarUrl = typeof req.body?.avatarUrl === "string" && req.body.avatarUrl.trim()
            ? req.body.avatarUrl.trim()
            : null;

        if (req.file) {
            avatarUrl = await uploadBufferToSupabase(req.file, `tribes/${ownerId}/avatars`, ".jpg");
        }

        const insertedTribe = await db.query(
            `INSERT INTO public.tribes (name, description, access_code, avatar_url, owner_id)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [name, description, accessCode, avatarUrl, ownerId]
        );

        const tribe = insertedTribe.rows[0];

        await db.query(
            `INSERT INTO public.tribe_members (tribe_id, player_id, role, is_banned)
             VALUES ($1, $2, 'owner', FALSE)
             ON CONFLICT (tribe_id, player_id)
             DO UPDATE SET role = 'owner', is_banned = FALSE`,
            [tribe.id, ownerId]
        );

        await db.query(
            `INSERT INTO public.tribe_posts (tribe_id, player_id, post_type, content)
             VALUES ($1, $2, 'hilo', $3)`,
            [tribe.id, ownerId, `¡Bienvenidos a ${tribe.name}! Comparte la clave ${tribe.access_code} solo con personas de confianza.`]
        );

        return res.json({
            success: true,
            tribe: { ...tribe, role: "owner", members_count: 1 }
        });
    } catch (error) {
        if (error?.code === "23505") {
            return res.status(409).json({ success: false, error: "ACCESS_CODE_TAKEN" });
        }
        console.error("ERROR CREANDO TRIBU:", error);
        return res.status(500).json({ success: false, error: "TRIBE_CREATE_ERROR" });
    }
});

// Unirse a una tribu privada usando clave de acceso (opcionalmente validando tribeId)
app.post("/api/tribes/join", async (req, res) => {
    const playerId = Number(req.body?.playerId);
    const tribeId = Number(req.body?.tribeId);
    const hasTribeId = Number.isInteger(tribeId) && tribeId > 0;
    const accessCode = typeof req.body?.accessCode === "string"
        ? req.body.accessCode.trim().toUpperCase()
        : "";

    if (!Number.isInteger(playerId) || playerId <= 0 || !accessCode) {
        return res.status(400).json({ success: false, error: "INVALID_JOIN_DATA" });
    }

    try {
        const tribeRes = hasTribeId
            ? await db.query(
                `SELECT * FROM public.tribes WHERE id = $1 AND UPPER(access_code) = $2 LIMIT 1`,
                [tribeId, accessCode]
            )
            : await db.query(
                `SELECT * FROM public.tribes WHERE UPPER(access_code) = $1 LIMIT 1`,
                [accessCode]
            );
        if (tribeRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: "TRIBE_NOT_FOUND" });
        }

        const tribe = tribeRes.rows[0];
        const existingMember = await getTribeMembership(tribe.id, playerId);

        if (existingMember?.is_banned) {
            return res.status(403).json({ success: false, error: "BANNED_FROM_TRIBE" });
        }

        if (!existingMember) {
            await db.query(
                `INSERT INTO public.tribe_members (tribe_id, player_id, role, is_banned)
                 VALUES ($1, $2, 'member', FALSE)`,
                [tribe.id, playerId]
            );
        }

        return res.json({ success: true, tribe });
    } catch (error) {
        console.error("ERROR UNIENDOSE A TRIBU:", error);
        return res.status(500).json({ success: false, error: "TRIBE_JOIN_ERROR" });
    }
});

// Obtener posts de una tribu (solo miembros activos)
app.get("/api/tribes/:id/posts", async (req, res) => {
    const tribeId = Number(req.params.id);
    const playerId = Number(req.query.playerId);

    if (!Number.isInteger(tribeId) || tribeId <= 0 || !Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PARAMS" });
    }

    try {
        const member = await getTribeMembership(tribeId, playerId);
        if (!member || member.is_banned) {
            return res.status(403).json({ success: false, error: "NOT_A_MEMBER" });
        }

        const result = await db.query(
            `SELECT
                tp.id,
                tp.tribe_id,
                tp.player_id,
                tp.post_type,
                tp.content,
                tp.media_title,
                tp.media_url,
                tp.media_type,
                tp.poll_options,
                tp.created_at,
                p.username,
                p.avatar_url,
                tpv.option_index AS my_vote_index
             FROM public.tribe_posts tp
             JOIN public.players p ON p.id = tp.player_id
             LEFT JOIN public.tribe_poll_votes tpv
               ON tpv.post_id = tp.id AND tpv.player_id = $2
             WHERE tp.tribe_id = $1
             ORDER BY tp.id DESC
             LIMIT 60`,
            [tribeId, playerId]
        );

        return res.json({ success: true, posts: result.rows });
    } catch (error) {
        console.error("ERROR CARGANDO POSTS DE TRIBU:", error);
        return res.status(500).json({ success: false, error: "TRIBE_POSTS_ERROR" });
    }
});

// Publicar hilo, video/película (archivo o link) o encuesta en la tribu
app.post("/api/tribes/:id/posts", upload.single("media"), async (req, res) => {
    const tribeId = Number(req.params.id);
    const playerId = Number(req.body?.playerId);
    const postType = ["hilo", "media", "encuesta"].includes(req.body?.postType)
        ? req.body.postType
        : "hilo";
    const content = typeof req.body?.content === "string"
        ? req.body.content.trim().slice(0, 1000)
        : "";

    if (!Number.isInteger(tribeId) || tribeId <= 0 || !Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PARAMS" });
    }
    if (!content) {
        return res.status(400).json({ success: false, error: "EMPTY_CONTENT" });
    }

    try {
        const member = await getTribeMembership(tribeId, playerId);
        if (!member || member.is_banned) {
            return res.status(403).json({ success: false, error: "NOT_A_MEMBER" });
        }

        let mediaTitle = null;
        let mediaUrl = null;
        let mediaType = null;
        let pollOptions = null;

        if (postType === "media") {
            mediaTitle = typeof req.body?.mediaTitle === "string"
                ? req.body.mediaTitle.trim().slice(0, 140)
                : "Video / Película";

            if (req.file) {
                const isVideo = (req.file.mimetype || "").startsWith("video/");
                mediaType = isVideo ? "video" : "image";
                mediaUrl = await uploadBufferToSupabase(
                    req.file,
                    `tribes/${tribeId}/media`,
                    isVideo ? ".mp4" : ".jpg"
                );
            } else if (typeof req.body?.mediaUrl === "string" && req.body.mediaUrl.trim()) {
                mediaUrl = req.body.mediaUrl.trim().slice(0, 500);
                mediaType = "link";
            }
        } else if (postType === "encuesta") {
            let rawOptions = req.body?.options;
            if (typeof rawOptions === "string") {
                try { rawOptions = JSON.parse(rawOptions); } catch (_) { rawOptions = []; }
            }
            if (!Array.isArray(rawOptions) || rawOptions.length < 2) {
                return res.status(400).json({ success: false, error: "INVALID_POLL_OPTIONS" });
            }
            pollOptions = rawOptions.slice(0, 6).map((label) => ({
                label: String(label || "").trim().slice(0, 80) || "Opción",
                votes: 0
            }));
        }

        const inserted = await db.query(
            `INSERT INTO public.tribe_posts
             (tribe_id, player_id, post_type, content, media_title, media_url, media_type, poll_options)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
             RETURNING *`,
            [
                tribeId,
                playerId,
                postType,
                content,
                mediaTitle,
                mediaUrl,
                mediaType,
                pollOptions ? JSON.stringify(pollOptions) : null
            ]
        );

        const authorRes = await db.query(
            `SELECT username, avatar_url FROM public.players WHERE id = $1 LIMIT 1`,
            [playerId]
        );
        const author = authorRes.rows[0] || {};

        const post = {
            ...inserted.rows[0],
            username: author.username || "Miembro",
            avatar_url: author.avatar_url || null,
            my_vote_index: null
        };

        io.to(`tribe:${tribeId}`).emit("tribe:post:new", post);

        return res.json({ success: true, post });
    } catch (error) {
        console.error("ERROR PUBLICANDO EN TRIBU:", error);
        return res.status(500).json({ success: false, error: "TRIBE_POST_CREATE_ERROR" });
    }
});

// Borrar publicación de una tribu (autor o dueño) + limpiar archivo en Storage
app.delete("/api/tribes/:id/posts/:postId", async (req, res) => {
    const tribeId = Number(req.params.id);
    const postId = Number(req.params.postId);
    const playerId = Number(req.body?.playerId || req.query?.playerId);

    if (
        !Number.isInteger(tribeId) || tribeId <= 0 ||
        !Number.isInteger(postId) || postId <= 0 ||
        !Number.isInteger(playerId) || playerId <= 0
    ) {
        return res.status(400).json({ success: false, error: "INVALID_PARAMS" });
    }

    try {
        const member = await getTribeMembership(tribeId, playerId);
        if (!member || member.is_banned) {
            return res.status(403).json({ success: false, error: "NOT_A_MEMBER" });
        }

        const postRes = await db.query(
            `SELECT id, player_id, media_url
             FROM public.tribe_posts
             WHERE id = $1 AND tribe_id = $2
             LIMIT 1`,
            [postId, tribeId]
        );
        if (postRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: "POST_NOT_FOUND" });
        }

        const post = postRes.rows[0];
        const canDelete = Number(post.player_id) === playerId || member.role === "owner";
        if (!canDelete) {
            return res.status(403).json({ success: false, error: "FORBIDDEN_POST_DELETE" });
        }

        const storagePath = extractStoragePathFromPublicUrl(post.media_url);
        if (storagePath) {
            await deleteObjectFromSupabase(storagePath);
        }

        await db.query(`DELETE FROM public.tribe_posts WHERE id = $1`, [postId]);
        io.to(`tribe:${tribeId}`).emit("tribe:post:deleted", { tribeId, postId });

        return res.json({ success: true, postId });
    } catch (error) {
        console.error("ERROR ELIMINANDO POST DE TRIBU:", error);
        return res.status(500).json({ success: false, error: "TRIBE_POST_DELETE_ERROR" });
    }
});

// Votar en una encuesta de la tribu
app.post("/api/tribes/:id/posts/:postId/vote", async (req, res) => {
    const tribeId = Number(req.params.id);
    const postId = Number(req.params.postId);
    const playerId = Number(req.body?.playerId);
    const optionIndex = Number(req.body?.optionIndex);

    if (
        !Number.isInteger(tribeId) || tribeId <= 0 ||
        !Number.isInteger(postId) || postId <= 0 ||
        !Number.isInteger(playerId) || playerId <= 0 ||
        !Number.isInteger(optionIndex) || optionIndex < 0
    ) {
        return res.status(400).json({ success: false, error: "INVALID_VOTE_DATA" });
    }

    try {
        const member = await getTribeMembership(tribeId, playerId);
        if (!member || member.is_banned) {
            return res.status(403).json({ success: false, error: "NOT_A_MEMBER" });
        }

        const prevVote = await db.query(
            `SELECT option_index FROM public.tribe_poll_votes
             WHERE post_id = $1 AND player_id = $2
             LIMIT 1`,
            [postId, playerId]
        );
        if (prevVote.rows.length > 0) {
            return res.status(409).json({ success: false, error: "ALREADY_VOTED" });
        }

        const postRes = await db.query(
            `SELECT id, poll_options FROM public.tribe_posts
             WHERE id = $1 AND tribe_id = $2 AND post_type = 'encuesta'
             LIMIT 1`,
            [postId, tribeId]
        );
        if (postRes.rows.length === 0) {
            return res.status(404).json({ success: false, error: "POLL_NOT_FOUND" });
        }

        const options = Array.isArray(postRes.rows[0].poll_options)
            ? postRes.rows[0].poll_options
            : [];
        if (!options[optionIndex]) {
            return res.status(400).json({ success: false, error: "INVALID_OPTION_INDEX" });
        }

        options[optionIndex].votes = Number(options[optionIndex].votes || 0) + 1;

        await db.query(
            `INSERT INTO public.tribe_poll_votes (post_id, player_id, option_index)
             VALUES ($1, $2, $3)`,
            [postId, playerId, optionIndex]
        );

        const updatedPost = await db.query(
            `UPDATE public.tribe_posts
             SET poll_options = $1::jsonb
             WHERE id = $2
             RETURNING id, poll_options`,
            [JSON.stringify(options), postId]
        );

        io.to(`tribe:${tribeId}`).emit("tribe:poll:update", {
            postId,
            poll_options: updatedPost.rows[0].poll_options
        });

        return res.json({
            success: true,
            postId,
            myVoteIndex: optionIndex,
            poll_options: updatedPost.rows[0].poll_options
        });
    } catch (error) {
        console.error("ERROR VOTANDO ENCUESTA:", error);
        return res.status(500).json({ success: false, error: "POLL_VOTE_ERROR" });
    }
});

// Listar miembros activos de la tribu
app.get("/api/tribes/:id/members", async (req, res) => {
    const tribeId = Number(req.params.id);
    const playerId = Number(req.query.playerId);

    if (!Number.isInteger(tribeId) || tribeId <= 0 || !Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({ success: false, error: "INVALID_PARAMS" });
    }

    try {
        const member = await getTribeMembership(tribeId, playerId);
        if (!member || member.is_banned) {
            return res.status(403).json({ success: false, error: "NOT_A_MEMBER" });
        }

        const result = await db.query(
            `SELECT
                tm.player_id,
                tm.role,
                tm.joined_at,
                p.username,
                p.avatar_url
             FROM public.tribe_members tm
             JOIN public.players p ON p.id = tm.player_id
             WHERE tm.tribe_id = $1 AND tm.is_banned = FALSE
             ORDER BY CASE WHEN tm.role = 'owner' THEN 0 ELSE 1 END, tm.joined_at ASC`,
            [tribeId]
        );

        return res.json({ success: true, members: result.rows });
    } catch (error) {
        console.error("ERROR LISTANDO MIEMBROS:", error);
        return res.status(500).json({ success: false, error: "TRIBE_MEMBERS_ERROR" });
    }
});

// Expulsar miembro (solo el creador / owner)
app.post("/api/tribes/:id/kick", async (req, res) => {
    const tribeId = Number(req.params.id);
    const actorId = Number(req.body?.playerId);
    const targetPlayerId = Number(req.body?.targetPlayerId);

    if (
        !Number.isInteger(tribeId) || tribeId <= 0 ||
        !Number.isInteger(actorId) || actorId <= 0 ||
        !Number.isInteger(targetPlayerId) || targetPlayerId <= 0
    ) {
        return res.status(400).json({ success: false, error: "INVALID_PARAMS" });
    }

    if (actorId === targetPlayerId) {
        return res.status(400).json({ success: false, error: "CANNOT_KICK_SELF" });
    }

    try {
        const actorMember = await getTribeMembership(tribeId, actorId);
        if (!actorMember || actorMember.role !== "owner") {
            return res.status(403).json({ success: false, error: "ONLY_OWNER_CAN_KICK" });
        }

        await db.query(
            `UPDATE public.tribe_members
             SET is_banned = TRUE
             WHERE tribe_id = $1 AND player_id = $2 AND role <> 'owner'`,
            [tribeId, targetPlayerId]
        );

        io.to(`user:${targetPlayerId}`).emit("tribe:kicked", { tribeId });
        io.to(`tribe:${tribeId}`).emit("tribe:member:kicked", { tribeId, targetPlayerId });

        return res.json({ success: true, targetPlayerId });
    } catch (error) {
        console.error("ERROR EXPULSANDO MIEMBRO:", error);
        return res.status(500).json({ success: false, error: "TRIBE_KICK_ERROR" });
    }
});

// ======================================
// SOCKET.IO - MATCHMAKING, SALAS, CHAT DIRECTO Y GLOBAL
// ======================================

const matchmaking = createMatchmaking(io, {
    allowSamePlayerId: false
});

const roomsHandler = createRoomsHandler(io, matchmaking);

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

    socket.on("tribe:join_room", ({ tribeId } = {}) => {
        const id = Number(tribeId);
        if (Number.isInteger(id) && id > 0) socket.join(`tribe:${id}`);
    });

    socket.on("tribe:leave_room", ({ tribeId } = {}) => {
        const id = Number(tribeId);
        if (Number.isInteger(id) && id > 0) socket.leave(`tribe:${id}`);
    });

    socket.on("chat:send", (payload = {}) => {
        const { id, senderId, targetUserId, text, mediaUrl, mediaType, timestamp } = payload;
        const cleanText = typeof text === "string" ? text.trim() : "";
        const cleanMediaUrl = typeof mediaUrl === "string" ? mediaUrl.trim() : "";
        const cleanMediaType = mediaType === "video" ? "video" : (cleanMediaUrl ? "image" : "");

        if (!id || !targetUserId || (!cleanText && !cleanMediaUrl)) return;

        const cleanPayload = {
            id: String(id),
            senderId: String(senderId || socket.data.userId || ""),
            targetUserId: String(targetUserId),
            text: cleanText || (cleanMediaType === "video" ? "Video" : "Foto"),
            mediaUrl: cleanMediaUrl || undefined,
            mediaType: cleanMediaType || undefined,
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

    socket.on("user:report", async (payload = {}) => {
        try {
            await saveUserReport(payload);
        } catch (err) {
            console.error("ERROR SOCKET REPORT:", err.message);
        }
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
