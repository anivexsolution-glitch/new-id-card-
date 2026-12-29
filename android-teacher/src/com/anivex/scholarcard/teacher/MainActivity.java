package com.anivex.scholarcard.teacher;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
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
import androidx.credentials.exceptions.GetCredentialInterruptedException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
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

/** Secure local HTTPS origin for packaged assets. Print uses a scoped JS bridge; no external browser navigation. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int CAMERA_REQUEST = 73;
    private static final int GOOGLE_SIGN_IN_REQUEST = 74;
    private static final int MAX_PRINT_HTML_CHARS = 1_500_000;
    private WebView webView;
    private WebView printWebView;
    private FrameLayout rootLayout;
    private PermissionRequest pendingCamera;
    private boolean googleSignInBusy;
    private String pendingGoogleRequestId;
    private JavaScriptReplyProxy pendingGoogleReply;
    private String pendingGoogleClientId;
    private int googleCredentialAttempt;
    private final String[] cameraOnly = new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.parseColor("#EEF3FA"));
        getWindow().setNavigationBarColor(Color.parseColor("#EEF3FA"));
        WindowInsetsControllerCompat barsController = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        barsController.setAppearanceLightStatusBars(true);
        barsController.setAppearanceLightNavigationBars(true);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#EEF3FA"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        installGoogleSignInBridge();
        installThemeBridge();
        webView.addJavascriptInterface(new AttendancePrintBridge(), "ScholarCardAndroidPrint");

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
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        WebView.setWebContentsDebuggingEnabled(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false);

        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if (isLocal(url) && ("/".equals(url.getPath()) || "/index.html".equals(url.getPath()))) return false;
                // Only user-initiated safe web links leave this app; they never load inside it.
                if (request.hasGesture()) {
                    String scheme = url.getScheme() == null ? "" : url.getScheme();
                    String host = url.getHost() == null ? "" : url.getHost();
                    boolean allowedHttps = "https".equals(scheme) && (
                        "anivexsolution.in".equals(host)
                        || "wa.me".equals(host)
                        || "api.whatsapp.com".equals(host)
                    );
                    boolean allowedTel = "tel".equals(scheme);
                    boolean allowedWhatsApp = "whatsapp".equals(scheme);
                    if (allowedHttps || allowedTel || allowedWhatsApp) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (Exception e) { Toast.makeText(MainActivity.this, "No app available to open this link.", Toast.LENGTH_SHORT).show(); }
                    }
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
        rootLayout = root;
        root.setBackgroundColor(Color.parseColor("#EEF3FA"));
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

    private final class AttendancePrintBridge {
        @JavascriptInterface
        public void printHtml(String html, String jobName) {
            final String safeHtml = html == null ? "" : html;
            final String safeJob = sanitizePrintJobName(jobName);
            runOnUiThread(() -> printAttendanceHtml(safeHtml, safeJob));
        }
    }

    private static String sanitizePrintJobName(String jobName) {
        String cleaned = jobName == null ? "" : jobName.replaceAll("[^A-Za-z0-9 ._-]", " ").trim();
        if (cleaned.isEmpty()) cleaned = "Attendance Matrix";
        return cleaned.length() > 80 ? cleaned.substring(0, 80) : cleaned;
    }

    private void printAttendanceHtml(String html, String jobName) {
        if (isFinishing() || isDestroyed() || !isCurrentTrustedPage()) return;
        if (html.isEmpty() || html.length() > MAX_PRINT_HTML_CHARS) {
            Toast.makeText(this, "Attendance Matrix could not be prepared for printing.", Toast.LENGTH_SHORT).show();
            return;
        }
        destroyPrintWebView();
        printWebView = new WebView(this);
        WebSettings printSettings = printWebView.getSettings();
        printSettings.setJavaScriptEnabled(false);
        printSettings.setAllowFileAccess(false);
        printSettings.setAllowContentAccess(false);
        printWebView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                if (view != printWebView || isFinishing() || isDestroyed()) return;
                PrintManager printManager = (PrintManager) getSystemService(PRINT_SERVICE);
                if (printManager == null) {
                    Toast.makeText(MainActivity.this, "Android print service is unavailable.", Toast.LENGTH_SHORT).show();
                    return;
                }
                PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(jobName);
                PrintAttributes attributes = new PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4.asLandscape())
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build();
                printManager.print(jobName, adapter, attributes);
            }
        });
        printWebView.loadDataWithBaseURL("https://" + HOST + "/", html, "text/html", "UTF-8", null);
    }

    private void destroyPrintWebView() {
        if (printWebView != null) {
            printWebView.stopLoading();
            printWebView.destroy();
            printWebView = null;
        }
    }

    private void applyNativeTheme(boolean dark) {
        final int chrome = Color.parseColor(dark ? "#0B0D12" : "#EEF3FA");
        getWindow().setStatusBarColor(chrome);
        getWindow().setNavigationBarColor(chrome);
        WindowInsetsControllerCompat barsController = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        barsController.setAppearanceLightStatusBars(!dark);
        barsController.setAppearanceLightNavigationBars(!dark);
        if (webView != null) webView.setBackgroundColor(chrome);
        if (rootLayout != null) rootLayout.setBackgroundColor(chrome);
    }

    private void installThemeBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(
            webView,
            "ScholarCardNativeTheme",
            Collections.singleton("https://" + HOST),
            (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                if (!isMainFrame || view != webView || !isLocal(sourceOrigin)) return;
                try {
                    JSONObject request = new JSONObject(message.getData());
                    if (!"theme".equals(request.optString("type"))) return;
                    final boolean dark = "dark".equals(request.optString("mode"));
                    runOnUiThread(() -> applyNativeTheme(dark));
                } catch (JSONException ignored) {
                    // Ignore malformed theme messages from the embedded page.
                }
            }
        );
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
                    beginGoogleSignIn(requestId, replyProxy, 0);
                } catch (JSONException ignored) {
                    // Ignore malformed messages from the embedded page.
                }
            }
        );
    }

    private void beginGoogleSignIn(String requestId, JavaScriptReplyProxy replyProxy, int attempt) {
        if (attempt == 0 && (googleSignInBusy || isFinishing() || isDestroyed() || webView == null)) {
            postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE", "Google sign-in is already in progress.");
            return;
        }
        String resolvedClientId;
        try { resolvedClientId = getString(R.string.google_web_client_id).trim(); }
        catch (Exception ignored) { resolvedClientId = ""; }
        final String clientId = resolvedClientId;
        if (!clientId.matches("[A-Za-z0-9_-]+[.]apps[.]googleusercontent[.]com")) {
            postGoogleError(replyProxy, requestId, "GOOGLE_CONFIG_MISSING", "Google web client ID is missing from this APK.");
            return;
        }

        googleSignInBusy = true;
        pendingGoogleRequestId = requestId;
        pendingGoogleReply = replyProxy;
        pendingGoogleClientId = clientId;
        googleCredentialAttempt = attempt;
        try {
            GetCredentialRequest.Builder requestBuilder = new GetCredentialRequest.Builder();
            if (attempt == 0) {
                requestBuilder.addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).build());
            } else {
                requestBuilder.addCredentialOption(
                    new GetGoogleIdOption.Builder()
                        .setFilterByAuthorizedAccounts(false)
                        .setServerClientId(clientId)
                        .setAutoSelectEnabled(false)
                        .build()
                );
            }
            CredentialManager.create(this).getCredentialAsync(
                this,
                requestBuilder.build(),
                null,
                ContextCompat.getMainExecutor(this),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override public void onResult(GetCredentialResponse response) {
                        if (isFinishing() || isDestroyed() || !isCurrentTrustedPage()) {
                            clearGoogleSignInState();
                            return;
                        }
                        try {
                            if (!(response.getCredential() instanceof CustomCredential)) {
                                retryOrFailGoogle(requestId, replyProxy, attempt, "GOOGLE_UNAVAILABLE", "Google returned an unexpected credential.");
                                return;
                            }
                            CustomCredential credential = (CustomCredential) response.getCredential();
                            if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                                retryOrFailGoogle(requestId, replyProxy, attempt, "GOOGLE_UNAVAILABLE", "Google did not return an ID token credential.");
                                return;
                            }
                            String idToken = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
                            JSONObject payload = new JSONObject();
                            payload.put("id", requestId);
                            payload.put("ok", true);
                            payload.put("idToken", idToken);
                            replyProxy.postMessage(payload.toString());
                            clearGoogleSignInState();
                        } catch (Exception error) {
                            retryOrFailGoogle(requestId, replyProxy, attempt, "GOOGLE_UNAVAILABLE", safeMessage(error));
                        }
                    }

                    @Override public void onError(GetCredentialException error) {
                        if (isFinishing() || isDestroyed()) {
                            clearGoogleSignInState();
                            return;
                        }
                        String classified = classifyCredentialError(error);
                        String detail = credentialErrorDetail(error);
                        boolean userCancelled = "GOOGLE_CANCELLED".equals(classified) && isExplicitUserCancel(detail);
                        if (!userCancelled && attempt < 1) {
                            beginGoogleSignIn(requestId, replyProxy, attempt + 1);
                            return;
                        }
                        if (!userCancelled) {
                            startLegacyGoogleSignIn(requestId, replyProxy, clientId, classified, detail);
                            return;
                        }
                        clearGoogleSignInState();
                        if (isCurrentTrustedPage()) postGoogleError(replyProxy, requestId, classified, detail);
                    }
                }
            );
        } catch (Exception error) {
            if (attempt < 1) {
                beginGoogleSignIn(requestId, replyProxy, attempt + 1);
                return;
            }
            startLegacyGoogleSignIn(requestId, replyProxy, clientId, "GOOGLE_UNAVAILABLE", safeMessage(error));
        }
    }

    private void retryOrFailGoogle(String requestId, JavaScriptReplyProxy replyProxy, int attempt, String code, String detail) {
        if (attempt < 1) {
            beginGoogleSignIn(requestId, replyProxy, attempt + 1);
            return;
        }
        startLegacyGoogleSignIn(requestId, replyProxy, pendingGoogleClientId, code, detail);
    }

    private void startLegacyGoogleSignIn(String requestId, JavaScriptReplyProxy replyProxy, String clientId, String fallbackCode, String fallbackDetail) {
        try {
            GoogleSignInOptions options = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(clientId)
                .requestEmail()
                .build();
            GoogleSignInClient client = GoogleSignIn.getClient(this, options);
            pendingGoogleRequestId = requestId;
            pendingGoogleReply = replyProxy;
            pendingGoogleClientId = clientId;
            googleSignInBusy = true;
            client.signOut().addOnCompleteListener(this, task -> {
                try {
                    startActivityForResult(client.getSignInIntent(), GOOGLE_SIGN_IN_REQUEST);
                } catch (Exception error) {
                    clearGoogleSignInState();
                    if (isCurrentTrustedPage()) {
                        postGoogleError(replyProxy, requestId, fallbackCode, firstNonEmpty(safeMessage(error), fallbackDetail));
                    }
                }
            });
        } catch (Exception error) {
            clearGoogleSignInState();
            if (isCurrentTrustedPage()) {
                postGoogleError(replyProxy, requestId, fallbackCode, firstNonEmpty(safeMessage(error), fallbackDetail));
            }
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != GOOGLE_SIGN_IN_REQUEST) return;
        String requestId = pendingGoogleRequestId;
        JavaScriptReplyProxy replyProxy = pendingGoogleReply;
        clearGoogleSignInState();
        if (requestId == null || replyProxy == null || isFinishing() || isDestroyed() || !isCurrentTrustedPage()) return;
        try {
            GoogleSignInAccount account = GoogleSignIn.getSignedInAccountFromIntent(data).getResult(ApiException.class);
            String idToken = account == null ? null : account.getIdToken();
            if (idToken == null || idToken.isEmpty()) {
                postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE", "Google did not return a sign-in credential.");
                return;
            }
            JSONObject payload = new JSONObject();
            payload.put("id", requestId);
            payload.put("ok", true);
            payload.put("idToken", idToken);
            replyProxy.postMessage(payload.toString());
        } catch (ApiException error) {
            int status = error.getStatusCode();
            if (status == GoogleSignInStatusCodes.SIGN_IN_CANCELLED || status == CommonStatusCodes.CANCELED || resultCode == RESULT_CANCELED && data == null) {
                postGoogleError(replyProxy, requestId, "GOOGLE_CANCELLED", "Google sign-in was cancelled.");
                return;
            }
            if (status == CommonStatusCodes.DEVELOPER_ERROR || status == 10 || status == 12500 || status == GoogleSignInStatusCodes.SIGN_IN_FAILED) {
                postGoogleError(
                    replyProxy,
                    requestId,
                    "GOOGLE_DEVELOPER_ERROR",
                    "Google Sign-In rejected this APK (status " + status + "). Register package com.anivex.scholarcard.teacher and this build's SHA-1 in Firebase Console, then try again."
                );
                return;
            }
            if (status == CommonStatusCodes.NETWORK_ERROR) {
                postGoogleError(replyProxy, requestId, "GOOGLE_NETWORK", "Google sign-in could not reach Google Play services.");
                return;
            }
            postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE", "Google sign-in failed with status " + status + ".");
        } catch (Exception error) {
            postGoogleError(replyProxy, requestId, "GOOGLE_UNAVAILABLE", safeMessage(error));
        }
    }

    private String classifyCredentialError(GetCredentialException error) {
        String detail = credentialErrorDetail(error);
        if (looksLikeConfigurationFailure(detail)
            || error instanceof GetCredentialProviderConfigurationException
            || error instanceof GetCredentialUnsupportedException) {
            return "GOOGLE_CONFIG";
        }
        if (error instanceof NoCredentialException) return "GOOGLE_NO_CREDENTIAL";
        if (error instanceof GetCredentialInterruptedException) return "GOOGLE_INTERRUPTED";
        if (error instanceof GetCredentialCancellationException && !looksLikeConfigurationFailure(detail)) {
            return "GOOGLE_CANCELLED";
        }
        return "GOOGLE_UNAVAILABLE";
    }

    private static boolean looksLikeConfigurationFailure(String detail) {
        if (detail == null) return false;
        String text = detail.toLowerCase();
        return text.contains("developer")
            || text.contains("10:")
            || text.contains("12500")
            || text.contains("28444")
            || text.contains("[16]")
            || text.contains(" 16:")
            || text.contains("sha-1")
            || text.contains("sha1")
            || text.contains("not set up")
            || text.contains("console is not")
            || text.contains("cannot find a matching credential")
            || text.contains("unregistered")
            || text.contains("package name")
            || text.contains("oauth");
    }

    private static boolean isExplicitUserCancel(String detail) {
        if (detail == null) return false;
        String text = detail.toLowerCase();
        if (looksLikeConfigurationFailure(detail)) return false;
        return text.contains("user cancelled")
            || text.contains("user canceled")
            || text.contains("cancelled by the user")
            || text.contains("canceled by the user")
            || text.contains("activity is cancelled")
            || text.contains("activity is canceled");
    }

    private static String credentialErrorDetail(GetCredentialException error) {
        String type = error.getType() == null ? error.getClass().getSimpleName() : error.getType();
        String message = error.getMessage() == null ? "" : error.getMessage().trim();
        return message.isEmpty() ? type : type + ": " + message;
    }

    private void postGoogleError(JavaScriptReplyProxy replyProxy, String requestId, String code) {
        postGoogleError(replyProxy, requestId, code, null);
    }

    private void postGoogleError(JavaScriptReplyProxy replyProxy, String requestId, String code, String message) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("id", requestId);
            payload.put("ok", false);
            payload.put("code", code);
            if (message != null && !message.trim().isEmpty()) payload.put("message", message.trim());
            replyProxy.postMessage(payload.toString());
        } catch (Exception ignored) { }
    }

    private void clearGoogleSignInState() {
        googleSignInBusy = false;
        pendingGoogleRequestId = null;
        pendingGoogleReply = null;
        pendingGoogleClientId = null;
        googleCredentialAttempt = 0;
    }

    private static String safeMessage(Exception error) {
        return error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
    }

    private static String firstNonEmpty(String first, String second) {
        if (first != null && !first.trim().isEmpty()) return first.trim();
        return second;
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
        if (webView != null && !googleSignInBusy) {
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
        destroyPrintWebView();
        if (webView != null) { webView.stopLoading(); webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
