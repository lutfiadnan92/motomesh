import {
  HEARTBEAT_INTERVAL_MS,
  PEER_TIMEOUT_MS,
  RECONNECT_TICK_MS,
} from "./config.js";
import { state } from "./state.js";
import { sendToPeer } from "./broadcast.js";
import {
  closePeerConnections,
  dialPeer,
  getDial,
  scheduleRetry,
  hasPeerCapacity,
} from "./peers.js";
import { logRadio, renderPeersList } from "./ui.js";
import { expireStaleFloor } from "./audio.js";

function checkHeartbeat() {
  const now = Date.now();
  const timedOut = [];

  if (expireStaleFloor()) renderPeersList();

  state.connections.forEach((info, peerId) => {
    if (state.transport === "livekit") return;

    sendToPeer(peerId, info, { type: "PING", ts: now });

    if (now - info.lastPong > PEER_TIMEOUT_MS) timedOut.push(peerId);
  });

  timedOut.forEach((peerId) => {
    const name = state.connections.get(peerId).callsign;

    logRadio(
      `[TIMEOUT] Sinyal ${name} hilang. Mencoba menyambung ulang...`,
      "text-red-400",
    );
    closePeerConnections(peerId);
    scheduleRetry(peerId);
  });

  if (timedOut.length > 0) renderPeersList();
}

export function reconnectMissingPeers() {
  const signalingReady = state.sandboxMode || state.peer?.open;

  if (!state.active || !signalingReady) return;

  const now = Date.now();

  state.savedPeers.forEach((peerId) => {
    if (
      !hasPeerCapacity() ||
      state.connections.has(peerId) ||
      now < getDial(peerId).nextAt
    )
      return;

    dialPeer(peerId);
  });
}

export function startPeerMaintenance() {
  stopPeerMaintenance();
  state.heartbeatTimer = setInterval(checkHeartbeat, HEARTBEAT_INTERVAL_MS);
  state.reconnectTimer = setInterval(reconnectMissingPeers, RECONNECT_TICK_MS);
}

export function stopPeerMaintenance() {
  clearInterval(state.heartbeatTimer);
  clearInterval(state.reconnectTimer);
  state.heartbeatTimer = null;
  state.reconnectTimer = null;
}
