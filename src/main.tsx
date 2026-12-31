import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { TEACHER_ANDROID } from './teacherAndroid';
import { bootTeacherTheme } from './teacherTheme';
import { bootAdminTheme } from './adminTheme';
import './index.css';
import './admin-ui.css';

if (TEACHER_ANDROID) {
  document.documentElement.classList.add('teacher-android');
  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport) {
    viewport.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
  }
  bootTeacherTheme();
} else {
  bootAdminTheme();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
