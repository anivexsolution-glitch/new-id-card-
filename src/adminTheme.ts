export type AdminThemePreference = 'system' | 'light' | 'dark';
export type AdminResolvedTheme = 'light' | 'dark';

export const ADMIN_THEME_KEY = 'scholarcard-admin-theme';
export const ADMIN_TEXT_SCALE_KEY = 'theidmaker_ui_text_scale';

const LIGHT_CHROME = '#F4F5F7';
const DARK_CHROME = '#0C0D10';

export function readStoredAdminTheme(): AdminThemePreference {
  try {
    const saved = localStorage.getItem(ADMIN_THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore storage errors
  }
  return 'system';
}

export function persistAdminTheme(preference: AdminThemePreference) {
  try {
    localStorage.setItem(ADMIN_THEME_KEY, preference);
  } catch {
    // Persistence is best-effort.
  }
}

export function resolveAdminTheme(preference: AdminThemePreference): AdminResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function ensureThemeColorMeta(): HTMLMetaElement {
  const existing = document.querySelector('meta[name="theme-color"]');
  if (existing instanceof HTMLMetaElement) return existing;
  const meta = document.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  document.head.appendChild(meta);
  return meta;
}

export function applyAdminTheme(preference: AdminThemePreference) {
  const resolved = resolveAdminTheme(preference);
  const root = document.documentElement;
  const dark = resolved === 'dark';
  root.classList.toggle('admin-theme-dark', dark);
  root.classList.toggle('admin-theme-light', !dark);
  root.dataset.adminTheme = resolved;
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.style.backgroundColor = dark ? DARK_CHROME : LIGHT_CHROME;
  if (document.body) {
    document.body.style.backgroundColor = dark ? DARK_CHROME : LIGHT_CHROME;
  }
  ensureThemeColorMeta().setAttribute('content', dark ? DARK_CHROME : LIGHT_CHROME);
}

export function clearAdminTheme() {
  const root = document.documentElement;
  root.classList.remove('admin-theme-dark', 'admin-theme-light');
  delete root.dataset.adminTheme;
  root.style.removeProperty('color-scheme');
  root.style.removeProperty('background-color');
  if (document.body) document.body.style.removeProperty('background-color');
}

export function readStoredTextScale(): number {
  try {
    const saved = Number(localStorage.getItem(ADMIN_TEXT_SCALE_KEY));
    if (Number.isFinite(saved) && saved >= 85 && saved <= 125) return saved;
  } catch {
    // ignore storage errors
  }
  return 100;
}

export function persistTextScale(scale: number) {
  document.documentElement.style.fontSize = `${scale}%`;
  try {
    localStorage.setItem(ADMIN_TEXT_SCALE_KEY, String(scale));
  } catch {
    // ignore storage errors
  }
}

export function bootAdminTheme() {
  applyAdminTheme(readStoredAdminTheme());
  persistTextScale(readStoredTextScale());
}
