import { GoogleAuthProvider, signInWithCredential, type Auth } from 'firebase/auth';

interface NativeGoogleMessageHost {
  postMessage(message: string): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
}

declare global {
  interface Window {
    ScholarCardNativeGoogleSignIn?: NativeGoogleMessageHost;
  }
}

interface NativeGoogleResponse {
  id: string;
  ok: boolean;
  idToken?: string;
  code?: string;
  message?: string;
}

interface NativeGoogleRequest {
  resolve: (response: NativeGoogleResponse) => void;
  reject: (error: NativeGoogleSignInError) => void;
  timeout: number;
}

const pendingRequests = new Map<string, NativeGoogleRequest>();
let attachedHost: NativeGoogleMessageHost | null = null;

export class NativeGoogleSignInError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = 'NativeGoogleSignInError';
  }
}

export function isNativeGoogleSignInError(error: unknown): error is NativeGoogleSignInError {
  return error instanceof NativeGoogleSignInError;
}

function createRequestId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function nativeGoogleErrorMessage(code: string, nativeMessage?: string): string {
  const detail = (nativeMessage || '').trim();
  switch (code) {
    case 'GOOGLE_CANCELLED':
      return 'Google sign-in was cancelled.';
    case 'GOOGLE_NO_CREDENTIAL':
      return 'No Google account is available on this device. Add an account in Android Settings and try again.';
    case 'GOOGLE_CONFIG_MISSING':
      return 'Google sign-in is not configured for this APK yet.';
    case 'GOOGLE_CONFIG':
    case 'GOOGLE_DEVELOPER_ERROR':
      return detail
        || 'Google sign-in is not registered for this APK. Add this app’s SHA-1 fingerprint in Firebase Console → Project settings → Android app, then try again.';
    case 'GOOGLE_NETWORK':
      return 'Google sign-in could not reach Google Play services. Check your connection and try again.';
    case 'GOOGLE_INTERRUPTED':
      return 'Google sign-in was interrupted. Keep the Teacher app open and try again.';
    default:
      return detail
        || 'Google sign-in could not start. Check Google Play services and try again.';
  }
}

function getNativeIdToken(): Promise<string> {
  const host = window.ScholarCardNativeGoogleSignIn;
  if (!host) {
    return Promise.reject(
      new NativeGoogleSignInError('Native Google sign-in is unavailable in this app build.', 'native-google/unavailable')
    );
  }

  if (attachedHost !== host) {
    attachedHost = host;
    host.addEventListener('message', (event) => {
      let response: NativeGoogleResponse;
      try {
        response = typeof event.data === 'string' ? JSON.parse(event.data) as NativeGoogleResponse : event.data as NativeGoogleResponse;
      } catch {
        return;
      }
      if (!response || typeof response.id !== 'string') return;
      const pending = pendingRequests.get(response.id);
      if (!pending) return;
      window.clearTimeout(pending.timeout);
      pendingRequests.delete(response.id);
      pending.resolve(response);
    });
  }

  const id = createRequestId();
  return new Promise<NativeGoogleResponse>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      pendingRequests.delete(id);
      reject(new NativeGoogleSignInError('Google sign-in timed out. Check your connection and try again.', 'native-google/timeout'));
    }, 90_000);
    pendingRequests.set(id, { resolve, reject, timeout });
    try {
      host.postMessage(JSON.stringify({ id, type: 'google_sign_in' }));
    } catch {
      window.clearTimeout(timeout);
      pendingRequests.delete(id);
      reject(new NativeGoogleSignInError('Could not start Google sign-in on this device.', 'native-google/unavailable'));
    }
  }).then((response) => {
    if (!response.ok) {
      const code = response.code || 'GOOGLE_UNAVAILABLE';
      throw new NativeGoogleSignInError(nativeGoogleErrorMessage(code, response.message), 'native-google/' + code.toLowerCase().replace(/_/g, '-'));
    }
    if (!response.idToken) {
      throw new NativeGoogleSignInError('Google did not return a sign-in credential.', 'native-google/no-token');
    }
    return response.idToken;
  });
}

export async function signInWithNativeGoogle(auth: Auth) {
  const idToken = await getNativeIdToken();
  try {
    return await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
  } catch {
    throw new NativeGoogleSignInError(
      'Firebase could not finish Google sign-in. Check your network and Google sign-in setup, then try again.',
      'native-google/firebase'
    );
  }
}
