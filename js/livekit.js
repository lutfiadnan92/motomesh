import { state } from "./state.js";
import {
  clearFloorForPeer,
  getFloorSnapshot,
  resetFloorState,
  updateRemoteAudioGating,
} from "./audio.js";
import { broadcastPayload, flushOfflineQueue } from "./broadcast.js";
import { stopPeerMaintenance } from "./maintenance.js";
import { handleIncomingData } from "./peers.js";
import { clearActiveSession } from "./session.js";
import {
  logRadio,
  renderPeersList,
  showToast,
  updateConnectionStatus,
} from "./ui.js";

const LIVEKIT_SDK_URL =
  "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.min.js";

let liveKitSdkPromise = null;

function loadLiveKitSdk() {
  if (window.LivekitClient) return Promise.resolve(window.LivekitClient);
  if (liveKitSdkPromise) return liveKitSdkPromise;

  liveKitSdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = LIVEKIT_SDK_URL;
    script.async = true;
    script.onload = () => {
      if (window.LivekitClient) {
        resolve(window.LivekitClient);
      } else {
        liveKitSdkPromise = null;
        reject(new Error("LiveKit SDK tidak tersedia."));
      }
    };
    script.onerror = () => {
      script.remove();
      liveKitSdkPromise = null;
      reject(new Error("LiveKit SDK gagal dimuat."));
    };
    document.head.appendChild(script);
  });

  return liveKitSdkPromise;
}

async function requestLiveKitToken(tokenUrl, roomCode) {
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      callsign: state.callsign,
      room: roomCode,
    }),
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error(
      "Endpoint token Netlify mengembalikan response yang tidak valid.",
    );
  }

  if (!response.ok) {
    throw new Error(data.error || `Endpoint token gagal (${response.status}).`);
  }

  if (!data.token || !data.serverUrl || !data.identity) {
    throw new Error("Response token LiveKit tidak lengkap.");
  }

  return data;
}

function publishLiveKitData(room, payload) {
  if (!room?.localParticipant) return;

  const envelope = {
    ...payload,
    sender: state.myId,
    callsign: state.callsign,
  };

  try {
    const data = new TextEncoder().encode(JSON.stringify(envelope));
    Promise.resolve(room.localParticipant.publishData(data)).catch((error) => {
      logRadio(
        `[LIVEKIT] Data gagal dikirim: ${error.message}`,
        "text-red-400",
      );
    });
  } catch (error) {
    logRadio(`[LIVEKIT] Data gagal dikirim: ${error.message}`, "text-red-400");
  }
}

function createLiveKitAdapter(room) {
  return {
    setTransmitting(active) {
      if (!room.localParticipant) return;

      try {
        Promise.resolve(
          room.localParticipant.setMicrophoneEnabled(active),
        ).catch((error) => {
          logRadio(
            `[LIVEKIT] Mikrofon gagal diubah: ${error.message}`,
            "text-red-400",
          );
          showToast("Mikrofon LiveKit gagal diubah.", "alert");
        });
      } catch (error) {
        logRadio(
          `[LIVEKIT] Mikrofon gagal diubah: ${error.message}`,
          "text-red-400",
        );
      }
    },
    send(peerId, payload) {
      publishLiveKitData(room, { ...payload, target: peerId });
    },
    broadcast(payload) {
      publishLiveKitData(room, payload);
    },
  };
}

function ensureLiveKitParticipant(participant) {
  const peerId = participant?.identity;

  if (!peerId || peerId === state.myId) return;

  const existing = state.connections.get(peerId);

  if (existing) {
    existing.callsign = participant.name || existing.callsign || peerId;
    existing.participant = participant;
  } else {
    state.connections.set(peerId, {
      isLiveKit: true,
      participant,
      callsign: participant.name || peerId,
      ping: 0,
      routeType: "LIVEKIT SFU",
      lastPong: Date.now(),
    });
  }

  renderPeersList();
}

function attachLiveKitAudio(track, participant) {
  ensureLiveKitParticipant(participant);

  const peerId = participant.identity;
  document.getElementById(`audio-${peerId}`)?.remove();

  const audioElement = track.attach();
  audioElement.id = `audio-${peerId}`;
  audioElement.autoplay = true;
  audioElement.playsInline = true;
  document.getElementById("remote-audio-container").appendChild(audioElement);

  if (typeof audioElement.setSinkId === "function" && state.outputDeviceId) {
    audioElement.setSinkId(state.outputDeviceId).catch(() => {});
  }

  updateRemoteAudioGating();
}

function removeLiveKitAudio(participant) {
  if (!participant?.identity) return;
  document.getElementById(`audio-${participant.identity}`)?.remove();
}

function handleLiveKitData(payload, participant) {
  try {
    const data = JSON.parse(new TextDecoder().decode(payload));

    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    if (data.target && data.target !== state.myId) return;

    const senderId = participant?.identity || data.sender;

    if (!senderId || senderId === state.myId) return;

    ensureLiveKitParticipant({
      identity: senderId,
      name: data.callsign || senderId,
    });
    handleIncomingData(senderId, { ...data, sender: senderId });
  } catch {
    logRadio("[LIVEKIT] Data tidak valid diabaikan.", "text-amber-400");
  }
}

