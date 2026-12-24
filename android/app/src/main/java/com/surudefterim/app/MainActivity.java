package com.surudefterim.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.core.content.FileProvider;

import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;

/** Uygulama dosyalarını cihazdan sunan WebView kabuğu. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int REQ_FILE = 1, REQ_SAVE = 2, REQ_NOTIFY = 3, REQ_LOCATION = 4, REQ_GOOGLE = 5;
    private static final List<String> OUTSIDE = Arrays.asList("https", "tel", "mailto", "otpauth");

    private WebView web;
    private FrameLayout root;
    private ValueCallback<Uri[]> fileCallback;
    private File cameraFile;
    private GeolocationPermissions.Callback locationCallback;
    private String locationOrigin;
    private ConnectivityManager.NetworkCallback networkCallback;
    private Billing billing; // yalnız sayfa isterse (abonelik açıksa) kurulur
    private String googleReturn; // Google girişinden dönüş: {"id":..,"r":..,"e":..}; sayfa bir kez alır

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.brand));
        root.addView(web);
        // Android 15+ kenardan kenara çizim: sistem çubukları ve klavye için boşluk bırak
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets i = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        // hava durumu hizmeti (MET Norway) uygulamanın kendini tanıtmasını ister
        s.setUserAgentString(s.getUserAgentString() + " MyFarmManager/" + getString(R.string.version_name)
                + " " + getString(R.string.contact));
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        watchNetwork();
        takeReturn(getIntent());
        web.loadUrl("https://" + HOST + "/index.html");
    }

    /** myfarmmanager://google?id=..&r=.. : tarayıcıda Google hesabı seçilince uygulamaya dönüş. Değerler yalnız harf/rakam/-/_ olabilir. */
    private void takeReturn(Intent intent) {
        Uri u = intent == null ? null : intent.getData();
        if (u == null || !"myfarmmanager".equals(u.getScheme()) || !"google".equals(u.getHost())) return;
        String id = u.getQueryParameter("id"), r = u.getQueryParameter("r"), e = u.getQueryParameter("e");
        if (id == null || !id.matches("[A-Za-z0-9_-]{8,200}")) return;
        if (r != null && !r.matches("[A-Za-z0-9_-]{8,200}")) return;
        try {
            JSONObject o = new JSONObject().put("id", id);
            if (r != null) o.put("r", r);
            if (e != null) o.put("e", 1);
            googleReturn = o.toString();
        } catch (org.json.JSONException ignored) { }
        intent.setData(null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        takeReturn(intent);
        if (googleReturn != null && web != null) web.evaluateJavascript("window.onGoogleReturn && window.onGoogleReturn()", null);
    }

    private void watchNetwork() {
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        web.setNetworkAvailable(cm.getActiveNetwork() != null);
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { runOnUiThread(() -> web.setNetworkAvailable(true)); }
            @Override public void onLost(Network n) { runOnUiThread(() -> web.setNetworkAvailable(false)); }
        };
        cm.registerDefaultNetworkCallback(networkCallback);
    }

    private Billing billing() {
        if (billing == null) {
            billing = new Billing(this, result -> web.evaluateJavascript(
                    "window.onBilling && window.onBilling(" + result + ")", null));
        }
        return billing;
    }

    @Override
    protected void onResume() {
        super.onResume();
        // uygulama dışında yapılan satın alma ve iptaller
        if (billing != null) billing.purchases();
    }

    @Override
    protected void onDestroy() {
        if (billing != null) billing.close();
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(networkCallback);
        web.destroy();
        super.onDestroy();
    }

    private void handleBack() {
        web.evaluateJavascript("window.appBack ? window.appBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    @SuppressLint({"GestureBackNavigation", "MissingSuperCall"})
    public void onBackPressed() {
        handleBack();
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (!HOST.equals(u.getHost())) return null; // eşitleme sunucusu
            String path = u.getPath() == null ? "" : u.getPath().replaceFirst("^/", "");
            try {
                InputStream in = getAssets().open(path);
                return new WebResourceResponse(mime(path), "UTF-8", in);
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        new HashMap<>(), new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (HOST.equals(request.getUrl().getHost())) return false;
            // yalnız bilinen bağlantı türleri başka uygulamaya verilir (intent:, file: vb. engellenir)
            String scheme = request.getUrl().getScheme();
            if (scheme == null || !OUTSIDE.contains(scheme.toLowerCase(Locale.ROOT))) return true;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()));
            } catch (ActivityNotFoundException ignored) { }
            return true;
        }
    }

    /** Üst boşluk bir renk, geri kalanı başka renk. */
    private class Bars extends Drawable {
        private final Paint paint = new Paint();
        private final int upper, lower;

        Bars(int upper, int lower) {
            this.upper = upper;
            this.lower = lower;
        }

        @Override public void draw(Canvas canvas) {
            paint.setColor(lower);
            canvas.drawRect(getBounds(), paint);
            paint.setColor(upper);
            canvas.drawRect(0, 0, getBounds().width(), root.getPaddingTop(), paint);
        }

        @Override public void setAlpha(int alpha) { }
        @Override public void setColorFilter(ColorFilter filter) { }
        @Override public int getOpacity() { return PixelFormat.OPAQUE; }
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".pdf")) return "application/pdf";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == REQ_LOCATION && locationCallback != null) {
            boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            locationCallback.invoke(locationOrigin, granted, false);
            locationCallback = null;
        }
    }

    private class Chrome extends WebChromeClient {
        /** Yalnız yaklaşık konum, kullanıcı hava durumu ekranında isterse. */
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!HOST.equals(Uri.parse(origin).getHost())) {
                callback.invoke(origin, false, false);
            } else if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED) {
                callback.invoke(origin, true, false);
            } else {
                locationCallback = callback;
                locationOrigin = origin;
                requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
            }
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            cameraFile = null;
            boolean image = false;
            for (String type : params.getAcceptTypes()) image |= type.startsWith("image/");

            Intent pick = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(image ? "image/*" : "*/*");
            Intent chooser = Intent.createChooser(pick, null);
            if (image) {
                File dir = new File(getCacheDir(), "camera");
                dir.mkdirs();
                cameraFile = new File(dir, "photo.jpg");
                cameraFile.delete();
                Uri out = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", cameraFile);
                Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, out);
                camera.setClipData(ClipData.newRawUri("", out));
                camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
            }
            try {
                startActivityForResult(chooser, REQ_FILE);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    private File exportFile() {
        return new File(getCacheDir(), "export.tmp");
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == REQ_FILE && fileCallback != null) {
            Uri[] uris = null;
            if (result == RESULT_OK) {
                if (data != null && data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                } else if (cameraFile != null && cameraFile.length() > 0) {
                    uris = new Uri[]{FileProvider.getUriForFile(this, getPackageName() + ".files", cameraFile)};
                }
            }
            fileCallback.onReceiveValue(uris);
            fileCallback = null;
        } else if (request == REQ_GOOGLE) {
            String token = null, err = result == RESULT_CANCELED ? "cancel" : "fail";
            try {
                com.google.android.gms.auth.api.signin.GoogleSignInAccount acc = com.google.android.gms.auth.api.signin.GoogleSignIn
                        .getSignedInAccountFromIntent(data).getResult(com.google.android.gms.common.api.ApiException.class);
                token = acc.getIdToken();
            } catch (com.google.android.gms.common.api.ApiException e) {
                err = e.getStatusCode() == 12501 ? "cancel" : "fail:" + e.getStatusCode();
            }
            web.evaluateJavascript("window.onGoogleToken && window.onGoogleToken(" + (token == null ? "null" : JSONObject.quote(token))
                    + "," + JSONObject.quote(token == null ? err : "") + ")", null);
        } else if (request == REQ_SAVE) {
            if (result == RESULT_OK && data != null && data.getData() != null) {
                try (InputStream in = new FileInputStream(exportFile());
                     OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                    Toast.makeText(this, "✓", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "✗", Toast.LENGTH_LONG).show();
                }
            }
            exportFile().delete();
        }
    }

    private void scanned(String value, boolean failed) {
        String arg = value == null ? "null" : JSONObject.quote(value);
        web.evaluateJavascript("window.onScan && window.onScan(" + arg + "," + failed + ")", null);
    }

    /** Sayfadan çağrılan işlevler. Yalnız uygulamanın kendi sayfası yüklenir. */
    private class Bridge {
        /** Google girişinden dönüş bilgisini bir kez verir (yoksa boş metin). */
        @JavascriptInterface
        public String takeGoogleReturn() {
            String g = googleReturn;
            googleReturn = null;
            return g == null ? "" : g;
        }

        @JavascriptInterface
        public void saveFile(String name, String mimeType, String base64) {
            try (FileOutputStream out = new FileOutputStream(exportFile())) {
                out.write(Base64.decode(base64, Base64.DEFAULT));
            } catch (IOException e) {
                return;
            }
            runOnUiThread(() -> {
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mimeType)
                        .putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(create, REQ_SAVE);
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "✗", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void print(String title) {
            runOnUiThread(() -> getSystemService(PrintManager.class).print(
                    title,
                    web.createPrintDocumentAdapter(title),
                    new PrintAttributes.Builder()
                            .setMediaSize(PrintAttributes.MediaSize.ISO_A4.asLandscape())
                            .build()));
        }

        @JavascriptInterface
        public void shareText(String text) {
            if (text == null || text.length() > 2000) return;
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(send, null));
            });
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finishAffinity());
        }

        @JavascriptInterface
        public void requestNotifications() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
                }
            });
        }

        /** Uygulama içi tema seçimine göre sistem çubuklarını boyar. */
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void setBars(String top, String bottom, boolean dark) {
            runOnUiThread(() -> {
                int upper, lower;
                try {
                    upper = Color.parseColor(top);
                    lower = Color.parseColor(bottom);
                } catch (IllegalArgumentException | StringIndexOutOfBoundsException e) {
                    return;
                }
                if (Build.VERSION.SDK_INT >= 30) {
                    root.setBackground(new Bars(upper, lower));
                    WindowInsetsController c = getWindow().getInsetsController();
                    if (c != null) {
                        // koyu temada üst çubuk açık renklidir: üstte koyu, altta açık simge
                        c.setSystemBarsAppearance(
                                dark ? WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                        : WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
                    }
                }
                if (Build.VERSION.SDK_INT < 35) {
                    getWindow().setStatusBarColor(upper);
                    getWindow().setNavigationBarColor(Build.VERSION.SDK_INT >= 30 ? lower : Color.BLACK);
                }
            });
        }

        /** Yüklü uygulamanın gerçek imza sertifikası SHA-1 (Google Cloud'daki Android istemcisiyle aynı olmalı). */
        @JavascriptInterface
        public String signingSha1() {
            try {
                android.content.pm.Signature[] sigs;
                if (Build.VERSION.SDK_INT >= 28) {
                    sigs = getPackageManager().getPackageInfo(getPackageName(), android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES)
                            .signingInfo.getApkContentsSigners();
                } else {
                    sigs = getPackageManager().getPackageInfo(getPackageName(), android.content.pm.PackageManager.GET_SIGNATURES).signatures;
                }
                byte[] d = java.security.MessageDigest.getInstance("SHA-1").digest(sigs[0].toByteArray());
                StringBuilder sb = new StringBuilder();
                for (byte b : d) sb.append(sb.length() > 0 ? ":" : "").append(String.format("%02X", b));
                return sb + " (" + getPackageName() + ")";
            } catch (Exception e) {
                return "";
            }
        }

        /** Cihazdaki Google hesabını seçtirir; Google'ın imzalı kimlik belirteci window.onGoogleToken(token, hata) ile döner. */
        @JavascriptInterface
        public void googleSignIn(String webClientId) {
            if (webClientId == null || !webClientId.matches("[A-Za-z0-9._-]{10,200}")) return;
            runOnUiThread(() -> {
                com.google.android.gms.auth.api.signin.GoogleSignInOptions gso = new com.google.android.gms.auth.api.signin.GoogleSignInOptions
                        .Builder(com.google.android.gms.auth.api.signin.GoogleSignInOptions.DEFAULT_SIGN_IN)
                        .requestIdToken(webClientId).requestEmail().build();
                com.google.android.gms.auth.api.signin.GoogleSignInClient c = com.google.android.gms.auth.api.signin.GoogleSignIn.getClient(MainActivity.this, gso);
                // her seferinde hesap seçtirmek için önceki seçimi temizle
                c.signOut().addOnCompleteListener(t -> startActivityForResult(c.getSignInIntent(), REQ_GOOGLE));
            });
        }

        /** Google kod tarayıcısı: kamera izni gerektirmez, sonuç window.onScan ile döner. */
        @JavascriptInterface
        public void scan() {
            runOnUiThread(() -> {
                // otomatik yakınlaştırma açılmaz: açılırsa kitaplık Google'a ek tanılama verisi gönderir
                GmsBarcodeScanning.getClient(MainActivity.this).startScan()
                        .addOnSuccessListener(code -> scanned(code.getRawValue(), false))
                        .addOnCanceledListener(() -> scanned(null, false))
                        .addOnFailureListener(e -> scanned(null, true));
            });
        }

        @JavascriptInterface
        public void billingQuery(String productIds) {
            runOnUiThread(() -> billing().query(productIds));
        }

        @JavascriptInterface
        public void billingBuy(String productId, String basePlan) {
            runOnUiThread(() -> billing().buy(productId, basePlan));
        }

        @JavascriptInterface
        public void scheduleReminders(String json) {
            Reminders.schedule(getApplicationContext(), json);
        }
    }
}
