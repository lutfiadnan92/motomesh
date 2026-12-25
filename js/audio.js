import { state } from "./state.js";
import { broadcastPayload } from "./broadcast.js";
import { logRadio, showToast } from "./ui.js";
import {
  MIC_CONSTRAINTS,
  AUDIO_DEVICE_POLL_MS,
  FLOOR_CONTROL_ENABLED,
  FLOOR_LEASE_TIMEOUT_MS,
  FLOOR_RENEW_INTERVAL_MS,
  OPUS_PACKET_TIME_MS,
  VOICE_ACTIVITY_MONITOR_INTERVAL_MS,
  VOICE_ACTIVITY_FFT_SIZE,
  VOICE_ACTIVITY_PRESETS,
} from "./config.js";

export function playToneBeep(freq = 880, duration = 0.08, type = "sine") {
  if (!state.audioCtx) return;

  try {
    if (state.audioCtx.state === "suspended") state.audioCtx.resume();

    const osc = state.audioCtx.createOscillator();
    const gain = state.audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, state.audioCtx.currentTime);
    gain.gain.setValueAtTime(0.08, state.audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      state.audioCtx.currentTime + duration,
    );
    osc.connect(gain);
    gain.connect(state.audioCtx.destination);
    osc.start();
    osc.stop(state.audioCtx.currentTime + duration);
  } catch (e) {}
}

export function optimizeOpusSDP(sdp, maxBitrate) {
  return sdp.replace(/a=fmtp:111 (.*)/g, (match, params) => {
    const cleaned = params
      .replace(/\b(?:ptime|minptime)=\d+;?/g, "")
      .replace(/;$/, "");
    return `a=fmtp:111 ${cleaned};useinbandfec=1;usedtx=1;maxaveragebitrate=${maxBitrate};stereo=0;cbr=0;ptime=${OPUS_PACKET_TIME_MS};minptime=${OPUS_PACKET_TIME_MS}`;
  });
}

export async function refreshAudioOutputs() {
  const select = document.getElementById("audio-output-select");

  if (!select || !navigator.mediaDevices?.enumerateDevices) return;

  const previous = state.outputDeviceId;

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((device) => device.kind === "audiooutput");
    select.replaceChildren(new Option("Otomatis (perangkat sistem)", ""));

    outputs.forEach((device, index) => {
      select.add(
        new Option(device.label || `Speaker ${index + 1}`, device.deviceId),
      );
    });

    const stillAvailable =
      !previous || outputs.some((device) => device.deviceId === previous);

    if (!stillAvailable) {
      state.outputDeviceId = "";
      localStorage.removeItem("konvoilink_output_device");
    }

    select.value = state.outputDeviceId;

    await applyAudioOutput(state.outputDeviceId, false);
  } catch (error) {
    document.getElementById("audio-output-status").textContent =
      "Daftar perangkat audio tidak dapat dibaca oleh browser ini.";
  }
}

export async function applyAudioOutput(deviceId = "", notify = true) {
  state.outputDeviceId = deviceId;

  try {
    if (deviceId) localStorage.setItem("konvoilink_output_device", deviceId);
    else localStorage.removeItem("konvoilink_output_device");
  } catch (e) {}

  const status = document.getElementById("audio-output-status");
  const audioElements = document.querySelectorAll(
    "#remote-audio-container audio",
  );
  let mediaSupported = true;

  for (const audio of audioElements) {
    if (typeof audio.setSinkId === "function") {
      try {
        await audio.setSinkId(deviceId);
      } catch (e) {}
    } else if (deviceId) {
      mediaSupported = false;
    }
  }

  let contextSupported = true;

  if (state.audioCtx) {
    if (typeof state.audioCtx.setSinkId === "function") {
      try {
        await state.audioCtx.setSinkId(deviceId);
      } catch (e) {
        contextSupported = false;
      }
    } else if (deviceId) {
      contextSupported = false;
    }
  }

  if (status) {
    if (!deviceId) {
      status.textContent =
        "Otomatis mengikuti keluaran audio sistem. Headset Bluetooth/kabel akan dipakai saat dipilih oleh sistem operasi.";
    } else if (mediaSupported && contextSupported) {
      status.textContent =
        "Keluaran audio diarahkan ke perangkat yang dipilih.";
    } else {
      status.textContent =
        "Browser membatasi pemilihan output manual. Gunakan mode Otomatis agar mengikuti headset dari sistem.";
    }
  }

  if (notify) {
    showToast(
      deviceId
        ? "Keluaran audio diperbarui."
        : "Keluaran audio mengikuti perangkat sistem.",
      "success",
    );
  }
}

