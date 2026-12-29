package com.anivex.scholarcard.teacher;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/** Secure local HTTPS origin for packaged assets, no JS bridge or external browser navigation. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int CAMERA_REQUEST = 73;
    private WebView webView;
    private PermissionRequest pendingCamera;
    private boolean googleSignInBusy;
    private final String[] cameraOnly = new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.WHITE);
        getWindow().setNavigationBarColor(Color.WHITE);
        WindowInsetsControllerCompat barsController = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        barsController.setAppearanceLightStatusBars(true);
        barsController.setAppearanceLightNavigationBars(true);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        installGoogleSignInBridge();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSaveFormData(false);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(false); // Camera preview is muted and starts only from explicit user tap.
        settings.setSafeBrowsingEnabled(true);
        WebView.setWebContentsDebuggingEnabled(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false);

        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if (isLocal(url) && ("/".equals(url.getPath()) || "/index.html".equals(url.getPath()))) return false;
                // Only user-initiated safe web links leave this app; they never load inside it.
                if (request.hasGesture() && "https".equals(url.getScheme()) && "anivexsolution.in".equals(url.getHost())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (Exception e) { Toast.makeText(MainActivity.this, "No browser available.", Toast.LENGTH_SHORT).show(); }
                }
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!isLocal(url)) return null; // Firebase HTTPS service requests only; cleartext disabled by manifest.
                String path = url.getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                if (!"GET".equals(request.getMethod()) || path.contains("..") || path.contains("\\") || !path.matches("/[A-Za-z0-9_./-]+")) return errorResponse();
                if (!path.equals("/index.html") && !path.startsWith("/assets/") && !path.matches("/[A-Za-z0-9_-]+\\.(png|svg|ico|webp|jpg|jpeg)")) return errorResponse();
                try {
                    InputStream bytes = getAssets().open("www" + path);
                    Map<String,String> headers = new HashMap<>();
                    headers.put("X-Content-Type-Options", "nosniff");
                    headers.put("Cache-Control", "no-store");
                    headers.put("Referrer-Policy", "no-referrer");
                    if (path.endsWith(".html")) {
                        headers.put("Content-Security-Policy", "default-src 'self' https: data: blob:;script-src 'self';style-src 'self' 'unsafe-inline' https:;img-src 'self' https: data: blob:;connect-src 'self' https: wss:;font-src 'self' https: data:;frame-src https:;object-src 'none';base-uri 'none';form-action 'self';media-src 'self' blob:;worker-src 'self' blob:;frame-ancestors 'none'");
                        headers.put("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
                    }
                    return new WebResourceResponse(mime(path), "UTF-8", 200, "OK", headers, bytes);
                } catch (Exception e) { return errorResponse(); }
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) { handler.cancel(); }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!isLocal(request.getOrigin()) || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) { request.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { request.grant(cameraOnly); return; }
                    if (pendingCamera != null) { request.deny(); return; }
                    pendingCamera = request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_REQUEST);
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                runOnUiThread(() -> { if (pendingCamera == request) pendingCamera = null; });
            }
        });
        webView.setDownloadListener((url, userAgent, disposition, mimetype, length) ->
            Toast.makeText(this, "Downloads are disabled for teacher privacy.", Toast.LENGTH_SHORT).show());
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        root.setFitsSystemWindows(true);
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()
            );
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);
        ViewCompat.requestApplyInsets(root);
        webView.loadUrl(START);
    }

    private void installGoogleSignInBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(
            webView,
            "ScholarCardNativeGoogleSignIn",
            Collections.singleton("https://" + HOST),
            (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                if (!isMainFrame || view != webView || !isLocal(sourceOrigin)) return;
                try {
                    JSONObject request = new JSONObject(message.getData());
                    String requestId = request.optString("id", "");
                    if (!requestId.matches("[A-Za-z0-9_-]{1,80}")) return;
                    if (!"google_sign_in".equals(request.optString("type"))) {
                        postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE");
                        return;
                    }
                    beginGoogleSignIn(requestId, replyProxy);
                } catch (JSONException ignored) {
                    // Ignore malformed messages from the embedded page.
                }
            }
        );
    }

    private void beginGoogleSignIn(String requestId, JavaScriptReplyProxy replyProxy) {
        if (googleSignInBusy || isFinishing() || isDestroyed() || webView == null) {
            postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE");
            return;
        }
        String clientId;
        try { clientId = getString(R.string.google_web_client_id).trim(); }
        catch (Exception ignored) { clientId = ""; }
        if (!clientId.matches("[A-Za-z0-9_-]+[.]apps[.]googleusercontent[.]com")) {
            postGoogleError(replyProxy, requestId, "GOOGLE_CONFIG_MISSING");
            return;
        }

        googleSignInBusy = true;
        try {
            GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(clientId).build();
            GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
            CredentialManager.create(this).getCredentialAsync(
                this,
                request,
                null,
                ContextCompat.getMainExecutor(this),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override public void onResult(GetCredentialResponse response) {
                        googleSignInBusy = false;
                        if (isFinishing() || isDestroyed() || !isCurrentTrustedPage()) return;
                        try {
                            if (!(response.getCredential() instanceof CustomCredential)) {
                                postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE");
                                return;
                            }
                            CustomCredential credential = (CustomCredential) response.getCredential();
                            if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                                postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE");
                                return;
                            }
                            String idToken = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
                            JSONObject payload = new JSONObject();
                            payload.put("id", requestId);
                            payload.put("ok", true);
                            payload.put("idToken", idToken);
                            replyProxy.postMessage(payload.toString());
                        } catch (Exception ignored) {
                            postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE");
                        }
                    }

                    @Override public void onError(GetCredentialException error) {
                        googleSignInBusy = false;
                        if (isFinishing() || isDestroyed() || !isCurrentTrustedPage()) return;
                        String code = error instanceof GetCredentialCancellationException ? "GOOGLE_CANCELLED"
                            : error instanceof NoCredentialException ? "GOOGLE_NO_CREDENTIAL" : "GOOGLE_UNAVAILABLE";
                        postGoogleError(replyProxy, requestId, code);
                    }
                }
            );
        } catch (Exception ignored) {
            googleSignInBusy = false;
            postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE");
        }
    }

    private void postGoogleError(JavaScriptReplyProxy replyProxy, String requestId, String code) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("id", requestId);
            payload.put("ok", false);
            payload.put("code", code);
            replyProxy.postMessage(payload.toString());
        } catch (Exception ignored) { }
    }

    private boolean isCurrentTrustedPage() {
        if (webView == null || webView.getUrl() == null) return false;
        return isLocal(Uri.parse(webView.getUrl()));
    }

    private static boolean isLocal(Uri url) {
        return url != null && "https".equals(url.getScheme()) && HOST.equals(url.getHost())
            && (url.getPort() == -1 || url.getPort() == 443) && url.getUserInfo() == null;
    }
    private static WebResourceResponse errorResponse() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }
    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code == CAMERA_REQUEST && pendingCamera != null) {
            PermissionRequest r = pendingCamera; pendingCamera = null;
            if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED && isLocal(r.getOrigin())) r.grant(cameraOnly);
            else r.deny();
        }
    }
    @Override protected void onPause() {
        if (webView != null) {
            webView.evaluateJavascript("window.dispatchEvent(new Event('scholarcard-app-paused'))", null);
            webView.onPause();
        }
        super.onPause();
    }
    @Override protected void onResume() { super.onResume(); if (webView != null) webView.onResume(); }
    @Override public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("(function(){const a=document.querySelector('[aria-label=\"Attendance Module Tabs\"] [aria-label=\"Overview\"]');if(a&&(a.getAttribute('aria-current')!=='page'||document.querySelector('h1')?.textContent==='QR Gate Scanner')){a.click();return true;}const c=document.querySelector('button[aria-label=\"Stop Camera\"]');if(c){c.click();return true;}return false;})()", result -> {
                if (!"true".equals(result)) finish();
            });
        } else finish();
    }
    @Override protected void onDestroy() {
        if (pendingCamera != null) { pendingCamera.deny(); pendingCamera = null; }
        if (webView != null) { webView.stopLoading(); webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
