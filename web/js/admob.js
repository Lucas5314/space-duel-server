// ================= ADMOB + CONTADORES (4 MENSAJES / 4 SKIPS) =================

const ADS_API_URL = "https://space-duel-server-1.onrender.com";

const TEST_MODE = false;
const REAL_INTERSTITIAL_AD_ID = "ca-app-pub-9974496135349488/6520313527";
const TEST_INTERSTITIAL_AD_ID = "ca-app-pub-3940256099942544/1033173712";
const INTERSTITIAL_AD_ID = TEST_MODE ? TEST_INTERSTITIAL_AD_ID : REAL_INTERSTITIAL_AD_ID;

const MESSAGE_AD_INTERVAL = 4;
const SKIP_AD_INTERVAL = 4;

const MSG_COUNT_KEY = "lb_ad_msg_count";
const SKIP_COUNT_KEY = "lb_ad_skip_count";

let AdMobReady = false;
let interstitialPrepared = false;
let preparingInterstitial = false;

async function preloadInterstitialAd() {
  if (!AdMobReady || preparingInterstitial || interstitialPrepared) return;

  try {
    preparingInterstitial = true;
    const { AdMob } = window.Capacitor.Plugins;
    await AdMob.prepareInterstitial({
      adId: INTERSTITIAL_AD_ID,
      isTesting: TEST_MODE
    });
    interstitialPrepared = true;
    console.log("Intersticial precargado:", INTERSTITIAL_AD_ID);
  } catch (e) {
    interstitialPrepared = false;
    console.log("Error precargando intersticial:", e);
  } finally {
    preparingInterstitial = false;
  }
}

async function initAdMob() {
  console.log("=== INIT ADMOB ===");

  try {
    if (!window.Capacitor?.Plugins?.AdMob) {
      console.log("Capacitor AdMob plugin NO encontrado");
      return;
    }

    const { AdMob } = window.Capacitor.Plugins;
    await AdMob.initialize({
      requestTrackingAuthorization: true,
      initializeForTesting: TEST_MODE
    });

    AdMobReady = true;
    console.log("AdMob listo (TEST_MODE =", TEST_MODE, ")");
    await preloadInterstitialAd();
  } catch (e) {
    console.log("Error inicializando AdMob:", e);
  }
}

document.addEventListener("DOMContentLoaded", initAdMob);

function hasActiveNoAdsLocal() {
  try {
    const raw = localStorage.getItem("player");
    if (!raw) return false;
    const player = JSON.parse(raw);
    if (!player?.no_ads_until) return false;
    return new Date(player.no_ads_until).getTime() > Date.now();
  } catch (_) {
    return false;
  }
}

async function shouldShowAds() {
  if (hasActiveNoAdsLocal()) {
    return false;
  }

  try {
    const raw = localStorage.getItem("player");
    const player = raw ? JSON.parse(raw) : null;
    const playerId = player?.id ? Number(player.id) : null;

    if (!Number.isInteger(playerId)) {
      return true;
    }

    const res = await fetch(`${ADS_API_URL}/api/player/${playerId}/subscription`);
    const data = await res.json();

    if (data?.success) {
      if (data.noAdsUntil && player) {
        player.no_ads_until = data.noAdsUntil;
        localStorage.setItem("player", JSON.stringify(player));
      }
      return !Boolean(data.noAdsActive);
    }
  } catch (_) {
    // Si falla la red, no bloquea el flujo normal
  }

  return true;
}

async function showInterstitialAd() {
  console.log("=== showInterstitialAd() ===");

  if (!AdMobReady) {
    console.log("AdMobReady = FALSE");
    return;
  }

  try {
    const { AdMob } = window.Capacitor.Plugins;
    if (!interstitialPrepared) {
      await preloadInterstitialAd();
    }
    await AdMob.showInterstitial();
    interstitialPrepared = false;
    console.log("Anuncio mostrado");
    preloadInterstitialAd();
  } catch (e) {
    interstitialPrepared = false;
    console.log("ERROR mostrando anuncio:", e);
    preloadInterstitialAd();
  }
}

async function trackAndMaybeShowAd(storageKey, interval) {
  let count = 0;
  try {
    count = Number(localStorage.getItem(storageKey) || "0") + 1;
    localStorage.setItem(storageKey, String(count));
  } catch (_) {
    count += 1;
  }

  if (count < interval) {
    return;
  }

  try {
    localStorage.setItem(storageKey, "0");
  } catch (_) {}

  const allowed = await shouldShowAds();
  if (!allowed) {
    console.log("Usuario con suscripción activa: se omite anuncio.");
    return;
  }

  await showInterstitialAd();
}

// Llamar cada vez que el usuario envía un mensaje en el chat
function onChatMessageSent() {
  return trackAndMaybeShowAd(MSG_COUNT_KEY, MESSAGE_AD_INTERVAL);
}

// Llamar cada vez que el usuario hace "skip" / saltar en videochat
function onVideochatSkip() {
  return trackAndMaybeShowAd(SKIP_COUNT_KEY, SKIP_AD_INTERVAL);
}