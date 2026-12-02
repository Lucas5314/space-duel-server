// Comentado para evitar errores si lo pruebas en navegador web de escritorio
// import { ScreenOrientation } from '@capacitor/screen-orientation';
import * as BABYLON from '@babylonjs/core';

import '@babylonjs/loaders/glTF'

const API_URL = "https://space-duel-server-1.onrender.com";

const savedPlayer = JSON.parse(localStorage.getItem("player"));

if (!savedPlayer || localStorage.getItem("playerCreated") !== "true") {
    location.href = "createplayer.html";
}

async function lockLandscape(){
    try {
        if (window.ScreenOrientation) {
            await window.ScreenOrientation.lock({ orientation: "landscape" });
        }
    } catch (error) {
        console.log("Orientación no soportada en este entorno.");
    }
}

lockLandscape();

document.addEventListener("DOMContentLoaded", () => {
    // ===========================
    // SISTEMA DE AUDIO
    // ===========================
    const clickSound = new Audio("assets/audio/click.m4a");
    clickSound.volume = 0.4;

    const bgMusic = new Audio("assets/audio/profile.mp3");
    bgMusic.loop = true;
    bgMusic.volume = 0.5;

    function playClickSound() {
        clickSound.currentTime = 0;
        clickSound.play().catch(() => {});
    }

    function startMusic() {
        if (localStorage.getItem("music") !== "false") {
            bgMusic.play().then(() => {
                console.log("🎵 Música de perfil sonando.");
            }).catch(() => {
                const unlockAudio = () => {
                    bgMusic.play().catch(() => {});
                    window.removeEventListener("pointerdown", unlockAudio);
                    window.removeEventListener("keydown", unlockAudio);
                };

                window.addEventListener("pointerdown", unlockAudio, { once: true });
                window.addEventListener("keydown", unlockAudio, { once: true });
            });
        }
    }
    startMusic();

    // ===========================
    // BOTONES RECUADRO SALIR
    // ===========================
    const cancelExitBtn = document.getElementById("cancelExitBtn");
    const confirmExitBtn = document.getElementById("confirmExitBtn");

    if (cancelExitBtn) {
        cancelExitBtn.addEventListener("click", playClickSound);
    }

    if (confirmExitBtn) {
        confirmExitBtn.addEventListener("click", playClickSound);
    }

    // ===========================
    // CARGAR DATOS DEL PERFIL
    // ===========================
    const usernameDisplay = document.getElementById("usernameDisplay"); 
    const coinsAmountElement = document.getElementById("coinsAmount");

    if (savedPlayer) {
        if (usernameDisplay) {
            usernameDisplay.textContent = savedPlayer.username || "Jugador";
        }
        if (coinsAmountElement && savedPlayer.coins !== undefined) {
            coinsAmountElement.textContent = savedPlayer.coins;
        }
        cargarMonedasMenu();
    }

    // ===========================
    // NAVEGACIÓN DE BOTONES
    // ===========================
    const userInfoCard = document.getElementById("userInfoCard");
    if (userInfoCard) {
        userInfoCard.addEventListener("click", () => {
            window.location.href = "./userinfo.html";
        });
    }

    const playBtn = document.getElementById("playBtn");
    if (playBtn) {
        playBtn.onclick = () => {
            clickSound.currentTime = 0;
            clickSound.play().catch(() => {});
            location.href = "matchmaking.html";
        };
    }

    const skinsBtn = document.getElementById("skinsBtn");
    if (skinsBtn) {
        skinsBtn.onclick = () => {
            clickSound.currentTime = 0;
            clickSound.play().catch(() => {});
            location.href = "skins.html";
        };
    }

    const settingsBtn = document.getElementById("settingsBtn");
    if (settingsBtn) {
        settingsBtn.onclick = () => {
            clickSound.currentTime = 0;
            clickSound.play().catch(() => {});
            location.href = "settings.html";
        };
    }

    // ===========================
    // PERSONAJE 3D EN EL CENTRO
    // ===========================
    const ship = document.getElementById("ship");
    const shipSkinLink = document.getElementById("shipSkinLink");
    const characterCanvas = document.getElementById("characterCanvas");
    const emoteBtn = document.getElementById("emoteBtn");
    const emoteVideo = document.getElementById("emoteVideo");

    let characterRoot = null;
    let engine = null;

    if (characterCanvas) {
        if (ship) ship.style.display = "none";

        engine = new BABYLON.Engine(characterCanvas, true, {
            preserveDrawingBuffer: true,
            stencil: true,
            alpha: true
        });

        const scene = new BABYLON.Scene(engine);
        scene.clearColor = new BABYLON.Color4(0, 0, 0, 0);

        const camera = new BABYLON.ArcRotateCamera(
            "charCam",
            Math.PI / 2,
            Math.PI / 2.35,
            4.2,
            new BABYLON.Vector3(0, 1.0, 0),
            scene
        );
        camera.lowerRadiusLimit = camera.upperRadiusLimit = 4.2;
        camera.lowerBetaLimit = camera.upperBetaLimit = Math.PI / 2.35;

        const hemiLight = new BABYLON.HemisphericLight("hemiLight", new BABYLON.Vector3(0, 1, 0), scene);
        hemiLight.intensity = 1.15;

        const dirLight = new BABYLON.DirectionalLight("dirLight", new BABYLON.Vector3(-0.5, -1, 0.5), scene);
        dirLight.position = new BABYLON.Vector3(2, 4, -2);
        dirLight.intensity = 0.85;

        // Contenedor del personaje: solo este rota al arrastrar
        characterRoot = new BABYLON.TransformNode("characterRoot", scene);
        characterRoot.rotationQuaternion = null;

        BABYLON.SceneLoader.ImportMesh(
            "",
            "assets/3d/characters/",
            "personaje.glb",
            scene,
            (meshes) => {
                meshes.forEach((m) => {
                    if (!m.parent) {
                        m.parent = characterRoot;
                    }
                    // Evita que un rotationQuaternion interno bloquee rotation.y
                    if (m.rotationQuaternion) {
                        m.rotation = m.rotationQuaternion.toEulerAngles();
                        m.rotationQuaternion = null;
                    }
                });

                const bounds = characterRoot.getHierarchyBoundingVectors(true);
                const size = bounds.max.subtract(bounds.min);
                const maxDim = Math.max(size.x, size.y, size.z);
                if (maxDim > 0) {
                    characterRoot.scaling.setAll(2.0 / maxDim);
                }

                const newBounds = characterRoot.getHierarchyBoundingVectors(true);
                const center = newBounds.min.add(newBounds.max).scale(0.5);
                characterRoot.position.x -= center.x;
                characterRoot.position.z -= center.z;
                characterRoot.position.y -= newBounds.min.y;
            },
            null,
            (scene, message, exception) => {
                console.error("❌ Error cargando modelo 3D:", message, exception);
            }
        );

        let isDragging = false;
        let didDrag = false;
        let startX = 0;
        let lastX = 0;

        characterCanvas.style.touchAction = "none";

        characterCanvas.addEventListener("pointerdown", (e) => {
            console.log("👆 pointerdown en canvas", e.clientX);
            e.preventDefault();
            e.stopPropagation();
            isDragging = true;
            didDrag = false;
            startX = e.clientX;
            lastX = e.clientX;
            try { characterCanvas.setPointerCapture(e.pointerId); } catch (_) {}
        }, { passive: false });

        characterCanvas.addEventListener("pointermove", (e) => {
            if (!isDragging || !characterRoot) return;
            e.preventDefault();
            e.stopPropagation();
            const dx = e.clientX - lastX;
            lastX = e.clientX;
            if (Math.abs(e.clientX - startX) > 5) {
                didDrag = true;
            }
            characterRoot.rotation.y -= dx * 0.02;
            console.log("🔄 rotando Y:", characterRoot.rotation.y.toFixed(2));
        }, { passive: false });

        const finishDrag = (e) => {
            if (!isDragging) return;
            e.stopPropagation();
            isDragging = false;
            try { characterCanvas.releasePointerCapture(e.pointerId); } catch (_) {}

            // Si solo tocó sin arrastrar, abre skins.html
            if (!didDrag) {
                playClickSound();
                location.href = "skins.html";
            }
        };

        characterCanvas.addEventListener("pointerup", finishDrag);
        characterCanvas.addEventListener("pointercancel", finishDrag);

        if (shipSkinLink) {
            shipSkinLink.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
            });
        }

        engine.runRenderLoop(() => {
            scene.render();
        });

        window.addEventListener("resize", () => {
            engine.resize();
        });
    }

    // ===========================
    // NEWS POPUP
    // ===========================
    const newsPopup = document.getElementById("newsPopup");
    const popupClose = document.getElementById("popupClose");

    if (newsPopup && popupClose) {
        newsPopup.style.display = "flex";
        popupClose.addEventListener("click", () => {
            newsPopup.style.display = "none";
        });
    }

    // ===========================
    // MONEDAS
    // ===========================
    const coinsBtn = document.getElementById("coinsBtn");
    if (coinsBtn) {
        coinsBtn.addEventListener("click", function () {
            clickSound.currentTime = 0;
            clickSound.play().catch(() => {});
            window.location.href = "./tienda.html";
        });
    }

    // ===========================
    // EMOTE
    // ===========================
    const active3dView = characterCanvas || ship;
    if (emoteBtn && emoteVideo && active3dView) {
        emoteBtn.addEventListener("click", () => {
            clickSound.currentTime = 0;
            clickSound.play().catch(() => {});

            active3dView.style.display = "none";
            emoteVideo.style.display = "block";
            emoteVideo.currentTime = 0;

            emoteVideo.play().catch(error => {
                console.error("❌ Error reproduciendo emote:", error);
            });
        });

        emoteVideo.addEventListener("ended", () => {
            emoteVideo.style.display = "none";
            active3dView.style.display = "block";
            if (engine) engine.resize();
        });
    }
});

async function cargarMonedasMenu() {
    if (!savedPlayer || !savedPlayer.id) return;

    try {
        const response = await fetch(`${API_URL}/api/player/${savedPlayer.id}/coins`);
        const data = await response.json();
        const coinsAmountElement = document.getElementById("coinsAmount");

        if (data.success && coinsAmountElement) {
            coinsAmountElement.textContent = data.coins;
            savedPlayer.coins = data.coins;
            localStorage.setItem("player", JSON.stringify(savedPlayer));
        }
    } catch (error) {
        console.error("Error obteniendo monedas en el menú:", error);
    }
}