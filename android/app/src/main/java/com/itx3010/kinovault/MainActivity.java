package com.itx3010.kinovault;

import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.io.IOException;
import org.mozilla.geckoview.ContentBlocking;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoRuntimeSettings;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSessionSettings;
import org.mozilla.geckoview.GeckoView;

public class MainActivity extends AppCompatActivity {
    private static final String TAG = "KinoVaultGecko";
    private static GeckoRuntime sharedRuntime;

    private GeckoView geckoView;
    private GeckoSession session;
    private LocalAssetServer assetServer;
    private boolean inFullScreen;
    private boolean canGoBack;

    private static synchronized GeckoRuntime getOrCreateRuntime(MainActivity activity) {
        if (sharedRuntime == null) {
            ContentBlocking.Settings blocking = new ContentBlocking.Settings.Builder()
                .antiTracking(ContentBlocking.AntiTracking.DEFAULT)
                .safeBrowsing(ContentBlocking.SafeBrowsing.DEFAULT)
                .build();

            GeckoRuntimeSettings settings = new GeckoRuntimeSettings.Builder()
                .contentBlocking(blocking)
                .allowInsecureConnections(GeckoRuntimeSettings.ALLOW_ALL)
                .consoleOutput(true)
                .build();

            sharedRuntime = GeckoRuntime.create(activity.getApplicationContext(), settings);
        }
        return sharedRuntime;
    }

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#141414"));
        getWindow().setNavigationBarColor(Color.parseColor("#141414"));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        setContentView(R.layout.activity_main);
        geckoView = findViewById(R.id.geckoview);
        geckoView.requestFocus();

        assetServer = new LocalAssetServer(getAssets());
        String baseUrl;
        try {
            baseUrl = assetServer.start();
        } catch (IOException e) {
            Log.e(TAG, "Failed to start local asset server", e);
            finish();
            return;
        }

        GeckoSessionSettings sessionSettings = new GeckoSessionSettings.Builder()
            .usePrivateMode(false)
            .allowJavascript(true)
            .build();

        session = new GeckoSession(sessionSettings);

        session.setContentDelegate(new GeckoSession.ContentDelegate() {
            @Override
            public void onFullScreen(@NonNull GeckoSession s, boolean fullScreen) {
                inFullScreen = fullScreen;
                runOnUiThread(() -> setSystemBarsVisible(!fullScreen));
            }
        });

        session.setNavigationDelegate(new GeckoSession.NavigationDelegate() {
            @Override
            public void onCanGoBack(@NonNull GeckoSession s, boolean canBack) {
                canGoBack = canBack;
            }

            @Nullable
            @Override
            public GeckoResult<GeckoSession> onNewSession(
                @NonNull GeckoSession s,
                @NonNull String uri
            ) {
                return GeckoResult.fromValue(null);
            }
        });

        session.setPermissionDelegate(new GeckoSession.PermissionDelegate() {
            @Nullable
            @Override
            public GeckoResult<Integer> onContentPermissionRequest(
                @NonNull GeckoSession s,
                @NonNull ContentPermission perm
            ) {
                int type = perm.permission;
                if (
                    type == PERMISSION_AUTOPLAY_AUDIBLE
                        || type == PERMISSION_AUTOPLAY_INAUDIBLE
                        || type == PERMISSION_MEDIA_KEY_SYSTEM_ACCESS
                        || type == PERMISSION_STORAGE_ACCESS
                ) {
                    return GeckoResult.fromValue(ContentPermission.VALUE_ALLOW);
                }
                return GeckoResult.fromValue(ContentPermission.VALUE_DENY);
            }
        });

        session.open(getOrCreateRuntime(this));
        geckoView.setSession(session);
        session.loadUri(baseUrl);
    }

    private void setSystemBarsVisible(boolean visible) {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            getWindow(),
            getWindow().getDecorView()
        );
        if (controller == null) return;
        controller.setSystemBarsBehavior(
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        );
        if (visible) {
            controller.show(WindowInsetsCompat.Type.systemBars());
        } else {
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (inFullScreen && session != null) {
            session.exitFullScreen();
            return;
        }
        if (canGoBack && session != null) {
            session.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (geckoView != null) {
            geckoView.releaseSession();
        }
        if (session != null) {
            session.close();
            session = null;
        }
        if (assetServer != null) {
            assetServer.stop();
            assetServer = null;
        }
        super.onDestroy();
    }
}
