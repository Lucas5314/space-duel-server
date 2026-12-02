// matchmaking.js
// Emparejamiento aleatorio masivo de sockets libres validando playerId y estado activo.

function createMatchmaking(io, options = {}) {
  const {
    allowSamePlayerId = false, // pon true solo si pruebas dos pestañas con el mismo playerId
    onPairCreated = null,
    onPairReleased = null
  } = options;

  const waitingQueue = []; // socket.id de usuarios libres esperando pareja
  const waitingSet = new Set(); // evita duplicados en cola
  const activePartner = new Map(); // socketId -> peerSocketId
  const activeRoom = new Map(); // socketId -> roomName

  function cleanText(value, maxLen = 24) {
    if (value === undefined || value === null) return null;
    const str = String(value).trim();
    if (!str) return null;
    return str.slice(0, maxLen);
  }

  function applyIdentity(socket, payload = {}) {
    const playerId = cleanText(payload.playerId, 64);
    const username = cleanText(payload.username, 24);

    if (playerId) socket.data.playerId = playerId;
    if (username) socket.data.username = username;
    if (!socket.data.username) socket.data.username = "Invitado";
  }

  function removeFromQueue(socketId) {
    if (!waitingSet.has(socketId)) return;
    waitingSet.delete(socketId);
    const idx = waitingQueue.indexOf(socketId);
    if (idx !== -1) waitingQueue.splice(idx, 1);
  }

  function enqueueFreeSocket(socket) {
    if (!socket || !socket.connected) return false;
    if (activePartner.has(socket.id)) return false;

    if (!waitingSet.has(socket.id)) {
      waitingSet.add(socket.id);
      waitingQueue.push(socket.id);
    }

    socket.emit("searching-partner");
    return true;
  }

  function getValidFreeSocket(excludeSocketId, excludePlayerId) {
    const candidates = [];

    // Recorrer de atrás hacia adelante para limpiar sockets muertos/ocupados sin alterar índices
    for (let i = waitingQueue.length - 1; i >= 0; i--) {
      const candidateId = waitingQueue[i];
      const peerSocket = io.sockets.sockets.get(candidateId);

      if (!peerSocket || !peerSocket.connected || activePartner.has(candidateId)) {
        waitingSet.delete(candidateId);
        waitingQueue.splice(i, 1);
        continue;
      }

      if (candidateId === excludeSocketId) continue;

      if (
        !allowSamePlayerId &&
        excludePlayerId &&
        peerSocket.data.playerId &&
        String(peerSocket.data.playerId) === String(excludePlayerId)
      ) {
        continue;
      }

      candidates.push(peerSocket);
    }

    if (candidates.length === 0) return null;

    const randomIndex = Math.floor(Math.random() * candidates.length);
    return candidates[randomIndex];
  }

  function pairSockets(socketA, socketB) {
    removeFromQueue(socketA.id);
    removeFromQueue(socketB.id);

    const room = `call_${socketA.id}_${socketB.id}_${Date.now()}`;

    activePartner.set(socketA.id, socketB.id);
    activePartner.set(socketB.id, socketA.id);

    activeRoom.set(socketA.id, room);
    activeRoom.set(socketB.id, room);

    socketA.join(room);
    socketB.join(room);

    socketA.emit("matched", {
      room,
      initiator: true,
      peerPlayerId: socketB.data.playerId || null,
      peerUsername: socketB.data.username || "Invitado"
    });

    socketB.emit("matched", {
      room,
      initiator: false,
      peerPlayerId: socketA.data.playerId || null,
      peerUsername: socketA.data.username || "Invitado"
    });

    if (typeof onPairCreated === "function") {
      onPairCreated({
        room,
        socketAId: socketA.id,
        socketBId: socketB.id,
        playerAId: socketA.data.playerId || null,
        playerBId: socketB.data.playerId || null
      });
    }
  }

  function releasePair(socketId, notifyPeerEvent = null) {
    const peerId = activePartner.get(socketId);
    const room = activeRoom.get(socketId);

    const sock = io.sockets.sockets.get(socketId);
    if (sock && room) sock.leave(room);

    activeRoom.delete(socketId);
    activePartner.delete(socketId);

    if (peerId) {
      activeRoom.delete(peerId);
      activePartner.delete(peerId);

      const peerSock = io.sockets.sockets.get(peerId);
      if (peerSock) {
        if (room) peerSock.leave(room);
        if (notifyPeerEvent) {
          peerSock.emit(notifyPeerEvent, {
            fromPlayerId: sock?.data?.playerId || null
          });
        }
      }
    }

    if (typeof onPairReleased === "function" && (peerId || room)) {
      onPairReleased({
        room: room || null,
        socketId,
        peerId: peerId || null
      });
    }
  }

  function searchForPartner(socket, payload = {}) {
    if (!socket || !socket.connected) return;

    applyIdentity(socket, payload);

    // Si ya estaba en llamada activa, liberar pareja anterior antes de buscar
    if (activePartner.has(socket.id)) {
      releasePair(socket.id, "partner-skipped");
    }

    const peer = getValidFreeSocket(socket.id, socket.data.playerId);
    if (peer) {
      pairSockets(socket, peer);
    } else {
      enqueueFreeSocket(socket);
    }
  }

  function registerSocket(socket) {
    if (!socket.data.playerId) socket.data.playerId = null;
    if (!socket.data.username) socket.data.username = "Invitado";

    socket.on("register-player", (payload = {}) => {
      applyIdentity(socket, payload);
    });

    socket.on("find-random-partner", (payload = {}) => {
      searchForPartner(socket, payload);
    });

    socket.on("skip-partner", () => {
      removeFromQueue(socket.id);
      releasePair(socket.id, "partner-skipped");
      searchForPartner(socket);
    });

    socket.on("leave-call", () => {
      removeFromQueue(socket.id);
      releasePair(socket.id, "partner-skipped");
      socket.emit("call-ended");
    });

    socket.on("disconnect", () => {
      removeFromQueue(socket.id);
      releasePair(socket.id, "partner-skipped");
    });
  }

  function getPeerId(socketId) {
    return activePartner.get(socketId) || null;
  }

  function getRoom(socketId) {
    return activeRoom.get(socketId) || null;
  }

  function isSamePair(socketAId, socketBId) {
    return activePartner.get(socketAId) === socketBId;
  }

  function getStats() {
    return {
      waiting: waitingQueue.length,
      activePairs: Math.floor(activePartner.size / 2)
    };
  }

  return {
    registerSocket,
    searchForPartner,
    releasePair,
    removeFromQueue,
    getPeerId,
    getRoom,
    isSamePair,
    getStats
  };
}

module.exports = { createMatchmaking };