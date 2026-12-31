/**
 * storage.js
 * Modul penyimpanan hybrid:
 * 1. GitHub Contents JSON API (GET + sha, PUT base64 + sha, penanganan 409 Conflict)
 * 2. Fallback LocalStorage ('ws_data') & file statis './data/warungstock.json'
 */

import { getGitHubConfig, isGitHubConfigured } from "./config.js";
import { defaultData, normalizePayload } from "./state.js";

const LOCAL_DATA_KEY = "ws_data";
const LOCAL_SHA_KEY = "ws_gh_sha";

let currentSha = localStorage.getItem(LOCAL_SHA_KEY) || null;
let saveInFlight = false;
let queuedSave = null;

export const syncStatus = {
  mode: "local", // "loading" | "saving" | "github" | "local" | "conflict" | "error"
  label: "Mode Lokal",
  detail: "Data tersimpan di browser ini",
  sha: currentSha,
  lastSync: null
};

const listeners = new Set();

export function onSyncChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setSyncStatus(patch) {
  Object.assign(syncStatus, patch);
  listeners.forEach((fn) => {
    try {
      fn({ ...syncStatus });
    } catch {
      // Abaikan error listener
    }
  });
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const binary = atob(String(b64 || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function buildApiUrl(cfg) {
  const encodedPath = cfg.path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}`;
}

function setSha(sha) {
  currentSha = sha || null;
  syncStatus.sha = currentSha;
  if (currentSha) {
    localStorage.setItem(LOCAL_SHA_KEY, currentSha);
  } else {
    localStorage.removeItem(LOCAL_SHA_KEY);
  }
}

export function clearCachedSha() {
  setSha(null);
}

// --- LocalStorage Fallback ---
export function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_DATA_KEY);
    if (!raw) return null;
    return normalizePayload(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveLocal(data) {
  const clean = normalizePayload(data);
  localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(clean));
  return clean;
}

// --- Static JSON Loader (data/warungstock.json) ---
export async function loadStaticJSON() {
  try {
    const res = await fetch(`./data/warungstock.json?t=${Date.now()}`, {
      cache: "no-store"
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = await res.json();
    return { ok: true, data: normalizePayload(parsed) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// --- GitHub Contents API: GET ---
export async function loadFromGitHub(cfg = getGitHubConfig()) {
  if (!isGitHubConfigured(cfg)) {
    setSyncStatus({
      mode: "local",
      label: "Mode Lokal",
      detail: "Konfigurasi GitHub belum lengkap"
    });
    return { ok: false, error: "Konfigurasi GitHub (Owner, Repo, Branch, Path, PAT) belum lengkap." };
  }

  if (!navigator.onLine) {
    setSyncStatus({
      mode: "local",
      label: "Mode Lokal (Offline)",
      detail: "Sedang offline — menggunakan data browser"
    });
    return { ok: false, offline: true, error: "Perangkat sedang offline." };
  }

  setSyncStatus({
    mode: "loading",
    label: "Memuat...",
    detail: `Mengambil ${cfg.path} dari GitHub`
  });

  try {
    const url = `${buildApiUrl(cfg)}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`;
    const res = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${cfg.token}`
      },
      cache: "no-store"
    });

    if (res.status === 404) {
      setSha(null);
      setSyncStatus({
        mode: "github",
        label: "GitHub (File Baru)",
        detail: `${cfg.path} belum ada di repo, siap dibuat saat simpan`
      });
      return { ok: false, notFound: true, status: 404, error: `File ${cfg.path} belum ada di repository.` };
    }

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const msg =
        res.status === 401
          ? "Token GitHub (PAT) tidak valid atau kedaluwarsa (401)."
          : res.status === 403
            ? "Akses ditolak (403). Pastikan PAT punya izin Contents: Read and write."
            : body.message || `Gagal memuat dari GitHub (HTTP ${res.status}).`;
      throw new Error(msg);
    }

    const payload = await res.json();
    const decoded = base64ToUtf8(payload.content || "");
    const parsed = normalizePayload(JSON.parse(decoded));

    setSha(payload.sha || null);
    saveLocal(parsed);

    const now = new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });

    setSyncStatus({
      mode: "github",
      label: "Tersimpan di GitHub",
      detail: `Sinkron dengan ${cfg.owner}/${cfg.repo} (${now})`,
      lastSync: now
    });

    return { ok: true, data: parsed, sha: currentSha };
  } catch (err) {
    setSyncStatus({
      mode: "error",
      label: "Gagal Sync",
      detail: err.message || "Gagal terhubung ke GitHub"
    });
    return { ok: false, error: err.message || "Gagal memuat dari GitHub." };
  }
}

