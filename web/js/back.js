const page = location.pathname.split("/").pop();

const protectedPages = [
    "profile.html"
];

function getAppPlugin() {
    return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App
        ? window.Capacitor.Plugins.App
        : null;
}

if (protectedPages.includes(page)) {
    let exitModal = document.getElementById("exitModal");

    // Si la página aún no tiene el recuadro en su HTML, lo crea solo
    if (!exitModal) {
        const wrapper = document.createElement("div");
        wrapper.innerHTML = `
            <div id="exitModal" class="exit-modal" role="dialog" aria-modal="true" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.72);align-items:center;justify-content:center;z-index:9999;">
                <div class="exit-modal-box" style="background:#1a1f2e;color:#fff;border:2px solid rgba(255,255,255,0.22);border-radius:14px;padding:22px 28px;text-align:center;min-width:260px;box-shadow:0 10px 25px rgba(0,0,0,0.6);">
                    <p class="exit-modal-text" style="margin:0 0 18px;font-size:1.1rem;font-weight:bold;">¿Quiere salir del juego?</p>
                    <div class="exit-modal-buttons" style="display:flex;gap:14px;justify-content:center;">
                        <button id="cancelExitBtn" type="button" style="padding:10px 22px;border-radius:8px;border:none;font-size:1rem;font-weight:bold;cursor:pointer;background:#4a5568;color:#fff;">No</button>
                        <button id="confirmExitBtn" type="button" style="padding:10px 22px;border-radius:8px;border:none;font-size:1rem;font-weight:bold;cursor:pointer;background:#e53e3e;color:#fff;">Sí</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(wrapper.firstElementChild);
        exitModal = document.getElementById("exitModal");
    }

    const cancelExitBtn = document.getElementById("cancelExitBtn");
    const confirmExitBtn = document.getElementById("confirmExitBtn");

    function abrirModalSalida() {
        exitModal.classList.add("is-open");
        exitModal.style.display = "flex";
    }

    function cerrarModalSalida() {
        exitModal.classList.remove("is-open");
        exitModal.style.display = "none";
    }

    if (cancelExitBtn) {
        cancelExitBtn.addEventListener("click", (e) => {
            e.preventDefault();
            cerrarModalSalida();
        });
    }

    if (confirmExitBtn) {
        confirmExitBtn.addEventListener("click", async (e) => {
            e.preventDefault();
            const appPlugin = getAppPlugin();
            if (appPlugin && typeof appPlugin.exitApp === "function") {
                await appPlugin.exitApp();
            } else if (navigator.app && typeof navigator.app.exitApp === "function") {
                navigator.app.exitApp();
            } else {
                window.close();
            }
        });
    }

    const appPlugin = getAppPlugin();
    if (appPlugin && typeof appPlugin.addListener === "function") {
        appPlugin.addListener("backButton", () => {
            const estaAbierto = exitModal.classList.contains("is-open") || exitModal.style.display === "flex";
            if (estaAbierto) {
                cerrarModalSalida();
            } else {
                abrirModalSalida();
            }
        });
    }
}