import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import {
  applyTeacherTheme,
  clearTeacherTheme,
  persistTeacherTheme,
  readStoredTeacherTheme,
  type TeacherTheme,
} from '../../teacherTheme';

export function useTeacherTheme(enabled = true) {
  const [theme, setTheme] = useState<TeacherTheme>(readStoredTeacherTheme);

  useEffect(() => {
    if (!enabled) {
      clearTeacherTheme();
      return;
    }
    applyTeacherTheme(theme);
    persistTeacherTheme(theme);
  }, [theme, enabled]);

  const toggleTheme = () => setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
  return { theme, toggleTheme, setTheme };
}

export function TeacherThemeToggle({
  theme,
  onToggle,
}: {
  theme: TeacherTheme;
  onToggle: () => void;
}) {
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      className="teacher-theme-toggle"
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={dark}
      title={dark ? 'Light mode' : 'Dark mode'}
      onClick={onToggle}
    >
      {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
    </button>
  );
}
