package au.lotwise.member;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Insets;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.util.Set;

public final class MainActivity extends Activity {
    private final String origin = "https://" + BuildConfig.HOST;
    private WebView web;
    private Button lock, retry;
    private boolean prompting;
    private String destination;
    private ValueCallback<Uri[]> photo;
    private CancellationSignal prompt;

    private boolean local(Uri u) {
        return u != null && "https".equals(u.getScheme()) && BuildConfig.HOST.equals(u.getEncodedAuthority());
    }
    // Rebuild incoming links from known routes. Never import credentials or arbitrary redirects.
    private String launch(Uri u) {
        if (local(u)) {
            String path = u.getEncodedPath();
            if (path != null && Set.of("/samples", "/updates", "/orders").contains(path)) return origin + path;
            String id = u.getQueryParameter("id");
            if ("/product".equals(path) && id != null && id.matches("[A-Za-z0-9_-]{1,80}"))
                return origin + path + "?id=" + id;
        }
        return origin + "/browse";
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        destination = launch(getIntent().getData());
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setDecorFitsSystemWindows(false);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xffc6a06d);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
            view.setPadding(i.left, i.top, i.right, i.bottom);
            return insets;
        });
        LinearLayout bar = new LinearLayout(this);
        root.addView(bar);
        for (String label : new String[]{"Back", "Updates", "Refresh"}) {
            Button button = new Button(this);
            button.setText(label);
            button.setAllCaps(false);
            button.setOnClickListener(v -> {
                if (lock.isShown()) return;
                if (label.equals("Back")) goBack();
                else if (label.equals("Updates")) web.loadUrl(origin + "/updates");
                else refresh();
            });
            bar.addView(button, new LinearLayout.LayoutParams(0, -2, 1));
        }
        lock = new Button(this);
        lock.setText("Unlock Lotwise");
        lock.setOnClickListener(v -> unlock());
        root.addView(lock, new LinearLayout.LayoutParams(-1, 0, 1));
        retry = new Button(this);
        retry.setText("Couldn’t connect. Try again");
        retry.setVisibility(View.GONE);
        retry.setOnClickListener(v -> { if (!lock.isShown()) refresh(); });
        root.addView(retry);
        web = new WebView(this);
        web.setVisibility(View.GONE);
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                return r.isForMainFrame() && !local(r.getUrl());
            }
            @Override public void onReceivedError(WebView w, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) retry.setVisibility(View.VISIBLE);
            }
        });
        // Use the system photo chooser for on-device label reading. No blanket storage permission.
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> result, FileChooserParams p) {
                if (lock.isShown() || photo != null || w.getUrl() == null || !local(Uri.parse(w.getUrl()))) return false;
                photo = result;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
                try { startActivityForResult(pick, 43); }
                catch (android.content.ActivityNotFoundException e) { photo = null; result.onReceiveValue(null); }
                return true;
            }
        });
        if (android.os.Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::goBack);
        setContentView(root);
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == 43 && photo != null) {
            Uri file = data == null ? null : data.getData();
            photo.onReceiveValue(result == RESULT_OK && file != null && "content".equals(file.getScheme()) ? new Uri[]{file} : null);
            photo = null;
        }
    }
    private void refresh() {
        retry.setVisibility(View.GONE);
        if (web.getUrl() == null) web.loadUrl(destination); else web.reload();
    }
    private void goBack() {
        if (!lock.isShown() && web.canGoBack()) web.goBack(); else finish();
    }
    @Override public void onBackPressed() { goBack(); }
    private void showWeb() {
        prompting = false;
        lock.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        if (web.getUrl() == null) web.loadUrl(destination);
    }
    private void unlock() {
        if (prompting || lock.getVisibility() == View.GONE) return;
        if (!getSystemService(KeyguardManager.class).isDeviceSecure()) { showWeb(); return; }
        prompting = true;
        prompt = new CancellationSignal();
        new BiometricPrompt.Builder(this).setTitle("Unlock Lotwise")
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
            .build().authenticate(prompt, getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { showWeb(); }
                @Override public void onAuthenticationError(int code, CharSequence msg) { prompting = false; }
            });
    }
    @Override protected void onResume() { super.onResume(); unlock(); }
    @Override protected void onStop() {
        super.onStop();
        lock.setVisibility(View.VISIBLE);
        web.setVisibility(View.GONE);
    }
    @Override protected void onDestroy() {
        if (prompt != null) prompt.cancel();
        if (photo != null) photo.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }
}
