import { state } from "./state.js";
import { generateShortId } from "./utils.js";
import { konvoiLinkApp } from "./app.js";
import {
  applyAudioOutput,
  refreshAudioOutputs,
  scheduleAudioDeviceRefresh,
  setTransmissionState,
  setMicrophoneOpen,
  setForcedTransmission,
} from "./audio.js";
import { resumeSession } from "./lifecycle.js";
import { activateSandboxMeshFallback } from "./local-mesh.js";
import { removePeer } from "./peers.js";
import { requestScreenWakeLock } from "./wakelock.js";

document.addEventListener("alpine:init", () => {
  Alpine.data("konvoiLinkApp", konvoiLinkApp);
});

window.addEventListener("DOMContentLoaded", async () => {
  document.getElementById("peers-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-peer]");

    if (button) removePeer(button.dataset.removePeer);
  });

  const outputSelect = document.getElementById("audio-output-select");

  if (outputSelect) {
    outputSelect.addEventListener("change", (event) =>
      applyAudioOutput(event.target.value),
    );
    await refreshAudioOutputs();
  }

  navigator.mediaDevices?.addEventListener?.(
    "devicechange",
    scheduleAudioDeviceRefresh,
  );

  await resumeSession();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.active) {
    requestScreenWakeLock();
    scheduleAudioDeviceRefresh();
  }
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason;

  if (
    reason &&
    (reason.name === "SecurityError" || String(reason).includes("WebSocket"))
  ) {
    event.preventDefault();
    if (state.active)
      activateSandboxMeshFallback(state.myId || generateShortId());
  }
});

window.addEventListener("keydown", (e) => {
  if (!state.active || e.code !== "Space" || e.repeat) return;
  if (document.activeElement.matches("input, select")) return;

  e.preventDefault();
  if (state.speechMode === "voice") {
    if (state.latchMode) setMicrophoneOpen(!state.isMicrophoneOpen);
    else setForcedTransmission(true);
    return;
  }
  setTransmissionState(state.latchMode ? !state.isTransmitting : true);
});

window.addEventListener("keyup", (e) => {
  if (!state.active || e.code !== "Space" || state.latchMode) return;
  if (document.activeElement.matches("input, select")) return;

  e.preventDefault();
  if (state.speechMode === "voice") setForcedTransmission(false);
  else setTransmissionState(false);
});
