package com.shatterhand.remastered.byor;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final int ROM_PICKER_REQ = 2001;
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean axisLeft, axisRight, axisUp, axisDown;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        enableImmersiveMode();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#060912"));
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                startActivityForResult(Intent.createChooser(intent, "Seleccionar archivo ROM (.nes)"), ROM_PICKER_REQ);
                return true;
            }
        });

        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            webView.evaluateJavascript("window.onAndroidLifecycle && window.onAndroidLifecycle('pause');", null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        enableImmersiveMode();
        if (webView != null) {
            webView.evaluateJavascript("window.onAndroidLifecycle && window.onAndroidLifecycle('resume');", null);
        }
    }

    // Universal native Android handheld gamepad KeyEvent interception (Anbernic, Retroid, AYN, Powkiddy, etc.)
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        String mapped = mapKeyCode(keyCode);
        if (mapped != null) {
            if (event.getRepeatCount() == 0) {
                boolean down = (event.getAction() == KeyEvent.ACTION_DOWN);
                if (webView != null) {
                    webView.evaluateJavascript(
                        "window.onNativeGamepadButton && window.onNativeGamepadButton('" + mapped + "'," + down + ");",
                        null
                    );
                }
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    // Universal native Android analog stick & HAT D-Pad interception
    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if ((event.getSource() & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK
            && event.getAction() == MotionEvent.ACTION_MOVE) {
            float x = event.getAxisValue(MotionEvent.AXIS_X);
            float y = event.getAxisValue(MotionEvent.AXIS_Y);
            float hx = event.getAxisValue(MotionEvent.AXIS_HAT_X);
            float hy = event.getAxisValue(MotionEvent.AXIS_HAT_Y);

            boolean left = (x < -0.45f) || (hx < -0.45f);
            boolean right = (x > 0.45f) || (hx > 0.45f);
            boolean up = (y < -0.45f) || (hy < -0.45f);
            boolean down = (y > 0.45f) || (hy > 0.45f);

            emitAxisChange("LEFT", axisLeft, left);   axisLeft = left;
            emitAxisChange("RIGHT", axisRight, right); axisRight = right;
            emitAxisChange("UP", axisUp, up);         axisUp = up;
            emitAxisChange("DOWN", axisDown, down);   axisDown = down;
            return true;
        }
        return super.dispatchGenericMotionEvent(event);
    }

    private void emitAxisChange(String dir, boolean prev, boolean next) {
        if (prev != next && webView != null) {
            webView.evaluateJavascript(
                "window.onNativeGamepadButton && window.onNativeGamepadButton('" + dir + "'," + next + ");",
                null
            );
        }
    }

    private String mapKeyCode(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:     return "UP";
            case KeyEvent.KEYCODE_DPAD_DOWN:   return "DOWN";
            case KeyEvent.KEYCODE_DPAD_LEFT:   return "LEFT";
            case KeyEvent.KEYCODE_DPAD_RIGHT:  return "RIGHT";
            case KeyEvent.KEYCODE_BUTTON_A:    return "A";
            case KeyEvent.KEYCODE_BUTTON_B:    return "B";
            case KeyEvent.KEYCODE_BUTTON_X:    return "B";
            case KeyEvent.KEYCODE_BUTTON_Y:    return "A";
            case KeyEvent.KEYCODE_BUTTON_START:  return "START";
            case KeyEvent.KEYCODE_BUTTON_SELECT: return "SELECT";
            case KeyEvent.KEYCODE_BUTTON_MODE:   return "MENU";
            default: return null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == ROM_PICKER_REQ && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[] { data.getData() };
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enableImmersiveMode();
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("window.onAndroidBackPressed && window.onAndroidBackPressed()", value -> {
                if (!"true".equals(value)) {
                    runOnUiThread(MainActivity.super::onBackPressed);
                }
            });
        } else {
            super.onBackPressed();
        }
    }

    private void enableImmersiveMode() {
        View decorView = getWindow().getDecorView();
        decorView.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        );
    }

    public class AndroidBridge {
        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v == null || !v.hasVibrator()) return;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(ms);
                }
            } catch (Exception ignored) {}
        }
    }
}
