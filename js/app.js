/**
 * app.js
 * Entry point (ES Module) WarungStock:
 * - Splash screen sinematik
 * - Event delegation untuk semua aksi tab & tombol
 * - Sliding pill bottom navigation
 * - Floating toast (#msg) dengan progress bar 2.8 detik
 * - Smooth expand <details> & hybrid GitHub/Local sync
 */

import {
  clearGitHubToken,
  getThemePref,
  isGitHubConfigured,
  saveGitHubConfig,
  saveThemePref
} from "./config.js";
import {
  addItem,
  cancelOrder,
  exportStatePayload,
  getStats,
  orderItem,
  receiveItem,
  resetToDefault,
  sellItem,
  setData,
  state
} from "./state.js";
import {
  clearCachedSha,
  loadFromGitHub,
  loadInitialData,
  onSyncChange,
  saveToGitHub,
  setLocalModeStatus,
  syncStatus
} from "./storage.js";
import { $, copyText, exportSalesCSV, generateWhatsAppText, haptic, qty } from "./utils.js";
import { mountView, renderStockBoxes } from "./views.js";

let toastTimer = null;
let renderSeq = 0;

// =========================================================
// TEMA (Auto / Light / Dark)
// =========================================================
function applyTheme(pref = getThemePref()) {
  const root = document.documentElement;
  if (pref === "dark" || pref === "light") {
    root.setAttribute("data-theme", pref);
  } else {
    root.removeAttribute("data-theme");
  }

  const toggleBtn = $("theme-toggle");
  if (toggleBtn) {
    const isDarkNow =
      pref === "dark" ||
      (pref === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    toggleBtn.textContent = isDarkNow ? "☀️" : "🌙";
    toggleBtn.title = isDarkNow ? "Beralih ke mode terang" : "Beralih ke mode gelap";
  }
}

// =========================================================
// FLOATING TOAST (#msg) — Slide-in bounce + 2.8s progress bar
// =========================================================
function showToast(text, tone = "info") {
  const box = $("msg");
  if (!box) return;

  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  box.className = `toast-box tone-${tone}`;
  box.innerHTML = `
    <span class="toast-text">${text}</span>
    <span class="toast-bar"></span>
  `;

  // Force reflow agar animasi bounce & progress bar ter-restart mulus
  void box.offsetWidth;
  box.classList.add("show");

  toastTimer = setTimeout(() => {
    box.classList.remove("show");
  }, 2800);
}

// =========================================================
// HEADER SYNC BADGE
// =========================================================
function renderSyncBadge(status = syncStatus) {
  const badge = $("sync-badge");
  if (!badge) return;

  badge.className = `sync-badge mode-${status.mode}`;
  if (status.mode === "loading" || status.mode === "saving") {
    badge.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${status.label}</span>`;
  } else if (status.mode === "github") {
    badge.innerHTML = `<span class="check-icon" aria-hidden="true">✓</span><span>GitHub</span>`;
  } else if (status.mode === "conflict") {
    badge.innerHTML = `<span aria-hidden="true">!</span><span>Konflik 409</span>`;
  } else if (status.mode === "error") {
    badge.innerHTML = `<span aria-hidden="true">!</span><span>Gagal Sync</span>`;
  } else {
    badge.innerHTML = `<span class="dot-local" aria-hidden="true"></span><span>Lokal</span>`;
  }
  badge.title = status.detail || status.label;
}

// =========================================================
// BOTTOM NAV SLIDING PILL & BADGES
// =========================================================
function updateNavBadges() {
  const stats = getStats();
  const belanjaBadge = document.querySelector('[data-tab="belanja"] .nav-dot');
  const masukBadge = document.querySelector('[data-tab="masuk"] .nav-dot');

  if (belanjaBadge) {
    belanjaBadge.textContent = stats.perluBeli > 0 ? String(stats.perluBeli) : "";
    belanjaBadge.classList.toggle("visible", stats.perluBeli > 0);
  }
  if (masukBadge) {
    masukBadge.textContent = stats.dipesan > 0 ? String(stats.dipesan) : "";
    masukBadge.classList.toggle("visible", stats.dipesan > 0);
  }
}

function positionNavPill() {
  const nav = document.querySelector(".bottom-nav");
  const pill = nav?.querySelector(".nav-pill");
  const activeBtn = nav?.querySelector(`.nav-btn[data-tab="${state.tab}"]`);
  if (!nav || !pill || !activeBtn) return;

  const navRect = nav.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  const offsetX = btnRect.left - navRect.left;

  pill.style.width = `${btnRect.width}px`;
  pill.style.transform = `translate3d(${offsetX}px, 0, 0)`;
  pill.classList.add("ready");
}

function renderNav() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const active = btn.dataset.tab === state.tab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-current", active ? "page" : "false");
  });
  updateNavBadges();
  requestAnimationFrame(positionNavPill);
}

// =========================================================
// SMOOTH <details> EXPAND (Tambah Barang Baru)
// =========================================================
function bindSmoothDetails() {
  const details = $("add-details");
  if (!details) return;
  const summary = details.querySelector("summary");
  const body = details.querySelector(".details-body");
  if (!summary || !body) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return;

  summary.addEventListener("click", (e) => {
    e.preventDefault();

    if (details.open) {
      const startH = body.scrollHeight;
      body.style.maxHeight = `${startH}px`;
      body.style.opacity = "1";
      requestAnimationFrame(() => {
        body.style.maxHeight = "0px";
        body.style.opacity = "0";
      });
      body.addEventListener(
        "transitionend",
        () => {
          details.open = false;
          body.style.maxHeight = "";
          body.style.opacity = "";
        },
        { once: true }
      );
    } else {
      details.open = true;
      const targetH = body.scrollHeight;
      body.style.maxHeight = "0px";
      body.style.opacity = "0";
      requestAnimationFrame(() => {
        body.style.maxHeight = `${targetH}px`;
        body.style.opacity = "1";
      });
      body.addEventListener(
        "transitionend",
        () => {
          body.style.maxHeight = "none";
        },
        { once: true }
      );
    }
  });
}

// =========================================================
// RENDER VIEW WITH SLIDE-UP TRANSITION (LOAD FROM ./pages/*.html)
// =========================================================
async function render(animate = true) {
  const view = $("view");
  if (!view) return;

  const seq = ++renderSeq;
  const targetTab = state.tab;
  await mountView(targetTab, view);
  if (seq !== renderSeq) return; // Abaikan render lama jika user pindah tab cepat

  renderNav();

  if (animate) {
    view.classList.remove("view-enter");
    void view.offsetWidth;
    view.classList.add("view-enter");
  }

  if (targetTab === "stok") {
    bindSmoothDetails();
  }
}

async function goTab(tabName) {
  if (!tabName) return;
  const changed = state.tab !== tabName;
  state.tab = tabName;
  await render(changed);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// =========================================================
// SYNC HELPER AFTER MUTATION
// =========================================================
async function persistAndSync(commitMsg) {
  const res = await saveToGitHub(exportStatePayload(), commitMsg);
  if (res.conflict) {
    showToast("Konflik 409! Buka tab Atur untuk muat ulang data terbaru.", "warn");
    if (state.tab === "pengaturan") render(false);
  } else if (!res.ok && res.error && !res.offline) {
    showToast(`Tersimpan lokal (${res.error})`, "warn");
  }
}

function readGitHubForm() {
  return {
    owner: $("gh-owner")?.value.trim() || "",
    repo: $("gh-repo")?.value.trim() || "",
    branch: $("gh-branch")?.value.trim() || "main",
    path: $("gh-path")?.value.trim() || "data/warungstock.json",
    token: $("gh-token")?.value.trim() || ""
  };
}

// =========================================================
// EVENT DELEGATION
// =========================================================
function bindEvents() {
  // Bottom Nav klik
  document.querySelector(".bottom-nav")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-btn");
    if (!btn) return;
    haptic(6);
    goTab(btn.dataset.tab);
  });

  // Sync Badge di Header -> ke tab Pengaturan
  $("sync-badge")?.addEventListener("click", () => {
    haptic(6);
    goTab("pengaturan");
  });

  // Theme toggle cepat di Header
  $("theme-toggle")?.addEventListener("click", () => {
    const cur = getThemePref();
    const isDarkNow =
      cur === "dark" ||
      (cur === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const next = isDarkNow ? "light" : "dark";
    saveThemePref(next);
    applyTheme(next);
    haptic(6);
    if (state.tab === "pengaturan") render(false);
  });

  // Event delegation di dalam #view
  const view = $("view");

  // Pencarian real-time di tab stok (update #list saja agar keyboard HP tidak tutup!)
  view.addEventListener("input", (e) => {
    if (e.target.id === "q") {
      state.search = e.target.value;
      const list = $("list");
      if (list) list.innerHTML = renderStockBoxes();
    }
  });

  // Submit form Tambah Barang Baru
  view.addEventListener("submit", async (e) => {
    if (e.target.id === "add-form") {
      e.preventDefault();
      const name = $("n-name")?.value;
      const stock = $("n-stock")?.value;
      const min = $("n-min")?.value;

      const res = addItem(name, stock, min);
      if (!res.ok) {
        showToast(res.error, "warn");
        return;
      }

      haptic(12);
      state.search = "";
      render(false);
      showToast(`Barang "${res.item.n}" ditambahkan ke rak!`, "ok");
      await persistAndSync(`Tambah barang: ${res.item.n}`);
    }
  });

  // Klik tombol & kartu di dalam #view
  view.addEventListener("click", async (e) => {
    const themeBtn = e.target.closest("[data-theme-set]");
    if (themeBtn) {
      saveThemePref(themeBtn.dataset.themeSet);
      applyTheme(themeBtn.dataset.themeSet);
      haptic(6);
      render(false);
      return;
    }

    const actBtn = e.target.closest("[data-act]");
    if (actBtn) {
      const act = actBtn.dataset.act;
      const idx = Number.parseInt(actBtn.dataset.i, 10);

      if (act === "jual") {
        const q = qty(`jq-${idx}`);
        if (!q) {
          showToast("Masukkan jumlah bulat minimal 1.", "warn");
          return;
        }
        const res = sellItem(idx, q);
        if (!res.ok) {
          showToast(res.error, "warn");
          return;
        }
        haptic(12);
        render(false);
        showToast(`Terjual ${q} ${res.item.n} (sisa ${res.item.s})`, "ok");
        await persistAndSync(`Jual ${q} ${res.item.n}`);
        return;
      }

      if (act === "pesan") {
        const q = qty(`oq-${idx}`);
        if (!q) {
          showToast("Masukkan jumlah pesanan minimal 1.", "warn");
          return;
        }
        const res = orderItem(idx, q);
        if (!res.ok) {
          showToast(res.error, "warn");
          return;
        }
        haptic(12);
        render(false);
        showToast(`Dipesan ${q} ${res.item.n}`, "ok");
        await persistAndSync(`Pesan ${q} ${res.item.n}`);
        return;
      }

      if (act === "batal-pesan") {
        const res = cancelOrder(idx);
        if (!res.ok) return;
        haptic(8);
        render(false);
        showToast(`Pesanan ${res.item.n} dibatalkan.`, "info");
        await persistAndSync(`Batal pesan ${res.item.n}`);
        return;
      }

      if (act === "masuk") {
        const q = qty(`mq-${idx}`);
        if (!q) {
          showToast("Masukkan jumlah barang masuk minimal 1.", "warn");
          return;
        }
        const res = receiveItem(idx, q);
        if (!res.ok) {
          showToast(res.error, "warn");
          return;
        }
        haptic(12);
        render(false);
        showToast(`Masuk +${q} ${res.item.n} (stok ${res.item.s})`, "ok");
        await persistAndSync(`Masuk +${q} ${res.item.n}`);
        return;
      }

      if (act === "copy-wa") {
        const text = generateWhatsAppText(state.items);
        const ok = await copyText(text);
        haptic(10);
        showToast(
          ok ? "Daftar belanja berhasil disalin!" : "Gagal menyalin pesan.",
          ok ? "ok" : "warn"
        );
        return;
      }

      if (act === "export-csv") {
        const res = exportSalesCSV(state.log);
        if (!res.ok) {
          showToast("Belum ada data penjualan untuk diekspor.", "warn");
          return;
        }
        haptic(10);
        showToast(`Rekap ${res.count} transaksi penjualan diunduh (CSV).`, "ok");
        return;
      }

      if (act === "reset-demo") {
        if (!confirm("Reset semua stok dan riwayat ke 5 data contoh awal?")) return;
        resetToDefault();
        haptic(12);
        render(false);
        showToast("Data direset ke contoh awal.", "info");
        await persistAndSync("Reset data contoh WarungStock");
        return;
      }

      if (act === "toggle-pat") {
        const inp = $("gh-token");
        if (!inp) return;
        const hidden = inp.type === "password";
        inp.type = hidden ? "text" : "password";
        actBtn.textContent = hidden ? "Tutup" : "Lihat";
        return;
      }

      if (act === "gh-load") {
        const cfg = saveGitHubConfig(readGitHubForm());
        if (!isGitHubConfigured(cfg)) {
          showToast("Lengkapi Owner, Repo, Branch, Path, dan PAT dulu.", "warn");
          return;
        }
        state.loading = true;
        render(false);
        const res = await loadFromGitHub(cfg);
        state.loading = false;
        if (res.ok) {
          setData(res.data);
          haptic(12);
          showToast("Berhasil terhubung & memuat data dari GitHub!", "ok");
        } else if (res.notFound) {
          showToast("Koneksi oke! File belum ada, klik Simpan ke GitHub untuk membuatnya.", "info");
        } else {
          showToast(res.error || "Gagal memuat dari GitHub.", "warn");
        }
        render(false);
        return;
      }

      if (act === "gh-save") {
        const cfg = saveGitHubConfig(readGitHubForm());
        if (!isGitHubConfigured(cfg)) {
          showToast("Lengkapi konfigurasi GitHub dan PAT terlebih dahulu.", "warn");
          return;
        }
        const res = await saveToGitHub(exportStatePayload(), "Simpan stok dari WarungStock");
        if (res.ok) {
          haptic(12);
          showToast("Data berhasil disimpan ke GitHub!", "ok");
        } else {
          showToast(res.error || "Gagal menyimpan ke GitHub.", "warn");
        }
        render(false);
        return;
      }

      if (act === "gh-clear") {
        clearGitHubToken();
        clearCachedSha();
        setLocalModeStatus();
        haptic(8);
        showToast("Token dihapus. Kembali ke Mode Lokal.", "info");
        render(false);
        return;
      }
    }

    const goEl = e.target.closest("[data-go]");
    if (goEl) {
      haptic(8);
      goTab(goEl.dataset.go);
    }
  });

  // Reposisi sliding pill saat layar di-resize / orientasi HP berubah
  window.addEventListener("resize", () => requestAnimationFrame(positionNavPill));

  // Status online/offline listener
  window.addEventListener("online", () => {
    if (isGitHubConfigured()) {
      showToast("Kembali online — Anda bisa sinkronisasi dengan GitHub.", "info");
    }
  });
  window.addEventListener("offline", () => {
    showToast("Sedang offline — perubahan tetap tersimpan di browser.", "warn");
  });
}

// =========================================================
// SPLASH SCREEN SINEMATIK
// =========================================================
function dismissSplash() {
  const splash = $("splash");
  if (!splash) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const delay = reduced ? 80 : 920;

  setTimeout(() => {
    splash.classList.add("hide");
    setTimeout(() => splash.remove(), reduced ? 50 : 480);
  }, delay);
}

// =========================================================
// BOOTSTRAP
// =========================================================
async function boot() {
  applyTheme();
  onSyncChange((status) => {
    renderSyncBadge(status);
    if (state.tab === "pengaturan" && status.mode === "conflict") {
      render(false);
    }
  });

  bindEvents();

  // Jika GitHub sudah dikonfigurasi, tampilkan skeleton shimmer saat fetch
  if (isGitHubConfigured()) {
    state.loading = true;
    await render(false);
  }

  const loaded = await loadInitialData();
  state.loading = false;
  setData(loaded.data);
  renderSyncBadge();
  await render(true);

  if (loaded.error) {
    showToast(`Mode fallback lokal: ${loaded.error}`, "warn");
  }

  dismissSplash();
}

document.addEventListener("DOMContentLoaded", boot);
