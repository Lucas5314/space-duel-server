// videollamada.js
// Controla cámara/micrófono, ciclo de vida WebRTC y eventos de emparejamiento aleatorio.

(function () {
  const SERVER_URL = window.SERVER_URL || "https://space-duel-server-1.onrender.com";

  const localVideo = document.getElementById("localVideo");
  const remoteVideo = document.getElementById("remoteVideo");
  const statusEl = document.getElementById("status");
  const searchingOverlay = document.getElementById("searchingOverlay");
  const searchingTextEl = document.getElementById("searchingText");

  const socket =
    window.socket ||
    (typeof io === "function"
      ? io(SERVER_URL, { transports: ["websocket", "polling"] })
      : null);
  window.socket = socket;

  const TURN_CONFIG = {
    urls: [
      "turn:tu-servidor-turn.com:3478?transport=udp",
      "turn:tu-servidor-turn.com:3478?transport=tcp"
    ],
    username: "TU_USUARIO_TURN",
    credential: "TU_CONTRASEÑA_O_CREDENTIAL_TURN"
  };

  const rtcConfig = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
      TURN_CONFIG
    ]
  };

  let localStream = null;
  let peerConnection = null;
  let currentRoom = null;
  let pendingIceCandidates = [];
  let isSearching = false;

  function setStatus(text) {
    if (statusEl) {
      statusEl.textContent = text;
    }
  }

  function setSearchingText(text) {
    if (searchingTextEl) {
      searchingTextEl.textContent = text;
    } else if (searchingOverlay) {
      searchingOverlay.textContent = text;
    }
  }

  function setSearchingOverlay(visible, message) {
    if (typeof message === "string") {
      setSearchingText(message);
    }
    if (searchingOverlay) {
      searchingOverlay.style.display = visible ? "flex" : "none";
    }
  }

  function getStoredPlayer() {
    if (window.currentPlayer && typeof window.currentPlayer === "object") {
      return window.currentPlayer;
    }
    if (window.player && typeof window.player === "object") {
      return window.player;
    }

    const rawPlayer = localStorage.getItem("player");
    if (rawPlayer) {
      try {
        const parsed = JSON.parse(rawPlayer);
        if (parsed && typeof parsed === "object") {
          return parsed;
        }
      } catch (_) {
        // Si no es JSON válido, se ignora y se usa respaldo
      }
    }

    return {};
  }

  function getIdentity() {
    const player = getStoredPlayer();
    return {
      playerId:
        player.id ||
        player.playerId ||
        player.google_id ||
        localStorage.getItem("playerId") ||
        null,
      username:
        player.username ||
        player.name ||
        localStorage.getItem("username") ||
        "Invitado"
    };
  }

  async function initCamera() {
    if (localStream) return localStream;

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: true
      });

      if (localVideo) {
        localVideo.muted = true;
        localVideo.playsInline = true;
        localVideo.srcObject = localStream;
      }

      if (remoteVideo) {
        remoteVideo.playsInline = true;
      }

      return localStream;
    } catch (err) {
      console.error("Error accediendo a cámara o micrófono:", err);
      setStatus("⚠️ Sin acceso a cámara o micrófono");
      throw err;
    }
  }

  function cleanupPeer() {
    pendingIceCandidates = [];

    if (peerConnection) {
      peerConnection.onicecandidate = null;
      peerConnection.ontrack = null;
      peerConnection.onconnectionstatechange = null;

      try {
        peerConnection.close();
      } catch (err) {
        console.warn("Error cerrando peerConnection:", err);
      }

      peerConnection = null;
    }

    if (remoteVideo && remoteVideo.srcObject) {
      const tracks = remoteVideo.srcObject.getTracks
        ? remoteVideo.srcObject.getTracks()
        : [];
      tracks.forEach((t) => t.stop());
      remoteVideo.srcObject = null;
    }
  }

  async function flushPendingIceCandidates() {
    if (!peerConnection || !peerConnection.remoteDescription) return;

    while (pendingIceCandidates.length > 0) {
      const candidate = pendingIceCandidates.shift();
      try {
        await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error("Error aplicando ICE en cola:", err);
      }
    }
  }

  function createPeer() {
    cleanupPeer();

    peerConnection = new RTCPeerConnection(rtcConfig);

    if (localStream) {
      localStream.getTracks().forEach((track) => {
        peerConnection.addTrack(track, localStream);
      });
    }

    peerConnection.ontrack = (event) => {
      if (remoteVideo && event.streams && event.streams[0]) {
        remoteVideo.playsInline = true;
        remoteVideo.srcObject = event.streams[0];
        setSearchingOverlay(false);
      }
    };

    peerConnection.onicecandidate = (event) => {
      if (!event.candidate || !currentRoom || !socket) return;

      socket.emit("signal", {
        room: currentRoom,
        candidate: event.candidate
      });
    };

    peerConnection.onconnectionstatechange = () => {
      if (!peerConnection) return;
      const state = peerConnection.connectionState;
      if (state === "failed" || state === "disconnected") {
        cleanupPeer();
        setSearchingOverlay(true, "Conexión interrumpida...");
        setStatus("⚡ Conexión interrumpida");
      }
    };

    return peerConnection;
  }

  async function startCall() {
    if (!currentRoom || !socket) return;

    await initCamera();
    const pc = createPeer();

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    socket.emit("signal", {
      room: currentRoom,
      type: "offer",
      sdp: offer
    });
  }

  async function handleOffer(offer, room) {
    if (!room || room !== currentRoom || !socket) return;

    await initCamera();
    const pc = createPeer();

    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    await flushPendingIceCandidates();

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    socket.emit("signal", {
      room: currentRoom,
      type: "answer",
      sdp: answer
    });
  }

  async function handleAnswer(answer, room) {
    if (!peerConnection || !room || room !== currentRoom) return;

    await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
    await flushPendingIceCandidates();
  }

  async function handleCandidate(candidate, room) {
    if (!candidate || !room || room !== currentRoom) return;

    if (!peerConnection || !peerConnection.remoteDescription) {
      pendingIceCandidates.push(candidate);
      return;
    }

    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (err) {
      console.error("Error agregando ICE candidate:", err);
    }
  }

  function findRandomPartner() {
    if (!socket) return;

    cleanupPeer();
    currentRoom = null;
    isSearching = true;
    setSearchingOverlay(true, "Buscando a alguien...");

    const identity = getIdentity();
    setStatus("🔎 Buscando pareja...");

    socket.emit("find-random-partner", identity);
  }

  function skipPartner() {
    if (!socket) return;

    cleanupPeer();
    currentRoom = null;
    isSearching = true;
    setSearchingOverlay(true, "Buscando otra persona...");

    const identity = getIdentity();
    setStatus("⏭️ Buscando otra pareja...");

    socket.emit("skip-partner", identity);
  }

  function leaveCall() {
    if (!socket) return;

    cleanupPeer();
    currentRoom = null;
    isSearching = false;
    setSearchingOverlay(true, "En espera...");

    setStatus("🟢 Conectado (libre)");
    socket.emit("leave-call");
  }

  if (socket) {
    socket.on("connect", () => {
      const identity = getIdentity();
      if (identity.playerId || identity.username) {
        socket.emit("register-player", identity);
      }
      if (!isSearching && !currentRoom) {
        setStatus("🟢 Conectado");
      }
    });

    socket.on("disconnect", () => {
      cleanupPeer();
      currentRoom = null;
      isSearching = false;
      setSearchingOverlay(true, "Reconectando...");
      setStatus("🔴 Desconectado");
    });

    socket.on("searching-partner", () => {
      isSearching = true;
      setSearchingOverlay(true, "Buscando a alguien...");
      setStatus("🔎 Buscando pareja...");
    });

    socket.on("matched", async (data = {}) => {
      cleanupPeer();
      currentRoom = data.room || null;
      window.room = currentRoom;
      isSearching = false;
      setSearchingOverlay(false);

      const peerName = data.peerUsername || "Usuario";
      setStatus(`🎥 En llamada con ${peerName}`);

      if (data.initiator) {
        await startCall();
      }
    });

    socket.on("partner-skipped", () => {
      cleanupPeer();
      currentRoom = null;
      window.room = null;
      isSearching = true;
      setSearchingOverlay(true, "Buscando a alguien...");
      setStatus("👋 La otra persona pasó. Buscando...");
    });

    socket.on("call-ended", () => {
      cleanupPeer();
      currentRoom = null;
      window.room = null;
      isSearching = false;
      setSearchingOverlay(true, "Llamada finalizada");
      setStatus("🟢 Conectado (libre)");
    });

    socket.on("signal", async (data = {}) => {
      try {
        if (data.type === "offer") {
          await handleOffer(data.sdp, data.room);
          return;
        }

        if (data.type === "answer") {
          await handleAnswer(data.sdp, data.room);
          return;
        }

        if (data.candidate) {
          await handleCandidate(data.candidate, data.room);
        }
      } catch (err) {
        console.error("Error en señalización:", err);
      }
    });
  } else {
    setStatus("⚠️ Error: Socket.IO no disponible");
  }

  window.videollamada = {
    initCamera,
    findRandomPartner,
    skipPartner,
    leaveCall,
    cleanupPeer,
    setSearchingOverlay,
    setSearchingText
  };
})();