export type TeacherTheme = 'light' | 'dark';

export const TEACHER_THEME_KEY = 'scholarcard-teacher-theme';

const LIGHT_CHROME = '#EEF3FA';
const DARK_CHROME = '#0B0D12';

interface NativeThemeHost {
  postMessage(message: string): void;
}

declare global {
  interface Window {
    ScholarCardNativeTheme?: NativeThemeHost;
  }
}

export function readStoredTeacherTheme(): TeacherTheme {
  try {
    return localStorage.getItem(TEACHER_THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function persistTeacherTheme(theme: TeacherTheme) {
  try {
    localStorage.setItem(TEACHER_THEME_KEY, theme);
  } catch {
    // Persistence is best-effort in private WebView storage.
  }
}

function notifyNativeTheme(theme: TeacherTheme) {
  try {
    window.ScholarCardNativeTheme?.postMessage(JSON.stringify({ type: 'theme', mode: theme }));
  } catch {
    // Native chrome updates are optional outside the Android WebView.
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

export function applyTeacherTheme(theme: TeacherTheme) {
  const root = document.documentElement;
  const dark = theme === 'dark';
  root.classList.toggle('teacher-theme-dark', dark);
  root.classList.toggle('teacher-theme-light', !dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.style.backgroundColor = dark ? DARK_CHROME : LIGHT_CHROME;
  if (document.body) {
    document.body.style.backgroundColor = dark ? DARK_CHROME : '';
  }
  ensureThemeColorMeta().setAttribute('content', dark ? DARK_CHROME : LIGHT_CHROME);
  notifyNativeTheme(theme);
}

export function clearTeacherTheme() {
  const root = document.documentElement;
  root.classList.remove('teacher-theme-dark', 'teacher-theme-light');
  root.style.removeProperty('color-scheme');
  root.style.removeProperty('background-color');
  if (document.body) document.body.style.removeProperty('background-color');
}

export function bootTeacherTheme() {
  applyTeacherTheme(readStoredTeacherTheme());
}
