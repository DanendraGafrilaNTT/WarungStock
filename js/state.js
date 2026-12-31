/**
 * state.js
 * State management aplikasi WarungStock: items, log, tab aktif,
 * pengecekan stok menipis, pencegahan duplikasi nama, dan aksi mutasi.
 */

import { normalizeName, nowTimeStr, todayISOStr } from "./utils.js";

export const defaultData = {
  items: [
    { n: "Beras 5 kg", s: 4, min: 5, o: 0 },
    { n: "Minyak goreng 1 L", s: 14, min: 6, o: 0 },
    { n: "Gula pasir 1 kg", s: 2, min: 8, o: 0 },
    { n: "Telur (kg)", s: 9, min: 5, o: 0 },
    { n: "Mi instan (dus)", s: 1, min: 3, o: 2 }
  ],
  log: [
    { t: "pesan", n: "Mi instan (dus)", q: 2, w: "07:30", d: todayISOStr() }
  ]
};

export const state = {
  items: structuredClone(defaultData.items),
  log: structuredClone(defaultData.log),
  tab: "stok",
  search: "",
  loading: false
};

export function low(item) {
  return Number(item.s) <= Number(item.min);
}

export function needToBuy(item) {
  return low(item) && (Number(item.o) || 0) === 0;
}

export function normalizePayload(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const items = Array.isArray(src.items)
    ? src.items
        .filter((it) => it && typeof it.n === "string" && it.n.trim())
        .map((it) => ({
          n: it.n.trim(),
          s: Math.max(0, Number.parseInt(it.s, 10) || 0),
          min: Math.max(1, Number.parseInt(it.min, 10) || 1),
          o: Math.max(0, Number.parseInt(it.o, 10) || 0)
        }))
    : structuredClone(defaultData.items);

  const log = Array.isArray(src.log)
    ? src.log.slice(0, 200).map((entry) => ({
        t: String(entry.t || "info"),
        n: String(entry.n || "-"),
        q: Math.max(0, Number.parseInt(entry.q, 10) || 0),
        w: String(entry.w || "--:--"),
        d: String(entry.d || todayISOStr())
      }))
    : [];

  return { items, log };
}

export function setData(raw) {
  const clean = normalizePayload(raw);
  state.items = clean.items;
  state.log = clean.log;
}

export function exportStatePayload() {
  return {
    items: state.items.map((it) => ({
      n: it.n,
      s: it.s,
      min: it.min,
      o: it.o
    })),
    log: state.log.slice(0, 200)
  };
}

export function addLog(type, itemIndex, qtyVal) {
  const item = state.items[itemIndex];
  const name = item ? item.n : "-";
  state.log.unshift({
    t: type,
    n: name,
    q: qtyVal,
    w: nowTimeStr(),
    d: todayISOStr()
  });
  if (state.log.length > 200) {
    state.log.length = 200;
  }
}

export function isDuplicateName(name, ignoreIndex = -1) {
  const target = normalizeName(name);
  if (!target) return false;
  return state.items.some((it, idx) => idx !== ignoreIndex && normalizeName(it.n) === target);
}

export function addItem(name, stock, min) {
  const cleanName = String(name || "").trim();
  if (!cleanName) {
    return { ok: false, error: "Nama barang tidak boleh kosong." };
  }
  if (isDuplicateName(cleanName)) {
    return { ok: false, error: `Barang "${cleanName}" sudah ada di rak.` };
  }

  const s = Math.max(0, Number.parseInt(stock, 10) || 0);
  const m = Math.max(1, Number.parseInt(min, 10) || 1);

  state.items.push({ n: cleanName, s, min: m, o: 0 });
  addLog("tambah", state.items.length - 1, s);
  return { ok: true, item: state.items[state.items.length - 1] };
}

export function updateItem(index, { name, stock, min, ordered }) {
  const item = state.items[index];
  if (!item) return { ok: false, error: "Barang tidak ditemukan." };

  const cleanName = String(name || "").trim();
  if (!cleanName) {
    return { ok: false, error: "Nama barang tidak boleh kosong." };
  }
  if (isDuplicateName(cleanName, index)) {
    return { ok: false, error: `Barang "${cleanName}" sudah ada di rak.` };
  }

  const s = Math.max(0, Number.parseInt(stock, 10) || 0);
  const m = Math.max(1, Number.parseInt(min, 10) || 1);
  const o = Math.max(0, Number.parseInt(ordered, 10) || 0);

  item.n = cleanName;
  item.s = s;
  item.min = m;
  item.o = o;

  addLog("ubah", index, s);
  return { ok: true, item };
}

export function deleteItem(index) {
  const item = state.items[index];
  if (!item) return { ok: false, error: "Barang tidak ditemukan." };
  const removedName = item.n;
  const removedQty = item.s;
  state.items.splice(index, 1);
  state.log.unshift({
    t: "hapus",
    n: removedName,
    q: removedQty,
    w: nowTimeStr(),
    d: todayISOStr()
  });
  if (state.log.length > 200) state.log.length = 200;
  return { ok: true, name: removedName };
}

export function sellItem(index, amount) {
  const item = state.items[index];
  if (!item) return { ok: false, error: "Barang tidak ditemukan." };
  if (amount > item.s) {
    return {
      ok: false,
      error: `Stok ${item.n} hanya tersisa ${item.s}, tidak bisa jual ${amount}.`
    };
  }
  item.s -= amount;
  addLog("jual", index, amount);
  return { ok: true, item };
}

export function orderItem(index, amount) {
  const item = state.items[index];
  if (!item) return { ok: false, error: "Barang tidak ditemukan." };
  item.o += amount;
  addLog("pesan", index, amount);
  return { ok: true, item };
}

export function cancelOrder(index) {
  const item = state.items[index];
  if (!item || item.o <= 0) return { ok: false, error: "Tidak ada pesanan aktif." };
  const prev = item.o;
  item.o = 0;
  addLog("batal", index, prev);
  return { ok: true, item, prev };
}

export function receiveItem(index, amount) {
  const item = state.items[index];
  if (!item) return { ok: false, error: "Barang tidak ditemukan." };
  item.s += amount;
  item.o = Math.max(0, item.o - amount);
  addLog("masuk", index, amount);
  return { ok: true, item };
}

export function resetToDefault() {
  state.items = structuredClone(defaultData.items);
  state.log = structuredClone(defaultData.log);
  state.search = "";
}

export function getStats() {
  let terjual = 0;
  let masuk = 0;
  state.log.forEach((entry) => {
    if (entry.t === "jual") terjual += Number(entry.q) || 0;
    if (entry.t === "masuk") masuk += Number(entry.q) || 0;
  });

  const menipis = state.items.filter(low).length;
  const perluBeli = state.items.filter(needToBuy).length;
  const dipesan = state.items.filter((it) => it.o > 0).length;

  return { terjual, masuk, menipis, perluBeli, dipesan };
}
