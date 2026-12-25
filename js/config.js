export const SESSION_KEY = "konvoilink_active_session";
export const MAX_CALLSIGN_LENGTH = 16;
export const DEFAULT_BITRATE = 14000;
export const PEER_ID_PATTERN = /^MT-[A-HJ-NP-Z2-9]{4}$/;
export const MAX_TOTAL_RIDERS = 22;
export const MAX_ACTIVE_PEERS = MAX_TOTAL_RIDERS - 1;
export const MAX_SHARED_PEERS = MAX_ACTIVE_PEERS;
export const HEARTBEAT_INTERVAL_MS = 2500;
export const PEER_TIMEOUT_MS = 12000;
export const AUDIO_DEVICE_POLL_MS = 7000;
export const FLOOR_CONTROL_ENABLED = true;
export const FLOOR_LEASE_TIMEOUT_MS = 10000;
export const FLOOR_RENEW_INTERVAL_MS = 3000;
export const OPUS_PACKET_TIME_MS = 60;
export const VOICE_ACTIVITY_MONITOR_INTERVAL_MS = 50;
export const VOICE_ACTIVITY_FFT_SIZE = 2048;
export const VOICE_ACTIVITY_PRESETS = {
  sensitive: {
    minimumOpenLevelDb: -55,
    noiseMarginDb: 8,
    minimumSpeechBandRatio: 0.35,
    hangoverMs: 600,
  },
  normal: {
    minimumOpenLevelDb: -48,
    noiseMarginDb: 12,
    minimumSpeechBandRatio: 0.45,
    hangoverMs: 800,
  },
  wind: {
    minimumOpenLevelDb: -42,
    noiseMarginDb: 18,
    minimumSpeechBandRatio: 0.55,
    hangoverMs: 1000,
  },
};
export const RECONNECT_TICK_MS = 2000;
export const RECONNECT_BACKOFF_MS = [3000, 6000, 12000, 30000];
export const DIAL_TIMEOUT_MS = 25000;
export const SAME_ID_RETRY_MS = [2000, 4000, 8000, 8000];
export const SIGNALING_OPEN_TIMEOUT_MS = 10000;
export const LARGER_ID_GRACE_MS = 5000;
export const MIC_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
  sampleRate: 16000,
};