async function getAudioDeviceSignature() {
  const devices = await navigator.mediaDevices.enumerateDevices();

  return devices
    .filter((d) => d.kind === "audioinput" || d.kind === "audiooutput")
    .map((d) => `${d.kind}:${d.deviceId}`)
    .sort()
    .join("|");
}

export function startAudioDeviceWatch() {
  stopAudioDeviceWatch();

  state.deviceWatchTimer = setInterval(async () => {
    if (!state.active || !navigator.mediaDevices?.enumerateDevices) return;

    try {
      const signature = await getAudioDeviceSignature();

      if (signature === state.deviceSignature) return;

      const isFirstCheck = !state.deviceSignature;
      state.deviceSignature = signature;

      if (isFirstCheck) return;

      scheduleAudioDeviceRefresh();
    } catch (e) {}
  }, AUDIO_DEVICE_POLL_MS);
}

export function stopAudioDeviceWatch() {
  if (!state.deviceWatchTimer) return;

  clearInterval(state.deviceWatchTimer);
  state.deviceWatchTimer = null;
}

export async function initAudioPipeline() {
  try {
    state.rawStream = await navigator.mediaDevices.getUserMedia({
      audio: MIC_CONSTRAINTS,
      video: false,
    });
  } catch (err) {
    logRadio(
      "[WARN] Mikrofon tidak tersedia, menggunakan audio virtual.",
      "text-amber-400",
    );

    const dummyCtx = new (window.AudioContext || window.webkitAudioContext)();
    state.rawStream = dummyCtx.createMediaStreamDestination().stream;
  }

  if (!state.active) {
    state.rawStream.getTracks().forEach((track) => track.stop());
    state.rawStream = null;
    return;
  }

  state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  await applyAudioOutput(state.outputDeviceId, false);

  state.sourceNode = state.audioCtx.createMediaStreamSource(state.rawStream);
  state.filterNode = state.audioCtx.createBiquadFilter();
  state.filterNode.type = "highpass";
  state.filterNode.frequency.value = state.windFilterEnabled ? 300 : 20;

  const compressor = state.audioCtx.createDynamicsCompressor();
  compressor.threshold.value = -24;
  compressor.knee.value = 30;
  compressor.ratio.value = 12;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  state.gainNode = state.audioCtx.createGain();
  state.gainNode.gain.value = 0;
  state.voiceActivityAnalyserNode = state.audioCtx.createAnalyser();
  state.voiceActivityAnalyserNode.fftSize = VOICE_ACTIVITY_FFT_SIZE;

  const destination = state.audioCtx.createMediaStreamDestination();
  state.sourceNode.connect(state.filterNode);
  state.filterNode.connect(compressor);
  compressor.connect(state.gainNode);
  compressor.connect(state.voiceActivityAnalyserNode);
  state.gainNode.connect(destination);
  state.processedStream = destination.stream;
  startAudioDeviceWatch();
  setTransmissionState(false);
}

