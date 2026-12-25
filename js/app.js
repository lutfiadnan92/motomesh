import { DEFAULT_BITRATE } from "./config.js";
import { state } from "./state.js";
import { generateShortId } from "./utils.js";
import { getSavedSession, saveActiveSession } from "./session.js";
import { showToast } from "./ui.js";
import {
  initAudioPipeline,
  playToneBeep,
  setTransmissionState,
  setMicrophoneOpen,
  setForcedTransmission,
  applySpeechModeChange,
} from "./audio.js";
import { requestScreenWakeLock } from "./wakelock.js";
import { initPeerNetwork } from "./signaling.js";
import { startPeerMaintenance } from "./maintenance.js";
import { connectToRider } from "./peers.js";
import { sendTacticalBeacon } from "./flash-signal.js";
import { leaveCommunicationSession } from "./lifecycle.js";
import { startLiveKitSession } from "./livekit.js";

export function konvoiLinkApp() {
  return {
    setupOpen: !getSavedSession(),
    leaveModalOpen: false,
    customTurnOpen: false,
    callsignInput: localStorage.getItem("konvoilink_callsign") || "",
    connectionMode:
      getSavedSession()?.transport === "livekit" ? "livekit" : "peerjs",
    livekitRoomCode:
      getSavedSession()?.livekitRoomCode ||
      localStorage.getItem("konvoilink_livekit_room") ||
      "",
    livekitTokenUrl:
      getSavedSession()?.livekitTokenUrl ||
      localStorage.getItem("konvoilink_livekit_token_url") ||
      "",
    bitrateInput: String(getSavedSession()?.bitrate || DEFAULT_BITRATE),
    turnUrl: localStorage.getItem("konvoilink_turn_url") || "",
    turnUser: localStorage.getItem("konvoilink_turn_user") || "",
    turnPass: localStorage.getItem("konvoilink_turn_pass") || "",
    targetPeerId: "",
    windFilterEnabled: getSavedSession()?.windFilterEnabled ?? true,
    latchMode: getSavedSession()?.latchMode ?? true,
    speechMode:
      getSavedSession()?.transport === "livekit" ||
      getSavedSession()?.speechMode === "floor"
        ? "floor"
        : "voice",
    voiceSensitivity: ["sensitive", "normal", "wind"].includes(
      getSavedSession()?.voiceSensitivity,
    )
      ? getSavedSession().voiceSensitivity
      : "wind",
    isMicrophoneOpen: false,
    isTransmitting: false,

    init() {
      delete document.documentElement.dataset.session;

      this.$watch("windFilterEnabled", (value) => {
        state.windFilterEnabled = value;
        if (state.filterNode)
          state.filterNode.frequency.value = value ? 300 : 20;
        saveActiveSession();
      });

      this.$watch("latchMode", (value) => {
        state.latchMode = value;
        setTransmissionState(false);
        saveActiveSession();
      });

      this.$watch("speechMode", (value) => {
        if (state.transport === "livekit" && value !== "floor") {
          this.speechMode = "floor";
          return;
        }

        applySpeechModeChange(value);
        saveActiveSession();
      });

      window.addEventListener("konvoilink:session-ended", () => {
        this.setupOpen = true;
        this.leaveModalOpen = false;
      });

      this.$watch("voiceSensitivity", (value) => {
        state.voiceSensitivity = value;
        saveActiveSession();
      });
    },

    async startSystem() {
      if (state.active) return;

      const nameInput = this.callsignInput.trim().toUpperCase();

      if (!nameInput) {
        this.callsignInput = "";

        showToast(
          "Callsign / Nama Rider wajib diisi sebelum mengaktifkan radio.",
          "alert",
        );
        document.getElementById("rider-name-input")?.focus();
        return;
      }

      const isLiveKit = this.connectionMode === "livekit";
      const roomCode = String(this.livekitRoomCode || "")
        .trim()
        .toUpperCase();
      const tokenUrl = String(this.livekitTokenUrl || "").trim();

      if (isLiveKit && !/^[A-Z0-9_-]{12,32}$/.test(roomCode)) {
        showToast(
          "Kode rombongan LiveKit harus 12 sampai 32 karakter.",
          "alert",
        );
        document.getElementById("livekit-room-input")?.focus();
        return;
      }

      if (isLiveKit && !tokenUrl) {
        showToast("URL endpoint token Netlify wajib diisi.", "alert");
        document.getElementById("livekit-token-url-input")?.focus();
        return;
      }

      state.callsign = nameInput;
      this.callsignInput = state.callsign;
      state.transport = isLiveKit ? "livekit" : "peerjs";
      if (isLiveKit) {
        this.speechMode = "floor";
        state.speechMode = "floor";
      }
      state.livekitRoomCode = roomCode;
      state.livekitTokenUrl = tokenUrl;
      document.getElementById("my-callsign").textContent = state.callsign;

      try {
        localStorage.setItem("konvoilink_callsign", state.callsign);
        if (isLiveKit) {
          localStorage.setItem("konvoilink_livekit_room", roomCode);
          localStorage.setItem("konvoilink_livekit_token_url", tokenUrl);
        }
      } catch (e) {}

      state.bitrate = parseInt(this.bitrateInput, 10);
      state.myId = generateShortId();
      state.active = true;
      saveActiveSession();

      document.getElementById("network-mode-badge").textContent = isLiveKit
        ? "LIVEKIT SFU"
        : `${state.bitrate / 1000}K FEC`;
      this.setupOpen = false;

      await requestScreenWakeLock();

      if (isLiveKit) {
        const started = await startLiveKitSession({ tokenUrl, roomCode });
        if (!started) {
          state.active = false;
          this.setupOpen = true;
        } else {
          startPeerMaintenance();
        }
        return;
      }

      await initAudioPipeline();

      if (!state.active) return;

      initPeerNetwork(state.myId);
      startPeerMaintenance();
      playToneBeep(1046, 0.1);
    },

    async copyId() {
      const isLiveKit = state.transport === "livekit";
      const value = isLiveKit ? state.livekitRoomCode : state.myId;

      if (!value) return;

      try {
        await navigator.clipboard.writeText(value);
      } catch {
        const input = Object.assign(document.createElement("input"), {
          value,
        });
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        input.remove();
      }

      showToast(
        isLiveKit
          ? `Kode rombongan ${value} disalin!`
          : `ID ${value} disalin! Kirim ke teman touring.`,
        "success",
      );
    },

    reloadPage() {
      window.location.reload();
    },

    connectPeer() {
      if (state.transport === "livekit") {
        showToast(
          "Gunakan kode rombongan yang sama untuk bergabung di LiveKit.",
        );
        return;
      }

      connectToRider(this.targetPeerId);
      this.targetPeerId = "";
    },

    toggleWindFilter() {
      this.windFilterEnabled = !this.windFilterEnabled;
    },

    setMode(latch) {
      this.latchMode = latch;
    },

    pressPtt() {
      if (this.speechMode === "voice") {
        if (this.latchMode) setMicrophoneOpen(!state.isMicrophoneOpen);
        else setForcedTransmission(true);
        return;
      }

      setTransmissionState(this.latchMode ? !state.isTransmitting : true);
    },

    releasePtt() {
      if (this.speechMode === "voice") {
        if (!this.latchMode) setForcedTransmission(false);
        return;
      }

      if (!this.latchMode && state.isTransmitting) setTransmissionState(false);
    },

    sendBeacon(code, message) {
      sendTacticalBeacon(code, message);
    },

    confirmLeave() {
      this.leaveModalOpen = false;
      leaveCommunicationSession();
      this.setupOpen = true;
    },
  };
}