function handleLiveKitParticipantDisconnected(participant) {
  const peerId = participant.identity;
  clearFloorForPeer(peerId);
  state.connections.delete(peerId);
  removeLiveKitAudio(participant);
  renderPeersList();
  updateRemoteAudioGating();
  logRadio(
    `[LIVEKIT] ${participant.name || peerId} meninggalkan room.`,
    "text-amber-400",
  );
}

function registerLiveKitEvents(room, sdk) {
  const { RoomEvent, Track } = sdk;

  room.on(RoomEvent.ParticipantConnected, (participant) => {
    ensureLiveKitParticipant(participant);
    broadcastPayload({
      type: "HELLO",
      callsign: state.callsign,
      peers: [],
      floor: getFloorSnapshot(),
    });
  });

  room.on(
    RoomEvent.ParticipantDisconnected,
    handleLiveKitParticipantDisconnected,
  );

  room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
    if (track.kind === Track.Kind.Audio) attachLiveKitAudio(track, participant);
  });

  room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
    removeLiveKitAudio(participant);
    updateRemoteAudioGating();
  });

  room.on(RoomEvent.DataReceived, handleLiveKitData);

  room.on(RoomEvent.Reconnecting, () => {
    if (!state.active) return;
    updateConnectionStatus("LiveKit reconnecting...", "bg-amber-400");
    logRadio("[LIVEKIT] Koneksi room sedang dipulihkan.", "text-amber-400");
  });

  room.on(RoomEvent.Reconnected, () => {
    if (!state.active) return;
    updateConnectionStatus("Online (LiveKit SFU)", "bg-emerald-500");
    room.remoteParticipants.forEach(ensureLiveKitParticipant);
    broadcastPayload({
      type: "HELLO",
      callsign: state.callsign,
      peers: [],
      floor: getFloorSnapshot(),
    });
  });

  room.on(RoomEvent.Disconnected, () => {
    if (!state.active || state.transport !== "livekit") return;

    leaveLiveKitSession();
    updateConnectionStatus("LiveKit terputus - mulai ulang", "bg-red-500");
    logRadio(
      "[LIVEKIT] Koneksi room terputus. Mulai ulang sesi.",
      "text-red-400",
    );
    showToast("Koneksi LiveKit terputus. Mulai ulang sesi.", "alert");
    window.dispatchEvent(new CustomEvent("konvoilink:session-ended"));
  });
}

export async function startLiveKitSession({ tokenUrl, roomCode }) {
  if (!state.active || state.transport !== "livekit") return false;

  updateConnectionStatus("Menyiapkan LiveKit...", "bg-amber-400");

  try {
    const sdk = await loadLiveKitSdk();
    const credentials = await requestLiveKitToken(tokenUrl, roomCode);
    const room = new sdk.Room();

    state.livekitRoom = room;
    state.myId = credentials.identity;
    state.connections.clear();
    state.savedPeers.clear();
    state.dials.clear();

    registerLiveKitEvents(room, sdk);
    await room.connect(credentials.serverUrl, credentials.token);

    state.livekit = createLiveKitAdapter(room);
    state.myId = room.localParticipant.identity;
    document.getElementById("my-peer-id").textContent = roomCode;
    document.getElementById("network-mode-badge").textContent = "LIVEKIT SFU";
    updateConnectionStatus("Online (LiveKit SFU)", "bg-emerald-500");
    logRadio(`[LIVEKIT] Bergabung di room ${roomCode}.`, "text-emerald-400");

    room.remoteParticipants.forEach(ensureLiveKitParticipant);
    broadcastPayload({
      type: "HELLO",
      callsign: state.callsign,
      peers: [],
      floor: getFloorSnapshot(),
    });
    flushOfflineQueue();
    return true;
  } catch (error) {
    leaveLiveKitSession();
    updateConnectionStatus("LiveKit gagal terhubung", "bg-red-500");
    logRadio(`[LIVEKIT] ${error.message}`, "text-red-400");
    showToast(`LiveKit gagal terhubung: ${error.message}`, "alert");
    return false;
  }
}

export function leaveLiveKitSession() {
  const room = state.livekitRoom;

  state.active = false;
  clearActiveSession();
  state.isTransmitting = false;
  state.isMicrophoneOpen = false;
  state.isVoiceActive = false;
  state.livekit = null;
  state.livekitRoom = null;
  state.myId = "";
  stopPeerMaintenance();
  resetFloorState();
  state.connections.clear();
  state.savedPeers.clear();
  state.dials.clear();
  document.getElementById("remote-audio-container")?.replaceChildren();
  renderPeersList();

  if (!room) return;

  try {
    Promise.resolve(room.localParticipant.setMicrophoneEnabled(false)).catch(
      () => {},
    );
    Promise.resolve(room.disconnect()).catch(() => {});
  } catch {}
}
