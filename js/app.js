/**
 * app.js
 * Entry point (ES Module) WarungStock:
 * - Splash screen sinematik
 * - Bottom Sheet Management Barang (Tambah / Edit / Hapus + swipe-down gesture)
 * - Scroll Snap synchronization (Rak carousel, Belanja & Atur decks, vertical snap lists)
 * - Sliding pill bottom navigation & floating toast (#msg)
 * - Hybrid GitHub JSON API + LocalStorage sync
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
  deleteItem,
  exportStatePayload,
  getStats,
  orderItem,
  receiveItem,
  resetToDefault,
  sellItem,
  setData,
  state,
  updateItem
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
import { mountView, renderStockBoxes, renderStokDots } from "./views.js";

let toastTimer = null;
let renderSeq = 0;
let deleteArmed = false;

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
// BOTTOM SHEET MANAGEMENT BARANG (TAMBAH / EDIT / HAPUS + SWIPE)
// =========================================================
function resetDeleteArm() {
  deleteArmed = false;
  const delBtn = $("sheet-delete");
  if (delBtn) {
    delBtn.classList.remove("confirm-armed");
    delBtn.textContent = "Hapus Barang";
  }
}

function openItemSheet(index = -1) {
  const backdrop = $("sheet-backdrop");
  const sheet = $("item-sheet");
  if (!backdrop || !sheet) return;

  resetDeleteArm();
  sheet.style.transform = "";

  const isEdit = index >= 0 && state.items[index];
  $("sheet-idx").value = isEdit ? String(index) : "-1";

  if (isEdit) {
    const item = state.items[index];
    $("sheet-title").textContent = "Kelola Barang";
    $("sheet-sub").textContent = `Edit detail, stok cepat, atau hapus "${item.n}"`;
    $("sheet-name").value = item.n;
    $("sheet-stock").value = String(item.s);
    $("sheet-min").value = String(item.min);
    $("sheet-ordered").value = String(item.o);
    $("sheet-ordered-wrap").hidden = false;
    $("sheet-quick").hidden = false;
    $("sheet-delete").hidden = false;
    $("sheet-save").textContent = "Simpan Perubahan";
    $("sheet-quick-sell").disabled = item.s <= 0;
  } else {
    $("sheet-title").textContent = "Tambah Barang Baru";
    $("sheet-sub").textContent = "Masukkan detail barang untuk ditambahkan ke rak";
    $("sheet-name").value = "";
    $("sheet-stock").value = "10";
    $("sheet-min").value = "5";
    $("sheet-ordered").value = "0";
    $("sheet-ordered-wrap").hidden = true;
    $("sheet-quick").hidden = true;
    $("sheet-delete").hidden = true;
    $("sheet-save").textContent = "Simpan ke Rak";
  }

  backdrop.classList.add("open");
  backdrop.setAttribute("aria-hidden", "false");
  haptic(8);

  if (!isEdit) {
    setTimeout(() => $("sheet-name")?.focus(), 220);
  }
}

function closeItemSheet() {
  const backdrop = $("sheet-backdrop");
  const sheet = $("item-sheet");
  if (!backdrop || !sheet) return;
  resetDeleteArm();
  sheet.style.transform = "";
  backdrop.classList.remove("open");
  backdrop.setAttribute("aria-hidden", "true");
}

function bindBottomSheet() {
  const backdrop = $("sheet-backdrop");
  const sheet = $("item-sheet");
  const dragZone = $("sheet-drag-zone");
  if (!backdrop || !sheet) return;

  $("sheet-close")?.addEventListener("click", closeItemSheet);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeItemSheet();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && backdrop.classList.contains("open")) {
      closeItemSheet();
    }
  });

  // Swipe-down gesture pada handle bottom sheet
  let startY = 0;
  let currentDy = 0;
  let dragging = false;

  if (dragZone) {
    dragZone.addEventListener("pointerdown", (e) => {
      dragging = true;
      startY = e.clientY;
      currentDy = 0;
      sheet.classList.add("dragging");
      dragZone.setPointerCapture?.(e.pointerId);
    });

    dragZone.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      currentDy = Math.max(0, e.clientY - startY);
      sheet.style.transform = `translate3d(0, ${currentDy}px, 0)`;
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      sheet.classList.remove("dragging");
      if (currentDy > 75) {
        closeItemSheet();
      } else {
        sheet.style.transform = "";
      }
    };

    dragZone.addEventListener("pointerup", endDrag);
    dragZone.addEventListener("pointercancel", endDrag);
  }

  // Submit form Bottom Sheet (Tambah / Edit)
  $("sheet-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const idx = Number.parseInt($("sheet-idx").value, 10);
    const name = $("sheet-name").value;
    const stock = $("sheet-stock").value;
    const min = $("sheet-min").value;
    const ordered = $("sheet-ordered").value;

    if (idx >= 0) {
      const res = updateItem(idx, { name, stock, min, ordered });
      if (!res.ok) {
        showToast(res.error, "warn");
        return;
      }
      haptic(12);
      closeItemSheet();
      await render(false);
      showToast(`Barang "${res.item.n}" diperbarui!`, "ok");
      await persistAndSync(`Edit barang: ${res.item.n}`);
    } else {
      const res = addItem(name, stock, min);
      if (!res.ok) {
        showToast(res.error, "warn");
        return;
      }
      haptic(12);
      state.search = "";
      closeItemSheet();
      await render(false);
      showToast(`Barang "${res.item.n}" ditambahkan ke rak!`, "ok");
      await persistAndSync(`Tambah barang: ${res.item.n}`);
    }
  });

  // 2-Tap Konfirmasi Hapus Barang di Bottom Sheet
  $("sheet-delete")?.addEventListener("click", async () => {
    const idx = Number.parseInt($("sheet-idx").value, 10);
    if (idx < 0 || !state.items[idx]) return;

    const delBtn = $("sheet-delete");
    if (!deleteArmed) {
      deleteArmed = true;
      delBtn.classList.add("confirm-armed");
      delBtn.textContent = "Ketuk Lagi untuk Hapus";
      haptic(8);
      return;
    }

    const res = deleteItem(idx);
    if (!res.ok) return;
    haptic(15);
    closeItemSheet();
    await render(false);
    showToast(`Barang "${res.name}" dihapus dari rak.`, "info");
    await persistAndSync(`Hapus barang: ${res.name}`);
  });

  // Aksi cepat di Bottom Sheet
  $("sheet-quick-sell")?.addEventListener("click", async () => {
    const idx = Number.parseInt($("sheet-idx").value, 10);
    const res = sellItem(idx, 1);
    if (!res.ok) {
      showToast(res.error, "warn");
      return;
    }
    haptic(12);
    $("sheet-stock").value = String(res.item.s);
    $("sheet-quick-sell").disabled = res.item.s <= 0;
    await render(false);
    showToast(`Terjual 1 ${res.item.n} (sisa ${res.item.s})`, "ok");
    await persistAndSync(`Jual 1 ${res.item.n}`);
  });

  $("sheet-quick-in")?.addEventListener("click", async () => {
    const idx = Number.parseInt($("sheet-idx").value, 10);
    const res = receiveItem(idx, 1);
    if (!res.ok) return;
    haptic(12);
    $("sheet-stock").value = String(res.item.s);
    $("sheet-ordered").value = String(res.item.o);
    $("sheet-quick-sell").disabled = false;
    await render(false);
    showToast(`Masuk +1 ${res.item.n} (stok ${res.item.s})`, "ok");
    await persistAndSync(`Masuk +1 ${res.item.n}`);
  });

  $("sheet-quick-buy")?.addEventListener("click", () => {
    closeItemSheet();
    goTab("belanja");
  });
}

// =========================================================
// SCROLL SNAP SYNC (RAK CAROUSEL & DECK TABS)
// =========================================================
function bindScrollSnapControls() {
  // 1. Rak horizontal carousel (#list) <-> dots & counter
  const stokDeck = $("list");
  if (stokDeck && stokDeck.classList.contains("stok-deck")) {
    let scrollRaf = 0;
    stokDeck.addEventListener("scroll", () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        const slides = stokDeck.querySelectorAll(".snap-slide");
        if (slides.length <= 1) return;
        const width = stokDeck.clientWidth || 1;
        const idx = Math.max(0, Math.min(slides.length - 1, Math.round(stokDeck.scrollLeft / width)));
        renderStokDots(slides.length, idx);
      });
    });

    const dotsWrap = $("stok-dots");
    dotsWrap?.addEventListener("click", (e) => {
      const dot = e.target.closest("[data-stok-slide]");
      if (!dot) return;
      const targetIdx = Number.parseInt(dot.dataset.stokSlide, 10) || 0;
      const slide = stokDeck.querySelectorAll(".snap-slide")[targetIdx];
      slide?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
    });
  }

  // 2. Segmented horizontal decks (Belanja & Pengaturan)
  document.querySelectorAll("[data-deck-tabs]").forEach((tabBar) => {
    const deckId = tabBar.dataset.deckTabs;
    const deck = $(deckId);
    if (!deck) return;

    const btns = Array.from(tabBar.querySelectorAll(".seg-btn"));

    tabBar.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      const slideIdx = Number.parseInt(btn.dataset.slide, 10) || 0;
      const slide = deck.querySelectorAll(".snap-slide")[slideIdx];
      haptic(6);
      slide?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
    });

    let deckRaf = 0;
    deck.addEventListener("scroll", () => {
      if (deckRaf) return;
      deckRaf = requestAnimationFrame(() => {
        deckRaf = 0;
        const width = deck.clientWidth || 1;
        const idx = Math.max(0, Math.min(btns.length - 1, Math.round(deck.scrollLeft / width)));
        btns.forEach((b, i) => b.classList.toggle("active", i === idx));
      });
    });
  });
}

// =========================================================
// RENDER VIEW (LOAD FROM ./pages/*.html)
// =========================================================
async function render(animate = true) {
  const view = $("view");
  if (!view) return;

  const seq = ++renderSeq;
  const targetTab = state.tab;
  await mountView(targetTab, view);
  if (seq !== renderSeq) return;

  renderNav();
  bindScrollSnapControls();

  if (animate) {
    view.classList.remove("view-enter");
    void view.offsetWidth;
    view.classList.add("view-enter");
  }
}

async function goTab(tabName) {
  if (!tabName) return;
  const changed = state.tab !== tabName;
  state.tab = tabName;
  await render(changed);
}

// =========================================================
// SYNC HELPER AFTER MUTATION
// =========================================================
async function persistAndSync(commitMsg) {
  const res = await saveToGitHub(exportStatePayload(), commitMsg);
  if (res.conflict) {
    showToast("Konflik 409! Buka tab Atur untuk muat ulang data terbaru.", "warn");
    if (state.tab === "pengaturan") await render(false);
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
  document.querySelector(".bottom-nav")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-btn");
    if (!btn) return;
    haptic(6);
    goTab(btn.dataset.tab);
  });

  $("sync-badge")?.addEventListener("click", () => {
    haptic(6);
    goTab("pengaturan");
  });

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

  const view = $("view");

  // Pencarian real-time di tab Rak (update #list saja agar keyboard tidak tutup)
  view.addEventListener("input", (e) => {
    if (e.target.id === "q") {
      state.search = e.target.value;
      const list = $("list");
      if (list) {
        const { html, slideCount } = renderStockBoxes();
        list.innerHTML = html;
        list.scrollLeft = 0;
        renderStokDots(slideCount, 0);
      }
    }
  });

  // Event delegation klik di dalam #view
  view.addEventListener("click", async (e) => {
    // Ketuk kartu barang di Rak -> buka Bottom Sheet Management Barang
    const manageEl = e.target.closest("[data-manage]");
    if (manageEl) {
      const idx = Number.parseInt(manageEl.dataset.manage, 10);
      openItemSheet(idx);
      return;
    }

    const themeBtn = e.target.closest("[data-theme-set]");
    if (themeBtn) {
      saveThemePref(themeBtn.dataset.themeSet);
      applyTheme(themeBtn.dataset.themeSet);
      haptic(6);
      await render(false);
      return;
    }

    const actBtn = e.target.closest("[data-act]");
    if (actBtn) {
      const act = actBtn.dataset.act;
      const idx = Number.parseInt(actBtn.dataset.i, 10);

      if (act === "open-add-sheet") {
        openItemSheet(-1);
        return;
      }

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
        await render(false);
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
        await render(false);
        showToast(`Dipesan ${q} ${res.item.n}`, "ok");
        await persistAndSync(`Pesan ${q} ${res.item.n}`);
        return;
      }

      if (act === "batal-pesan") {
        const res = cancelOrder(idx);
        if (!res.ok) return;
        haptic(8);
        await render(false);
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
        await render(false);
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
        await render(false);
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
        await render(false);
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
        await render(false);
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
        await render(false);
        return;
      }

      if (act === "gh-clear") {
        clearGitHubToken();
        clearCachedSha();
        setLocalModeStatus();
        haptic(8);
        showToast("Token dihapus. Kembali ke Mode Lokal.", "info");
        await render(false);
        return;
      }
    }

    const goEl = e.target.closest("[data-go]");
    if (goEl) {
      haptic(8);
      goTab(goEl.dataset.go);
    }
  });

  window.addEventListener("resize", () => requestAnimationFrame(positionNavPill));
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
  bindBottomSheet();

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
