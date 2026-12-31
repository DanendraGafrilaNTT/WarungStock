/**
 * views.js
 * Page loader & hydrator modular:
 * Memuat ./pages/<tab>.html (dengan cache) dan mengisi konten dinamis
 * lengkap dengan slide horizontal scroll-snap & pemicu Bottom Sheet.
 */

import { getGitHubConfig, getThemePref, isGitHubConfigured } from "./config.js";
import { getStats, low, needToBuy, state } from "./state.js";
import { syncStatus } from "./storage.js";
import { $, esc, generateWhatsAppText } from "./utils.js";

const VALID_TABS = new Set(["stok", "jual", "belanja", "masuk", "riwayat", "pengaturan"]);
const pageCache = new Map();
const ITEMS_PER_SLIDE = 4;

export async function loadPageTemplate(tabName) {
  const safeTab = VALID_TABS.has(tabName) ? tabName : "stok";
  if (pageCache.has(safeTab)) {
    return pageCache.get(safeTab);
  }

  try {
    const res = await fetch(`./pages/${safeTab}.html`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    pageCache.set(safeTab, html);
    return html;
  } catch {
    return `
      <section class="panel">
        <div class="conflict-card">
          <strong>Gagal memuat halaman ./pages/${esc(safeTab)}.html</strong>
          <p>Pastikan WarungStock dijalankan melalui <strong>Live Server</strong>, HTTP lokal (<code>python -m http.server</code>), atau <strong>GitHub Pages</strong>.</p>
        </div>
      </section>
    `;
  }
}

export function renderStockSkeleton() {
  return `
    <div class="snap-slide">
      <div class="stok-slide-grid">
        ${Array.from({ length: 4 }, (_, i) => `
          <div class="box skeleton" style="--i:${i}" aria-hidden="true">
            <div class="skel-line w-70"></div>
            <div class="skel-line w-40 big"></div>
            <div class="skel-line w-55"></div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

export function renderStockBoxes() {
  if (state.loading) {
    return { html: renderStockSkeleton(), slideCount: 1 };
  }

  const keyword = state.search.trim().toLowerCase();
  const filtered = state.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => !keyword || item.n.toLowerCase().includes(keyword));

  if (filtered.length === 0) {
    return {
      slideCount: 1,
      html: `
        <div class="snap-slide">
          <div class="empty-card">
            <p>${keyword ? `Barang "<strong>${esc(state.search)}</strong>" tidak ditemukan.` : "Rak masih kosong. Ketuk <strong>+ Barang</strong> untuk menambah."}</p>
          </div>
        </div>
      `
    };
  }

  const slides = [];
  for (let start = 0; start < filtered.length; start += ITEMS_PER_SLIDE) {
    const chunk = filtered.slice(start, start + ITEMS_PER_SLIDE);
    const cardsHtml = chunk
      .map(({ item, idx }, cardIdx) => {
        const isLow = low(item);
        const isOrdered = item.o > 0;
        const pct =
          item.s <= 0
            ? 0
            : Math.min(100, Math.max(10, Math.round((item.s / Math.max(item.min * 2, 1)) * 100)));

        const stateClass = isOrdered ? "ordered" : isLow ? "low" : "safe";
        const statusText = isOrdered
          ? `Dipesan +${item.o}`
          : isLow
            ? item.s === 0
              ? "Habis!"
              : "Menipis"
            : "Aman";

        return `
          <button
            type="button"
            class="box ${stateClass}"
            style="--i:${cardIdx}"
            data-manage="${idx}"
            aria-label="Kelola ${esc(item.n)}, stok ${item.s}, batas minimum ${item.min}"
          >
            <i class="fill" style="--h:${pct}%"></i>
            <div class="box-top">
              <span class="box-name">${esc(item.n)}</span>
              <span class="pill ${stateClass}">${statusText}</span>
            </div>
            <div class="box-qty">
              <strong>${item.s}</strong>
              <span>min ${item.min} • Atur</span>
            </div>
          </button>
        `;
      })
      .join("");

    slides.push(`
      <div class="snap-slide">
        <div class="stok-slide-grid">${cardsHtml}</div>
      </div>
    `);
  }

  return { html: slides.join(""), slideCount: slides.length };
}

export function renderStokDots(slideCount, activeIdx = 0) {
  const dotsEl = $("stok-dots");
  const labelEl = $("stok-page-label");
  if (labelEl) {
    labelEl.textContent = `${Math.min(activeIdx + 1, slideCount)} / ${slideCount}`;
  }
  if (!dotsEl) return;

  if (slideCount <= 1) {
    dotsEl.innerHTML = "";
    return;
  }

  dotsEl.innerHTML = Array.from({ length: slideCount }, (_, i) => `
    <button
      type="button"
      class="snap-dot ${i === activeIdx ? "active" : ""}"
      data-stok-slide="${i}"
      aria-label="Rak halaman ${i + 1}"
    ></button>
  `).join("");
}

function hydrateStok() {
  const stats = getStats();
  const n = stats.perluBeli;

  const hero = $("stok-hero");
  if (hero) {
    hero.className = `hero ${n > 0 ? "has-alert" : "all-ok"}`;
    hero.setAttribute(
      "aria-label",
      n > 0
        ? `${n} barang menipis belum dipesan, ketuk untuk buka Belanja`
        : "Semua stok aman atau sudah dipesan"
    );
  }

  if ($("stok-hero-num")) $("stok-hero-num").textContent = String(n);
  if ($("stok-hero-title")) {
    $("stok-hero-title").textContent =
      n > 0 ? "Barang menipis belum dipesan" : "Stok rak aman terkendali";
  }
  if ($("stok-hero-sub")) {
    $("stok-hero-sub").textContent =
      n > 0
        ? "Ketuk untuk buat daftar belanja & kirim WhatsApp →"
        : stats.dipesan > 0
          ? `${stats.dipesan} barang sedang dalam pesanan`
          : "Semua barang di atas batas minimum";
  }

  const searchInput = $("q");
  if (searchInput) searchInput.value = state.search;

  const listEl = $("list");
  if (listEl) {
    const { html, slideCount } = renderStockBoxes();
    listEl.innerHTML = html;
    listEl.scrollLeft = 0;
    renderStokDots(slideCount, 0);
  }
}

function hydrateJual() {
  const listEl = $("jual-list");
  if (!listEl) return;

  if (state.loading) {
    listEl.innerHTML = renderStockSkeleton();
    return;
  }

  if (state.items.length === 0) {
    listEl.innerHTML = `<div class="empty-card"><p>Belum ada barang di rak.</p></div>`;
    return;
  }

  listEl.innerHTML = state.items
    .map((it, idx) => {
      const empty = it.s <= 0;
      return `
        <div class="row ${low(it) ? "is-low" : ""}" style="--i:${idx}">
          <div class="row-info">
            <div class="row-name">${esc(it.n)}</div>
            <div class="row-sub">
              Stok tersedia: <strong>${it.s}</strong>
              ${it.o > 0 ? `<span class="mini-tag">Dipesan +${it.o}</span>` : ""}
            </div>
          </div>
          <div class="row-ctrl">
            <input
              type="number"
              id="jq-${idx}"
              class="qty-input"
              min="1"
              max="${Math.max(1, it.s)}"
              step="1"
              value="1"
              inputmode="numeric"
              ${empty ? "disabled" : ""}
              aria-label="Jumlah jual ${esc(it.n)}"
            />
            <button
              type="button"
              class="btn btn-primary"
              data-act="jual"
              data-i="${idx}"
              ${empty ? "disabled" : ""}
            >
              Jual
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

function hydrateBelanja() {
  const perlu = state.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => needToBuy(item));

  const dipesan = state.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.o > 0);

  const waLink = $("wa-send-link");
  if (waLink) {
    const waText = generateWhatsAppText(state.items);
    waLink.href = `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;
  }

  const needTitle = $("belanja-need-title");
  const needList = $("belanja-need-list");
  if (needTitle) needTitle.textContent = `Perlu dibeli (${perlu.length})`;
  if (needList) {
    needList.innerHTML =
      perlu.length === 0
        ? `<div class="empty-card"><p>Tidak ada barang menipis yang belum dipesan.</p></div>`
        : perlu
            .map(({ item, idx }, visualIdx) => {
              const suggest = Math.max(1, item.min * 2 - item.s);
              return `
                <div class="row is-low" style="--i:${visualIdx}">
                  <div class="row-info">
                    <div class="row-name">${esc(item.n)}</div>
                    <div class="row-sub">Sisa <strong>${item.s}</strong> (min ${item.min})</div>
                  </div>
                  <div class="row-ctrl">
                    <input
                      type="number"
                      id="oq-${idx}"
                      class="qty-input"
                      min="1"
                      step="1"
                      value="${suggest}"
                      inputmode="numeric"
                      aria-label="Jumlah pesan ${esc(item.n)}"
                    />
                    <button
                      type="button"
                      class="btn btn-primary"
                      data-act="pesan"
                      data-i="${idx}"
                    >
                      Pesan
                    </button>
                  </div>
                </div>
              `;
            })
            .join("");
  }

  const ordTitle = $("belanja-ordered-title");
  const ordList = $("belanja-ordered-list");
  if (ordTitle) ordTitle.textContent = `Sudah dipesan (${dipesan.length})`;
  if (ordList) {
    ordList.innerHTML =
      dipesan.length === 0
        ? `<div class="empty-card"><p>Belum ada pesanan aktif. Barang yang sudah dipesan tampil di sini agar tidak terbeli ganda.</p></div>`
        : dipesan
            .map(
              ({ item, idx }, visualIdx) => `
                <div class="row is-ordered" style="--i:${visualIdx}">
                  <div class="row-info">
                    <div class="row-name">${esc(item.n)}</div>
                    <div class="row-sub">
                      Stok ${item.s} • <span class="mini-tag">Dipesan ${item.o}</span>
                    </div>
                  </div>
                  <div class="row-ctrl">
                    <button type="button" class="btn btn-ghost btn-sm" data-act="batal-pesan" data-i="${idx}">
                      Batal
                    </button>
                    <button type="button" class="btn btn-soft btn-sm" data-go="masuk">
                      Terima →
                    </button>
                  </div>
                </div>
              `
            )
            .join("");
  }
}

function hydrateMasuk() {
  const listEl = $("masuk-list");
  if (!listEl) return;

  const ordered = state.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.o > 0);
  const others = state.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.o === 0);

  const combined = [...ordered, ...others];

  if (combined.length === 0) {
    listEl.innerHTML = `<div class="empty-card"><p>Belum ada barang di rak.</p></div>`;
    return;
  }

  listEl.innerHTML = combined
    .map(({ item, idx }, visualIdx) => {
      const defaultQty = item.o > 0 ? item.o : 1;
      return `
        <div class="row ${item.o > 0 ? "is-ordered" : ""}" style="--i:${visualIdx}">
          <div class="row-info">
            <div class="row-name">${esc(item.n)}</div>
            <div class="row-sub">
              Stok saat ini: <strong>${item.s}</strong>
              ${item.o > 0 ? `<span class="mini-tag">Pesanan: ${item.o}</span>` : ""}
            </div>
          </div>
          <div class="row-ctrl">
            <input
              type="number"
              id="mq-${idx}"
              class="qty-input"
              min="1"
              step="1"
              value="${defaultQty}"
              inputmode="numeric"
              aria-label="Jumlah masuk ${esc(item.n)}"
            />
            <button
              type="button"
              class="btn btn-ok"
              data-act="masuk"
              data-i="${idx}"
            >
              Terima
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

function hydrateRiwayat() {
  const stats = getStats();
  const typeLabel = {
    jual: { text: "Jual", cls: "badge-jual" },
    masuk: { text: "Masuk", cls: "badge-masuk" },
    pesan: { text: "Pesan", cls: "badge-pesan" },
    batal: { text: "Batal", cls: "badge-batal" },
    tambah: { text: "Baru", cls: "badge-baru" },
    ubah: { text: "Edit", cls: "badge-ubah" },
    hapus: { text: "Hapus", cls: "badge-hapus" }
  };

  if ($("stat-terjual")) $("stat-terjual").textContent = String(stats.terjual);
  if ($("stat-masuk")) $("stat-masuk").textContent = String(stats.masuk);
  if ($("stat-menipis")) $("stat-menipis").textContent = String(stats.menipis);
  if ($("riwayat-log-title")) $("riwayat-log-title").textContent = `Aktivitas Terbaru (${state.log.length})`;

  const listEl = $("riwayat-log-list");
  if (!listEl) return;

  listEl.innerHTML =
    state.log.length === 0
      ? `<div class="empty-card"><p>Belum ada riwayat aktivitas.</p></div>`
      : state.log
          .slice(0, 60)
          .map((entry, idx) => {
            const meta = typeLabel[entry.t] || { text: entry.t, cls: "badge-batal" };
            return `
              <div class="row log-row" style="--i:${Math.min(idx, 12)}">
                <div class="row-info">
                  <div class="row-name">${esc(entry.n)}</div>
                  <div class="row-sub">${esc(entry.d || "")} • ${esc(entry.w || "--:--")}</div>
                </div>
                <div class="log-right">
                  <span class="log-badge ${meta.cls}">${meta.text}</span>
                  <strong class="log-qty">${entry.t === "jual" ? "-" : entry.t === "masuk" ? "+" : ""}${entry.q}</strong>
                </div>
              </div>
            `;
          })
          .join("");
}

function hydratePengaturan() {
  const cfg = getGitHubConfig();
  const connected = isGitHubConfigured(cfg);
  const theme = getThemePref();

  const conflictBox = $("gh-conflict-box");
  if (conflictBox) {
    const isConflict = syncStatus.mode === "conflict";
    conflictBox.hidden = !isConflict;
    if (isConflict && $("gh-conflict-msg")) {
      $("gh-conflict-msg").textContent = syncStatus.detail;
    }
  }

  const statusCard = $("gh-status-card");
  if (statusCard) statusCard.className = `sync-info-card mode-${syncStatus.mode}`;
  if ($("gh-status-label")) $("gh-status-label").textContent = `Status: ${syncStatus.label}`;
  if ($("gh-status-detail")) $("gh-status-detail").textContent = syncStatus.detail;

  const shaEl = $("gh-status-sha");
  if (shaEl) {
    if (syncStatus.sha) {
      shaEl.hidden = false;
      shaEl.innerHTML = `SHA aktif: <code>${esc(syncStatus.sha.slice(0, 10))}</code>`;
    } else {
      shaEl.hidden = true;
    }
  }

  if ($("gh-owner")) $("gh-owner").value = cfg.owner;
  if ($("gh-repo")) $("gh-repo").value = cfg.repo;
  if ($("gh-branch")) $("gh-branch").value = cfg.branch;
  if ($("gh-path")) $("gh-path").value = cfg.path;
  if ($("gh-token")) $("gh-token").value = cfg.token;

  const clearBtn = $("btn-gh-clear");
  if (clearBtn) clearBtn.disabled = !connected;

  document.querySelectorAll("#theme-group [data-theme-set]").forEach((btn) => {
    const active = btn.dataset.themeSet === theme;
    btn.classList.toggle("btn-primary", active);
    btn.classList.toggle("btn-soft", !active);
  });
}

export function hydrateView(tabName) {
  switch (tabName) {
    case "jual":
      hydrateJual();
      break;
    case "belanja":
      hydrateBelanja();
      break;
    case "masuk":
      hydrateMasuk();
      break;
    case "riwayat":
      hydrateRiwayat();
      break;
    case "pengaturan":
      hydratePengaturan();
      break;
    case "stok":
    default:
      hydrateStok();
      break;
  }
}

export async function mountView(tabName, container) {
  if (!container) return;
  const html = await loadPageTemplate(tabName);
  container.innerHTML = html;
  hydrateView(tabName);
}