// --- GitHub Contents API: PUT ---
export async function saveToGitHub(data, commitMessage = "Update stok WarungStock") {
  const clean = saveLocal(data);
  const cfg = getGitHubConfig();

  if (!isGitHubConfigured(cfg)) {
    setSyncStatus({
      mode: "local",
      label: "Mode Lokal",
      detail: "Tersimpan di browser (GitHub belum diatur)"
    });
    return { ok: true, localOnly: true };
  }

  if (!navigator.onLine) {
    setSyncStatus({
      mode: "local",
      label: "Mode Lokal (Offline)",
      detail: "Tersimpan di browser — push ke GitHub saat online"
    });
    return { ok: false, offline: true, localSaved: true, error: "Offline — data tersimpan sementara di browser." };
  }

  // Antrekan penyimpanan jika ada PUT lain yang sedang berlangsung
  if (saveInFlight) {
    queuedSave = { data: clean, commitMessage };
    return { ok: true, queued: true };
  }

  saveInFlight = true;
  setSyncStatus({
    mode: "saving",
    label: "Menyimpan...",
    detail: `Mengirim perubahan ke ${cfg.path}`
  });

  try {
    // Jika belum memiliki sha, cek metadata file dulu (agar tidak gagal saat file sudah ada)
    if (!currentSha) {
      const probe = await fetch(
        `${buildApiUrl(cfg)}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${cfg.token}`
          },
          cache: "no-store"
        }
      );
      if (probe.ok) {
        const meta = await probe.json();
        setSha(meta.sha || null);
      } else if (probe.status === 404) {
        setSha(null);
      }
    }

    const prettyJSON = JSON.stringify(clean, null, 2) + "\n";
    const body = {
      message: commitMessage,
      content: utf8ToBase64(prettyJSON),
      branch: cfg.branch
    };
    if (currentSha) {
      body.sha = currentSha;
    }

    const res = await fetch(buildApiUrl(cfg), {
      method: "PUT",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    if (res.status === 409) {
      const conflictMsg =
        "Konflik versi (409 Conflict): file di GitHub telah berubah dari perangkat lain. Muat ulang data terbaru dari GitHub sebelum menyimpan lagi.";
      setSyncStatus({
        mode: "conflict",
        label: "Konflik 409",
        detail: conflictMsg
      });
      return { ok: false, status: 409, conflict: true, error: conflictMsg };
    }

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg =
        res.status === 401
          ? "Token GitHub (PAT) tidak valid (401)."
          : res.status === 403
            ? "Izin ditolak (403). Pastikan PAT memiliki akses Contents: Read and write."
            : errBody.message || `Gagal menyimpan ke GitHub (HTTP ${res.status}).`;
      throw new Error(msg);
    }

    const result = await res.json();
    setSha(result.content && result.content.sha ? result.content.sha : currentSha);

    const now = new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });

    setSyncStatus({
      mode: "github",
      label: "Tersimpan di GitHub",
      detail: `Commit terakhir pukul ${now}`,
      lastSync: now
    });

    return { ok: true, sha: currentSha };
  } catch (err) {
    setSyncStatus({
      mode: "error",
      label: "Gagal Sync",
      detail: err.message || "Gagal menyimpan ke GitHub (tersimpan lokal)"
    });
    return { ok: false, localSaved: true, error: err.message || "Gagal menyimpan ke GitHub." };
  } finally {
    saveInFlight = false;
    if (queuedSave) {
      const next = queuedSave;
      queuedSave = null;
      saveToGitHub(next.data, next.commitMessage);
    }
  }
}

// --- Boot Loader Hybrid ---
export async function loadInitialData() {
  const cfg = getGitHubConfig();

  if (isGitHubConfigured(cfg)) {
    const ghRes = await loadFromGitHub(cfg);
    if (ghRes.ok) {
      return { source: "github", data: ghRes.data };
    }
    // Fallback jika offline atau file belum dibuat
    const local = loadLocal();
    if (local) {
      return { source: "local-fallback", data: local, error: ghRes.error };
    }
    const stat = await loadStaticJSON();
    const fallbackData = stat.ok ? stat.data : structuredClone(defaultData);
    saveLocal(fallbackData);
    return { source: "static-fallback", data: fallbackData, error: ghRes.error };
  }

  // Mode Lokal: pakai localStorage dulu; jika belum ada, seed dari ./data/warungstock.json
  const local = loadLocal();
  if (local) {
    setSyncStatus({
      mode: "local",
      label: "Mode Lokal",
      detail: "Data tersimpan di browser ini"
    });
    return { source: "local", data: local };
  }

  const stat = await loadStaticJSON();
  const seeded = stat.ok ? stat.data : structuredClone(defaultData);
  saveLocal(seeded);
  setSyncStatus({
    mode: "local",
    label: "Mode Lokal",
    detail: stat.ok ? "Dimuat dari data/warungstock.json (lokal)" : "Menggunakan data contoh lokal"
  });
  return { source: "local-seed", data: seeded };
}

export function setLocalModeStatus() {
  setSyncStatus({
    mode: "local",
    label: "Mode Lokal",
    detail: "Token dihapus — data tersimpan di browser ini"
  });
}
