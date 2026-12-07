const NativePurchases = Capacitor?.Plugins?.NativePurchases || null;
const AppPlugin = Capacitor?.Plugins?.App || null;

const PURCHASE_TYPE = {
    INAPP: "inapp",
    SUBS: "subs"
};

const API_URL = "https://space-duel-server-1.onrender.com";
const SUBSCRIPTION_SKU = "premium";
const SUBSCRIPTION_PLAN_ID = "premium-mensual";
const clickSound = new Audio("assets/audio/click.m4a");
clickSound.volume = 0.4;

let savedPlayer = null;
try {
    savedPlayer = JSON.parse(localStorage.getItem("player") || "null");
} catch (_) {
    savedPlayer = null;
}

const playerId = savedPlayer && savedPlayer.id ? Number(savedPlayer.id) : null;

if (!playerId) {
    location.href = "createplayer.html";
}

const subStatusEl = document.getElementById("subStatus") || document.getElementById("coinsAmount");
const subscribeBtn = document.getElementById("subscribeBtn") || document.querySelector(".buyButton");
const backBtn = document.getElementById("backBtn");

let billingReady = false;
let purchaseInProgress = false;
let syncInFlight = null;
let subProductAvailable = false;

function refreshButtonState() {
    if (!subscribeBtn) return;
    subscribeBtn.disabled = purchaseInProgress || !billingReady || !subProductAvailable;
}

function setStatusText(active, untilIso) {
    if (!subStatusEl) return;
    if (active) {
        const fecha = untilIso ? new Date(untilIso).toLocaleDateString() : "";
        subStatusEl.textContent = fecha ? `Activa hasta ${fecha}` : "Activa";
    } else {
        subStatusEl.textContent = "Sin suscripción";
    }
}

async function cargarEstadoSuscripcion() {
    if (!Number.isInteger(playerId)) return;

    try {
        const res = await fetch(`${API_URL}/api/player/${playerId}/subscription`);
        const data = await res.json();

        if (data.success) {
            setStatusText(Boolean(data.noAdsActive), data.noAdsUntil);
            if (savedPlayer && data.noAdsUntil) {
                savedPlayer.no_ads_until = data.noAdsUntil;
                localStorage.setItem("player", JSON.stringify(savedPlayer));
            }
        }
    } catch (err) {
        console.warn("Error consultando suscripción:", err);
    }
}

async function comprobarGooglePlay() {
    if (!NativePurchases || typeof NativePurchases.isBillingSupported !== "function") {
        return false;
    }

    try {
        const { isBillingSupported } = await NativePurchases.isBillingSupported();
        return Boolean(isBillingSupported);
    } catch (err) {
        console.error("Error comprobando Google Play:", err);
        return false;
    }
}

function extraerPrecioProducto(product) {
    if (!product || typeof product !== "object") return null;
    if (product.priceString) return product.priceString;

    const basePlan = Array.isArray(product.subscriptionOfferDetails)
        ? product.subscriptionOfferDetails.find((o) =>
            !SUBSCRIPTION_PLAN_ID || o?.basePlanId === SUBSCRIPTION_PLAN_ID
          ) || product.subscriptionOfferDetails[0]
        : null;

    const pricingPhase = basePlan?.pricingPhases?.pricingPhaseList?.[0];
    return pricingPhase?.formattedPrice || null;
}

async function cargarSuscripcionEnPlay() {
    if (!NativePurchases || typeof NativePurchases.getProducts !== "function") return;

    try {
        const { products } = await NativePurchases.getProducts({
            productIdentifiers: [SUBSCRIPTION_SKU],
            productType: PURCHASE_TYPE.SUBS
        });

        const found = Array.isArray(products)
            ? products.find((p) => (p.identifier || p.productId) === SUBSCRIPTION_SKU)
            : null;

        if (found) {
            subProductAvailable = true;
            const priceLabel = extraerPrecioProducto(found);
            if (subscribeBtn) {
                subscribeBtn.textContent = priceLabel
                    ? `Suscribirse (${priceLabel}/mes)`
                    : "Suscribirse a Premium";
            }
        }
        refreshButtonState();
    } catch (err) {
        console.error("Error cargando producto de suscripción:", err);
    }
}

async function validarSuscripcionEnBackend(productId, purchaseToken) {
    if (!purchaseToken) {
        throw new Error("GOOGLE_PURCHASE_TOKEN_MISSING");
    }

    const res = await fetch(`${API_URL}/api/purchases/subscription`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            playerId,
            productId,
            planId: SUBSCRIPTION_PLAN_ID || undefined,
            purchaseToken
        })
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
        throw new Error(data.error || "SUBSCRIPTION_VALIDATION_FAILED");
    }

    localStorage.removeItem(PENDING_SUB_KEY);

    if (data.player) {
        savedPlayer = data.player;
        localStorage.setItem("player", JSON.stringify(data.player));
    } else if (data.noAdsUntil) {
        savedPlayer = { ...(savedPlayer || {}), no_ads_until: data.noAdsUntil };
        localStorage.setItem("player", JSON.stringify(savedPlayer));
    }

    setStatusText(Boolean(data.noAdsActive), data.noAdsUntil);
    return data;
}

