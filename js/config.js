/**
 * config.js
 * Konfigurasi default GitHub Sync (tanpa PAT hardcoded) dan helper localStorage.
 */

const GH_CFG_KEY = "ws_github_cfg_v1";
const THEME_KEY = "ws_theme_pref_v1";

function detectGitHubPages() {
  let owner = "";
  let repo = "WarungStock";
  try {
    const host = window.location.hostname || "";
    if (host.endsWith(".github.io")) {
      owner = host.replace(/\.github\.io$/, "");
      const segs = window.location.pathname.split("/").filter(Boolean);
      if (segs.length > 0 && !segs[0].endsWith(".html")) {
        repo = segs[0];
      }
    }
  } catch {
    // Abaikan jika tidak tersedia
  }
  return { owner, repo };
}

const detected = detectGitHubPages();

export const DEFAULTS = {
  OWNER: detected.owner,
  REPO: detected.repo,
  BRANCH: "main",
  DATA_PATH: "data/warungstock.json"
};

export function getGitHubConfig() {
  const base = {
    owner: DEFAULTS.OWNER,
    repo: DEFAULTS.REPO,
    branch: DEFAULTS.BRANCH,
    path: DEFAULTS.DATA_PATH,
    token: ""
  };

  try {
    const raw = localStorage.getItem(GH_CFG_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    return {
      owner: String(parsed.owner ?? base.owner).trim(),
      repo: String(parsed.repo ?? base.repo).trim(),
      branch: String(parsed.branch || base.branch).trim(),
      path: String(parsed.path || base.path).trim().replace(/^\/+/, ""),
      token: String(parsed.token || "").trim()
    };
  } catch {
    return base;
  }
}

export function saveGitHubConfig(cfg) {
  const current = getGitHubConfig();
  const next = {
    owner: String(cfg.owner ?? current.owner).trim(),
    repo: String(cfg.repo ?? current.repo).trim(),
    branch: String(cfg.branch || DEFAULTS.BRANCH).trim(),
    path: String(cfg.path || DEFAULTS.DATA_PATH).trim().replace(/^\/+/, ""),
    token: String(cfg.token ?? current.token).trim()
  };
  localStorage.setItem(GH_CFG_KEY, JSON.stringify(next));
  return next;
}

export function clearGitHubToken() {
  const cfg = getGitHubConfig();
  cfg.token = "";
  localStorage.setItem(GH_CFG_KEY, JSON.stringify(cfg));
  return cfg;
}

export function isGitHubConfigured(cfg = getGitHubConfig()) {
  return Boolean(cfg.owner && cfg.repo && cfg.branch && cfg.path && cfg.token);
}

export function getThemePref() {
  return localStorage.getItem(THEME_KEY) || "auto";
}

export function saveThemePref(theme) {
  const val = theme === "dark" || theme === "light" ? theme : "auto";
  localStorage.setItem(THEME_KEY, val);
  return val;
}
