import { state } from "./state.js";
import { escapeHtml } from "./utils.js";

export function showToast(msg, type = "info") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  const colors = {
    info: "bg-asphalt-800 border-asphalt-700 text-white",
    alert: "bg-red-950/95 border-red-500 text-red-100 font-bold",
    success: "bg-emerald-950/95 border-emerald-500 text-emerald-100",
  };
  el.className = `${colors[type] || colors.info} border px-4 py-2.5 rounded-xl shadow-xl text-xs text-center transition-opacity duration-300`;
  el.textContent = msg;

  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

export function logRadio(text, colorClass = "text-gray-300") {
  const logEl = document.getElementById("radio-log");
  const time = new Date().toLocaleTimeString("id-ID", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const row = document.createElement("div");
  row.className = `${colorClass} leading-relaxed`;
  row.textContent = `[${time}] ${text}`;
  logEl.appendChild(row);
  logEl.scrollTop = logEl.scrollHeight;

  if (logEl.children.length > 50) {
    logEl.removeChild(logEl.firstChild);
  }
}

export function updateConnectionStatus(text, dotClass) {
  document.getElementById("connection-status-text").textContent = text;
  document.getElementById("status-dot").className =
    `w-3 h-3 rounded-full ${dotClass}`;
}

export function renderPeersList() {
  const contentEl = document.getElementById("peers-content");
  const activeListEl = document.getElementById("active-peers-list");
  const scrollListEl = document.getElementById("peers-scroll-list");
  const emptyEl = document.getElementById("empty-peers-msg");

  document.getElementById("peer-count").textContent = state.connections.size;

  const rows = Array.from(state.connections);

  state.savedPeers.forEach((peerId) => {
    if (!state.connections.has(peerId)) {
      const isConnecting = state.dials.get(peerId)?.connecting;

      rows.push([
        peerId,
        {
          callsign: peerId,
          ping: 0,
          routeType: isConnecting ? "MENGHUBUNGKAN" : "MENUNGGU",
        },
      ]);
    }
  });

  if (rows.length === 0) {
    contentEl.hidden = true;
    emptyEl.hidden = false;
    activeListEl.innerHTML = "";
    scrollListEl.innerHTML = "";
    return;
  }

  contentEl.hidden = false;
  emptyEl.hidden = true;
  activeListEl.innerHTML = "";
  scrollListEl.innerHTML = "";
  const avatarColors = [
    "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
    "bg-pink-500/20 text-pink-300 border-pink-400/40",
    "bg-sky-500/20 text-sky-300 border-sky-400/40",
    "bg-amber-500/20 text-amber-300 border-amber-400/40",
  ];

  const rowsWithStatus = rows.map(([peerId, info], index) => ({
    peerId,
    info,
    index,
    isTalking: !!info.isTalking || peerId === state.floorHolderId,
  }));
  const activeCount = rowsWithStatus.filter((row) => row.isTalking).length;
  const otherCount = rowsWithStatus.length - activeCount;

  activeListEl.classList.toggle("max-w-[50%]", otherCount > 0);
  activeListEl.hidden = activeCount === 0;
  scrollListEl.hidden = otherCount === 0;

  rowsWithStatus.forEach(({ peerId, info, index, isTalking }) => {
    const isWaiting = info.routeType === "MENUNGGU";
    const isConnecting = info.routeType === "MENGHUBUNGKAN";
    const callsign = info.callsign || peerId;
    const initials = callsign.trim().slice(0, 2).toUpperCase() || "?";
    const avatarColor = avatarColors[index % avatarColors.length];
    let signalColor = "bg-emerald-400";
    let statusColor = "text-emerald-400";
    let statusText = info.isLiveKit ? "SFU" : `${info.ping} ms`;

    if (isWaiting) {
      signalColor = "bg-gray-500";
      statusColor = "text-gray-500";
      statusText = "MENUNGGU";
    } else if (isConnecting) {
      signalColor = "bg-blue-400";
      statusColor = "text-blue-400";
      statusText = "MENGHUBUNGKAN";
    } else if (info.ping > 250) {
      signalColor = "bg-red-400";
      statusColor = "text-red-400";
    } else if (info.ping > 110) {
      signalColor = "bg-amber-400";
      statusColor = "text-amber-400";
    } else if (info.routeType === "TURN RELAY") {
      statusText = "TURN";
      statusColor = "text-amber-400";
    }

    if (isTalking) {
      signalColor = "bg-brand-orange";
      statusColor = "text-brand-orange";
      statusText = "BICARA";
    }

    const item = document.createElement("div");

    item.className = `relative flex w-28 shrink-0 snap-start min-h-[112px] flex-col items-center justify-center gap-2 rounded-2xl border bg-asphalt-950 px-2 py-3 text-center ${isTalking ? "border-brand-orange" : "border-asphalt-800"}`;
    item.innerHTML = `
      <button
        type="button"
        data-remove-peer="${escapeHtml(peerId)}"
        title="Hapus dari daftar"
        aria-label="Hapus ${escapeHtml(peerId)}"
        class="absolute top-1 right-1 w-6 h-6 rounded-lg text-xs font-bold text-gray-500 hover:text-red-400 hover:bg-red-500/15 active:scale-95 transition ${state.transport === "livekit" ? "hidden" : ""}"
      >x</button>
      <div class="w-12 h-12 rounded-full border ${avatarColor} flex items-center justify-center text-sm font-extrabold">
        ${escapeHtml(initials)}
      </div>
      <div class="max-w-full truncate text-xs font-bold uppercase text-white" title="${escapeHtml(callsign)}">
        ${escapeHtml(callsign)}
      </div>
      <div class="flex h-4 items-end gap-0.5" aria-hidden="true">
        <span class="w-1 h-1.5 rounded-full ${signalColor}"></span>
        <span class="w-1 h-2.5 rounded-full ${signalColor}"></span>
        <span class="w-1 h-3.5 rounded-full ${signalColor}"></span>
        <span class="w-1 h-4 rounded-full ${signalColor}"></span>
      </div>
      <div class="text-[9px] font-mono ${statusColor}">${escapeHtml(statusText)}</div>
    `;
    (isTalking ? activeListEl : scrollListEl).appendChild(item);
  });
}