export async function refreshAudioInput({ notify = true } = {}) {
  if (
    !state.active ||
    !state.audioCtx ||
    !state.filterNode ||
    state.inputRefreshInFlight
  ) {
    return;
  }

  state.inputRefreshInFlight = true;

  try {
    const oldStream = state.rawStream;
    const oldTrack = oldStream?.getAudioTracks?.()[0] || null;
    const oldSettings = oldTrack?.getSettings?.() || {};
    const oldDeviceId = oldSettings.deviceId || "";
    const oldLabel = (oldTrack?.label || "").toLowerCase();

    const newStream = await navigator.mediaDevices.getUserMedia({
      audio: MIC_CONSTRAINTS,
      video: false,
    });

    if (!state.active) {
      newStream.getTracks().forEach((t) => t.stop());
      return;
    }

    const newTrack = newStream.getAudioTracks()[0];
    const newSettings = newTrack?.getSettings?.() || {};
    const newDeviceId = newSettings.deviceId || "";
    const newLabel = (newTrack?.label || "").toLowerCase();

    if (
      oldTrack &&
      newDeviceId &&
      oldDeviceId &&
      newDeviceId === oldDeviceId &&
      newLabel === oldLabel
    ) {
      newStream.getTracks().forEach((t) => t.stop());
      return;
    }

    try {
      state.sourceNode?.disconnect();
    } catch (e) {}

    state.sourceNode = state.audioCtx.createMediaStreamSource(newStream);
    state.sourceNode.connect(state.filterNode);
    state.rawStream = newStream;

    newStream.getAudioTracks().forEach((track) => {
      track.enabled =
        !!state.isTransmitting ||
        (state.speechMode === "voice" && state.isMicrophoneOpen);
    });

    oldStream?.getTracks?.().forEach((track) => {
      try {
        track.stop();
      } catch (e) {}
    });

    if (notify) {
      const isBt =
        /bluetooth|headset|hands-free|hfp|a2dp|earbud|airpod|buds/i.test(
          newLabel,
        );
      showToast(
        isBt
          ? "Mikrofon beralih ke headset Bluetooth."
          : "Mikrofon diperbarui mengikuti perangkat sistem.",
        "success",
      );
      logRadio(
        `[AUDIO] Input diganti → ${newTrack?.label || "perangkat sistem"}`,
        "text-sky-400",
      );
    }
  } catch (err) {
    logRadio(
      `[WARN] Gagal memperbarui mikrofon: ${err?.message || err}`,
      "text-amber-400",
    );
  } finally {
    state.inputRefreshInFlight = false;
  }
}

export function scheduleAudioDeviceRefresh() {
  if (state.inputRefreshTimer) clearTimeout(state.inputRefreshTimer);

  state.inputRefreshTimer = setTimeout(async () => {
    state.inputRefreshTimer = null;
    await refreshAudioOutputs();
    await refreshAudioInput({ notify: true });
  }, 400);
}

let lastFloorDenyNotifyAt = 0;

function floorIsStale(now = Date.now()) {
  return (
    !state.floorHolderId || now - state.floorSeenAt > FLOOR_LEASE_TIMEOUT_MS
  );
}

function stopFloorRenewTimer() {
  if (!state.floorTimer) return;

  clearInterval(state.floorTimer);
  state.floorTimer = null;
}

function startFloorRenewTimer() {
  stopFloorRenewTimer();
  state.floorTimer = setInterval(() => {
    if (state.floorHolderId !== state.myId || !state.isTransmitting) {
      stopFloorRenewTimer();
      return;
    }
    state.floorSeenAt = Date.now();
    broadcastPayload({
      type: "FLOOR_CLAIM",
      holder: state.myId,
      acquiredAt: state.floorAcquiredAt,
      renew: true,
    });
  }, FLOOR_RENEW_INTERVAL_MS);
}

function setFloorHolder(holderId, acquiredAt = Date.now()) {
  state.floorHolderId = holderId;
  state.floorAcquiredAt = acquiredAt;
  state.floorSeenAt = Date.now();
  updateRemoteAudioGating();
}

function clearFloorHolder() {
  state.floorHolderId = "";
  state.floorAcquiredAt = 0;
  state.floorSeenAt = 0;
  stopFloorRenewTimer();
  updateRemoteAudioGating();
}

export function resetFloorState() {
  clearFloorHolder();
}

export function expireStaleFloor() {
  if (FLOOR_CONTROL_ENABLED && state.floorHolderId && floorIsStale()) {
    const holder = state.floorHolderId;
    clearFloorHolder();

    return holder;
  }

  return "";
}

export function clearFloorForPeer(peerId) {
  if (state.floorHolderId && state.floorHolderId === peerId) {
    clearFloorHolder();
  }
}

function releaseFloor() {
  if (state.floorHolderId !== state.myId) return;

  broadcastPayload({ type: "FLOOR_RELEASE", holder: state.myId });
  clearFloorHolder();
}

function floorNameFor(peerId) {
  return state.connections.get(peerId)?.callsign || peerId;
}