async function recuperarSuscripcionesPendientes(mostrarAlerta = false) {
    if (!NativePurchases || !Number.isInteger(playerId)) return false;

    const getPurchasesFn =
        typeof NativePurchases.getPurchases === "function"
            ? NativePurchases.getPurchases.bind(NativePurchases)
            : typeof NativePurchases.queryPurchases === "function"
              ? NativePurchases.queryPurchases.bind(NativePurchases)
              : null;

    if (!getPurchasesFn) return false;

    try {
        const res = await getPurchasesFn({ productType: PURCHASE_TYPE.SUBS });
        const purchases = Array.isArray(res?.purchases)
            ? res.purchases
            : Array.isArray(res)
              ? res
              : [];

        let procesada = false;

        for (const p of purchases) {
            const prodId = String(p?.productIdentifier || p?.productId || p?.sku || "");
            const token = p?.purchaseToken || p?.token;
            const state = p?.purchaseState;

            if (prodId !== SUBSCRIPTION_SKU || !token) continue;
            if (state === 1 || state === "PENDING" || state === "pending") continue;

            await validarSuscripcionEnBackend(prodId, token);
            procesada = true;
        }

        if (procesada && mostrarAlerta) {
            alert("¡Suscripción Premium activada!");
        }

        return procesada;
    } catch (err) {
        console.warn("Error revisando suscripciones:", err);
        return false;
    }
}

async function comprarSuscripcion() {
    if (purchaseInProgress) return;

    try {
        if (!billingReady || !subProductAvailable) {
            alert("La suscripción no está disponible en este momento.");
            return;
        }

        purchaseInProgress = true;
        refreshButtonState();

        clickSound.currentTime = 0;
        clickSound.play().catch(() => {});

        localStorage.setItem(
            PENDING_SUB_KEY,
            JSON.stringify({ productId: SUBSCRIPTION_SKU, playerId, ts: Date.now() })
        );

        const purchaseOptions = {
            productIdentifier: SUBSCRIPTION_SKU,
            productType: PURCHASE_TYPE.SUBS,
            quantity: 1,
            autoAcknowledgePurchases: true
        };

        if (SUBSCRIPTION_PLAN_ID) {
            purchaseOptions.planIdentifier = SUBSCRIPTION_PLAN_ID;
        }

        const transaction = await NativePurchases.purchaseProduct(purchaseOptions);

        const purchaseToken = transaction?.purchaseToken || transaction?.token;
        await validarSuscripcionEnBackend(SUBSCRIPTION_SKU, purchaseToken);

        alert("¡Suscripción Premium activada!");
    } catch (error) {
        const msg = String(error?.message || error || "");
        if (msg.includes("USER_CANCELED")) {
            localStorage.removeItem(PENDING_SUB_KEY);
            return;
        }

        if (msg.includes("ITEM_ALREADY_OWNED") || msg.includes("7")) {
            const recuperada = await recuperarSuscripcionesPendientes(true);
            if (recuperada) return;
        }

        alert(`No se pudo completar la suscripción (${msg || "ERROR"}).`);
    } finally {
        purchaseInProgress = false;
        refreshButtonState();
    }
}

if (subscribeBtn) {
    subscribeBtn.disabled = true;
    subscribeBtn.addEventListener("click", comprarSuscripcion);
}

if (backBtn) {
    backBtn.addEventListener("click", () => {
        clickSound.currentTime = 0;
        clickSound.play().catch(() => {});
        location.href = "conocer.html";
    });
}

async function sincronizarAlVolver(mostrarAlerta = false) {
    if (syncInFlight) return syncInFlight;

    syncInFlight = (async () => {
        try {
            await cargarEstadoSuscripcion();
            if (billingReady) {
                await recuperarSuscripcionesPendientes(mostrarAlerta);
            }
        } finally {
            syncInFlight = null;
        }
    })();

    return syncInFlight;
}

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        sincronizarAlVolver(false);
    }
});

if (AppPlugin?.addListener) {
    AppPlugin.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
            sincronizarAlVolver(false);
        }
    });
}

async function iniciarPremium() {
    await cargarEstadoSuscripcion();

    const disponible = await comprobarGooglePlay();
    if (!disponible) return;

    billingReady = true;
    await cargarSuscripcionEnPlay();
    await recuperarSuscripcionesPendientes(false);
}

iniciarPremium();