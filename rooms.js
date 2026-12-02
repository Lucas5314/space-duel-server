// rooms.js
// Reenvía señales WebRTC y mensajes únicamente entre la pareja activa de una sala.

function createRoomsHandler(io, matchmaking) {
  function registerSocket(socket) {
    socket.on("signal", (payload = {}) => {
      const peerId = matchmaking.getPeerId(socket.id);
      const activeRoom = matchmaking.getRoom(socket.id);

      if (!peerId || !activeRoom) return;

      // Si el cliente envía room, debe coincidir con su sala activa
      if (payload.room && payload.room !== activeRoom) return;

      const peerSocket = io.sockets.sockets.get(peerId);
      if (!peerSocket || !peerSocket.connected) return;

      // Validar que ambos sigan emparejados entre sí
      if (!matchmaking.isSamePair(socket.id, peerId)) return;

      const outgoing = {
        room: activeRoom,
        fromSocketId: socket.id,
        fromPlayerId: socket.data.playerId || null
      };

      if (payload.type === "offer" || payload.type === "answer") {
        if (!payload.sdp) return;
        outgoing.type = payload.type;
        outgoing.sdp = payload.sdp;
      } else if (payload.candidate) {
        outgoing.candidate = payload.candidate;
      } else {
        return;
      }

      peerSocket.emit("signal", outgoing);
    });

    socket.on("chat-message", (payload = {}) => {
      const peerId = matchmaking.getPeerId(socket.id);
      const activeRoom = matchmaking.getRoom(socket.id);
      if (!peerId || !activeRoom) return;

      const rawText = typeof payload === "string" ? payload : payload.message;
      if (typeof rawText !== "string") return;

      const text = rawText.trim().slice(0, 500);
      if (!text) return;

      const peerSocket = io.sockets.sockets.get(peerId);
      if (!peerSocket || !peerSocket.connected) return;

      peerSocket.emit("chat-message", {
        room: activeRoom,
        message: text,
        fromPlayerId: socket.data.playerId || null,
        fromUsername: socket.data.username || "Invitado",
        timestamp: Date.now()
      });
    });
  }

  return {
    registerSocket
  };
}

module.exports = { createRoomsHandler };