function denyFloorAccess() {
  const holderName = floorNameFor(state.floorHolderId);
  state.isTransmitting = false;
  window.dispatchEvent(new CustomEvent("ptt-change", { detail: false }));

  if (state.transport === "livekit") {
    state.livekit?.setTransmitting(false);
  } else {
    if (state.gainNode && state.audioCtx) {
      state.gainNode.gain.setTargetAtTime(0, state.audioCtx.currentTime, 0.01);
    }

    state.rawStream
      ?.getAudioTracks()
      .forEach((track) => (track.enabled = false));
  }

  playToneBeep(440, 0.07, "square");
  setTimeout(() => playToneBeep(440, 0.07, "square"), 120);

  const now = Date.now();

  if (now - lastFloorDenyNotifyAt > 2000) {
    lastFloorDenyNotifyAt = now;
    showToast(`${holderName} sedang bicara. Tunggu giliran.`);
    logRadio(
      `[FLOOR] ${holderName} sedang mengudara, mic Anda ditahan.`,
      "text-amber-400",
    );
  }
}

function tryAcquireFloor() {
  if (!FLOOR_CONTROL_ENABLED || state.speechMode !== "floor") return true;

  expireStaleFloor();

  if (state.floorHolderId === state.myId && state.myId) {
    state.floorSeenAt = Date.now();
    return true;
  }

  if (state.floorHolderId) {
    denyFloorAccess();
    return false;
  }

  const acquiredAt = Date.now();
  setFloorHolder(state.myId, acquiredAt);
  broadcastPayload({ type: "FLOOR_CLAIM", holder: state.myId, acquiredAt });
  startFloorRenewTimer();

  return true;
}

function claimWins(challengerId, challengerAt, incumbentId, incumbentAt) {
  if (challengerAt !== incumbentAt) {
    return challengerAt < incumbentAt;
  }

  return challengerId < incumbentId;
}

export function handleFloorMessage(remoteId, data) {
  if (!FLOOR_CONTROL_ENABLED || state.speechMode !== "floor" || !data) return;

  if (data.type === "FLOOR_RELEASE") {
    if (data.holder === remoteId) clearFloorForPeer(remoteId);
    return;
  }

  if (data.type !== "FLOOR_CLAIM" || data.holder !== remoteId) {
    return;
  }

  const acquiredAt = Number.isFinite(data.acquiredAt)
    ? data.acquiredAt
    : Date.now();
  expireStaleFloor();

  if (!state.floorHolderId) {
    setFloorHolder(remoteId, acquiredAt);
    return;
  }

  if (state.floorHolderId === remoteId) {
    state.floorSeenAt = Date.now();
    return;
  }

  if (state.floorHolderId === state.myId && state.isTransmitting) {
    if (claimWins(remoteId, acquiredAt, state.myId, state.floorAcquiredAt)) {
      setTransmissionState(false, { floorYield: true });
      setFloorHolder(remoteId, acquiredAt);
      logRadio(
        `[FLOOR] ${floorNameFor(remoteId)} lebih dulu bicara, mic Anda dilepas.`,
        "text-amber-400",
      );
      showToast(`${floorNameFor(remoteId)} sedang bicara.`);
    } else {
      state.floorSeenAt = Date.now();
      broadcastPayload({
        type: "FLOOR_CLAIM",
        holder: state.myId,
        acquiredAt: state.floorAcquiredAt,
      });
    }

    return;
  }
}

export function adoptFloorSnapshot(snapshot) {
  if (
    !FLOOR_CONTROL_ENABLED ||
    state.speechMode !== "floor" ||
    !snapshot?.holderId ||
    state.floorHolderId
  ) {
    return;
  }

  setFloorHolder(snapshot.holderId, snapshot.acquiredAt || Date.now());
}

export function getFloorSnapshot() {
  return state.floorHolderId
    ? { holderId: state.floorHolderId, acquiredAt: state.floorAcquiredAt }
    : null;
}

export function updateRemoteAudioGating() {
  if (document.getElementById("remote-audio-container") == null) {
    return;
  }

  const useFloorGating = FLOOR_CONTROL_ENABLED && state.speechMode === "floor";
  const holder = useFloorGating && !floorIsStale() ? state.floorHolderId : "";
  state.connections.forEach((info, peerId) => {
    const el = document.getElementById(`audio-${peerId}`);

    if (!el) return;

    const audible = useFloorGating
      ? holder
        ? peerId === holder
        : !!info.isTalking
      : !!info.isTalking;
    el.muted = !audible;

    if (audible && el.paused && el.srcObject) {
      el.play().catch(() => {
        logRadio(
          "[AUDIO] Ketuk layar untuk mengaktifkan suara masuk.",
          "text-amber-400",
        );
      });
    }
  });
}

