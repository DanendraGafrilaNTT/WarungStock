/**
 * utils.js
 * Fungsi helper umum: DOM selector, anti-XSS, validasi qty, haptic,
 * generator pesan WhatsApp, salin teks fallback, dan export CSV aman formula.
 */

export const $ = (id) => document.getElementById(id);

export function esc(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Validasi input integer >= 1 dari elemen input atau nilai langsung.
 */
export function qty(idOrEl) {
  const el = typeof idOrEl === "string" ? $(idOrEl) : idOrEl;
  if (!el) return null;
  const raw = String(el.value ?? "").trim();
  if (!/^\d+$/.test(raw)) return null;
  const num = Number.parseInt(raw, 10);
  return Number.isInteger(num) && num >= 1 ? num : null;
}

export function haptic(ms = 12) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Abaikan jika browser tidak mendukung vibrate
  }
}

export function nowTimeStr() {
  const now = new Date();
  return now.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

export function todayISOStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function generateWhatsAppText(items) {
  const perluBeli = (items || []).filter((it) => it.s <= it.min && it.o === 0);
  const sudahPesan = (items || []).filter((it) => it.o > 0);
  const tanggal = new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });

  const lines = [
    `*Daftar Belanja WarungStock*`,
    `Tanggal: ${tanggal}`,
    ""
  ];

  if (perluBeli.length > 0) {
    lines.push("*Perlu dibeli:*");
    perluBeli.forEach((it, idx) => {
      const saran = Math.max(1, it.min * 2 - it.s);
      lines.push(`${idx + 1}. ${it.n} — sisa ${it.s} (saran beli: ${saran})`);
    });
  } else {
    lines.push("Semua barang menipis sudah masuk daftar pesanan.");
  }

  if (sudahPesan.length > 0) {
    lines.push("");
    lines.push("*Sudah dipesan (jangan beli ganda):*");
    sudahPesan.forEach((it, idx) => {
      lines.push(`${idx + 1}. ${it.n} — dipesan ${it.o}`);
    });
  }

  return lines.join("\n");
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Lanjut ke fallback textarea
  }

  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

/**
 * Sanitasi sel CSV untuk mencegah formula injection (=, +, -, @, tab, CR)
 */
function sanitizeCSVCell(value) {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  if (/[;"\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSalesCSV(log) {
  const sales = (log || []).filter((entry) => entry.t === "jual");
  if (sales.length === 0) {
    return { ok: false, count: 0 };
  }

  const header = ["Tanggal", "Waktu", "Nama Barang", "Jumlah Terjual"];
  const rows = sales.map((entry) => [
    sanitizeCSVCell(entry.d || todayISOStr()),
    sanitizeCSVCell(entry.w || "-"),
    sanitizeCSVCell(entry.n || "-"),
    sanitizeCSVCell(entry.q || 0)
  ]);

  // Gabungkan juga ringkasan total per barang di bagian bawah
  const totals = new Map();
  sales.forEach((entry) => {
    const name = entry.n || "-";
    totals.set(name, (totals.get(name) || 0) + (Number(entry.q) || 0));
  });

  const csvLines = [
    header.join(";"),
    ...rows.map((r) => r.join(";")),
    "",
    "RINGKASAN PER BARANG;Total Terjual;;",
    ...Array.from(totals.entries()).map(
      ([name, sum]) => `${sanitizeCSVCell(name)};${sanitizeCSVCell(sum)};;`
    )
  ];

  // \ufeff UTF-8 BOM agar Excel di Windows langsung membaca UTF-8 rapi
  const content = "\ufeff" + csvLines.join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = `WarungStock_Penjualan_${todayISOStr()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return { ok: true, count: sales.length };
}