export function setTransmissionState(active, { floorYield = false } = {}) {
  if (state.transport === "livekit" && !state.livekit) return false;

  if (state.speechMode === "voice") {
    if (active) return setForcedTransmission(true);
    setForcedTransmission(false);
    setMicrophoneOpen(false);
    return true;
  }

  if (active && FLOOR_CONTROL_ENABLED && !tryAcquireFloor()) return false;

  applyTransmissionHardware(active);

  if (active) {
    if (state.floorHolderId === state.myId) startFloorRenewTimer();
    playToneBeep(920, 0.06);
  } else if (floorYield) {
    stopFloorRenewTimer();
    if (state.floorHolderId === state.myId) clearFloorHolder();
  } else {
    releaseFloor();
  }

  return true;
}

function applyTransmissionHardware(active) {
  const wasTransmitting = state.isTransmitting;
  state.isTransmitting = active;

  if (state.transport === "livekit") {
    state.livekit?.setTransmitting(active);
  } else {
    if (state.audioCtx && state.audioCtx.state === "suspended") {
      state.audioCtx.resume();
    }

    if (active) {
      if (state.gainNode && state.audioCtx) {
        state.gainNode.gain.setTargetAtTime(
          1.2,
          state.audioCtx.currentTime,
          0.01,
        );
      }
      state.rawStream
        ?.getAudioTracks()
        .forEach((track) => (track.enabled = true));
      state.processedStream
        ?.getAudioTracks()
        .forEach((track) => (track.enabled = true));
    } else {
      if (state.gainNode && state.audioCtx) {
        state.gainNode.gain.setTargetAtTime(
          0,
          state.audioCtx.currentTime,
          0.01,
        );
      }
      const keepMonitoring =
        state.speechMode === "voice" && state.isMicrophoneOpen;
      state.rawStream
        ?.getAudioTracks()
        .forEach((track) => (track.enabled = keepMonitoring));
    }
  }

  if (wasTransmitting !== active) {
    window.dispatchEvent(new CustomEvent("ptt-change", { detail: active }));
    broadcastPayload({ type: "PTT_STATE", talking: active });
    updateRemoteAudioGating();
  }

  return true;
}

export function setForcedTransmission(active) {
  state.isForcedTransmitting = active;

  if (state.speechMode === "floor") return setTransmissionState(active);

  const wasTransmitting = state.isTransmitting;
  const shouldTransmit =
    active || (state.isMicrophoneOpen && state.isVoiceActive);
  const result = applyTransmissionHardware(shouldTransmit);

  if (active && !wasTransmitting && state.isTransmitting) {
    playToneBeep(920, 0.06);
  }

  return result;
}

export function setMicrophoneOpen(open) {
  if (state.speechMode === "floor") return setTransmissionState(open);

  state.isMicrophoneOpen = open;
  window.dispatchEvent(new CustomEvent("mic-open-change", { detail: open }));

  if (open) {
    if (state.audioCtx && state.audioCtx.state === "suspended") {
      state.audioCtx.resume();
    }
    state.rawStream
      ?.getAudioTracks()
      .forEach((track) => (track.enabled = true));
    state.processedStream
      ?.getAudioTracks()
      .forEach((track) => (track.enabled = true));
    startVoiceActivityMonitor();
    playToneBeep(740, 0.05);
  } else {
    stopVoiceActivityMonitor();
    state.isVoiceActive = false;
    applyTransmissionHardware(state.isForcedTransmitting);
    updateVoiceActivityMeter();
  }

  return true;
}

export function applySpeechModeChange(mode) {
  const nextMode =
    state.transport === "livekit" || mode === "floor" ? "floor" : "voice";
  state.speechMode = nextMode;
  stopVoiceActivityMonitor();
  state.isVoiceActive = false;
  state.isForcedTransmitting = false;
  state.isMicrophoneOpen = false;
  window.dispatchEvent(new CustomEvent("mic-open-change", { detail: false }));
  clearFloorHolder();
  applyTransmissionHardware(false);
  updateVoiceActivityMeter();
}

export function startVoiceActivityMonitor() {
  stopVoiceActivityMonitor();

  if (!state.voiceActivityAnalyserNode) return;

  state.voiceActivityMonitorTimer = setInterval(
    updateVoiceActivityGate,
    VOICE_ACTIVITY_MONITOR_INTERVAL_MS,
  );
  updateVoiceActivityGate();
}

export function stopVoiceActivityMonitor() {
  if (!state.voiceActivityMonitorTimer) return;

  clearInterval(state.voiceActivityMonitorTimer);
  state.voiceActivityMonitorTimer = null;
}

function measureVoiceActivityLevel() {
  const analyserNode = state.voiceActivityAnalyserNode;

  if (!analyserNode || !state.audioCtx) return null;

  let levelDb = -90;

  if (typeof analyserNode.getFloatTimeDomainData === "function") {
    const samples = new Float32Array(analyserNode.fftSize);
    analyserNode.getFloatTimeDomainData(samples);
    let sumOfSquares = 0;

    for (const sample of samples) sumOfSquares += sample * sample;

    const rms = Math.sqrt(sumOfSquares / samples.length);

    if (rms > 0) levelDb = Math.max(-90, 20 * Math.log10(rms));
  }

  let speechBandRatio = 0;

  if (typeof analyserNode.getFloatFrequencyData === "function") {
    const frequencyDb = new Float32Array(analyserNode.frequencyBinCount);
    analyserNode.getFloatFrequencyData(frequencyDb);
    const binWidthHz = state.audioCtx.sampleRate / analyserNode.fftSize;
    let speechBandPower = 0;
    let totalPower = 0;

    for (let binIndex = 0; binIndex < frequencyDb.length; binIndex += 1) {
      const frequencyHz = binIndex * binWidthHz;

      if (frequencyHz < 50 || frequencyHz > 8000) continue;

      const amplitude = 10 ** (frequencyDb[binIndex] / 20);
      const power = amplitude * amplitude;
      totalPower += power;

      if (frequencyHz >= 300 && frequencyHz <= 3400) {
        speechBandPower += power;
      }
    }

    if (totalPower > 0) speechBandRatio = speechBandPower / totalPower;
  }

  return { levelDb, speechBandRatio };
}

function updateVoiceActivityGate() {
  if (state.speechMode !== "voice" || !state.isMicrophoneOpen) return;

  const measured = measureVoiceActivityLevel();

  if (!measured) return;

  const preset =
    VOICE_ACTIVITY_PRESETS[state.voiceSensitivity] ||
    VOICE_ACTIVITY_PRESETS.wind;
  const now = Date.now();
  const smoothing = measured.levelDb > state.voiceActivityLevelDb ? 0.7 : 0.2;
  state.voiceActivityLevelDb +=
    (measured.levelDb - state.voiceActivityLevelDb) * smoothing;
  const openThresholdDb = Math.max(
    preset.minimumOpenLevelDb,
    state.voiceActivityNoiseFloorDb + preset.noiseMarginDb,
  );
  const isSpeechHeard =
    measured.levelDb >= openThresholdDb &&
    measured.speechBandRatio >= preset.minimumSpeechBandRatio;

  if (isSpeechHeard) {
    state.voiceLastDetectedAt = now;
  } else if (!state.isVoiceActive) {
    const adaptationRate =
      measured.levelDb < state.voiceActivityNoiseFloorDb ? 0.2 : 0.02;
    state.voiceActivityNoiseFloorDb +=
      (measured.levelDb - state.voiceActivityNoiseFloorDb) * adaptationRate;
  }

  const shouldBeActive =
    state.voiceLastDetectedAt > 0 &&
    now - state.voiceLastDetectedAt <= preset.hangoverMs;

  if (shouldBeActive !== state.isVoiceActive) {
    state.isVoiceActive = shouldBeActive;
    applyTransmissionHardware(state.isForcedTransmitting || shouldBeActive);
  }

  updateVoiceActivityMeter();
}

function updateVoiceActivityMeter() {
  const meterElement = document.getElementById("audio-db-meter");

  if (!meterElement) return;

  if (!state.isMicrophoneOpen) {
    meterElement.textContent = "MIC: STANDBY";
    meterElement.style.color = "";
    return;
  }

  const roundedLevelDb = Math.round(state.voiceActivityLevelDb);
  meterElement.textContent = state.isVoiceActive
    ? `SUARA DIDENGAR: ${roundedLevelDb} dB`
    : `MIC TERBUKA: ${roundedLevelDb} dB`;
  meterElement.style.color = state.isVoiceActive ? "#fb923c" : "#34d399";
}
