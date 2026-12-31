package com.kriboard.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class MainActivity extends Activity {

    private static final String PREFS = "kriboard";
    private static final String KEY_ADDR = "addr";
    private static final String KEY_ORIENT = "orient";
    private static final int BG = 0xFF121213;
    private static final int FG = 0xFFEDEDF0;
    private static final int MUTED = 0xFF8B8B93;
    private static final int ACCENT = 0xFF4A9EFF;

    private FrameLayout root;
    private WebView web;
    private View loadingView;
    private Runnable loadTimeout;
    private ValueCallback<Uri[]> fileCb;
    private static final int REQ_PICK = 71;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // 先按上次页面报的状态锁方向：装好后一打开就是对的，不等网页加载完
        applyOrientation(prefs().getString(KEY_ORIENT, "phoneP"));
        immersive();

        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);

        String saved = prefs().getString(KEY_ADDR, "");
        if (saved.isEmpty()) {
            showSetup(saved);
        } else {
            load(saved);
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_PICK) {
            Uri[] out = null;
            if (res == RESULT_OK && data != null && data.getData() != null) {
                out = new Uri[]{ data.getData() };
            }
            if (fileCb != null) {
                fileCb.onReceiveValue(out);
                fileCb = null;
            }
            return;
        }
        super.onActivityResult(req, res, data);
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // 四种状态：手机竖屏 / 手机横屏 / 平板横屏 / 平板竖屏。
    // 用 SENSOR_ 变体：屏幕维度严格锁在竖屏或横屏，同维度下仍允许跟随重力翻转 180°。
    private void applyOrientation(String state) {
        int want;
        if ("phoneL".equals(state) || "tabletL".equals(state)) {
            want = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        } else if ("phoneP".equals(state) || "tabletP".equals(state)) {
            want = ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT;
        } else {
            return;
        }
        if (getRequestedOrientation() != want) setRequestedOrientation(want);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        immersive();
    }

    private void immersive() {
        View d = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 19) {
            d.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has) immersive();
    }

    // ---------------------------------------------------------------- 设置界面

    private void showSetup(final String current) {
        clearLoading();
        root.removeAllViews();

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        int pad = dp(28);
        box.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("kriboard");
        title.setTextColor(FG);
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        box.addView(title);

        TextView sub = new TextView(this);
        sub.setText("连到电脑上的 Krita");
        sub.setTextColor(MUTED);
        sub.setTextSize(13);
        sub.setPadding(0, dp(6), 0, dp(20));
        box.addView(sub);

        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(current);
        input.setTextColor(FG);
        input.setHintTextColor(MUTED);
        input.setHint("192.168.1.100:8765");
        input.setTextSize(16);
        input.setPadding(dp(14), dp(14), dp(14), dp(14));
        input.setBackgroundColor(0xFF1C1C1F);

        // ---- 蓝牙（放第一：不依赖路由器，最稳）----
        final Button bt = new Button(this);
        bt.setText("蓝牙连接");
        bt.setTextSize(16);
        bt.setTextColor(0xFF0C447C);
        bt.setBackgroundColor(ACCENT);
        LinearLayout.LayoutParams lpB = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        bt.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                scanAndConnect(input, bt);
            }
        });
        box.addView(bt, lpB);
        box.addView(hint("推荐 · 不用路由器。先和电脑配对，手机开「蓝牙网络共享」，电脑加入后在同一个网络里才能扫到"));

        // ---- 有线 ----
        Button wired = new Button(this);
        wired.setText("有线连接（USB）");
        wired.setTextSize(15);
        wired.setTextColor(FG);
        wired.setBackgroundColor(0xFF1C1C1F);
        LinearLayout.LayoutParams lpW = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        lpW.topMargin = dp(14);
        wired.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                String addr = "127.0.0.1:8765";
                input.setText(addr);
                prefs().edit().putString(KEY_ADDR, addr).apply();
                load(addr);
            }
        });
        box.addView(wired, lpW);
        box.addView(hint("最稳定 · 最快，要插线"));

        // ---- 无线 ----
        TextView wl = new TextView(this);
        wl.setText("无线连接");
        wl.setTextColor(FG);
        wl.setTextSize(15);
        wl.setPadding(0, dp(16), 0, dp(8));
        box.addView(wl);

        box.addView(input, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        Button go = new Button(this);
        go.setText("连接");
        go.setTextSize(15);
        go.setTextColor(FG);
        go.setBackgroundColor(0xFF1C1C1F);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(44));
        lp.topMargin = dp(8);
        go.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                String addr = normalize(input.getText().toString());
                if (addr.isEmpty()) return;
                prefs().edit().putString(KEY_ADDR, addr).apply();
                load(addr);
            }
        });
        box.addView(go, lp);
        box.addView(hint("网络好则推荐，要先填上面这行地址"));

        TextView tip = new TextView(this);
        tip.setText("地址在 Krita 里能看到：\n工具 → 脚本 → Kriboard 网页端地址");
        tip.setTextColor(MUTED);
        tip.setTextSize(12);
        tip.setLineSpacing(dp(4), 1f);
        tip.setPadding(0, dp(20), 0, 0);
        box.addView(tip);

        root.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private TextView hint(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(MUTED);
        t.setTextSize(12);
        t.setPadding(dp(4), dp(5), 0, 0);
        return t;
    }

    /* 蓝牙连接：蓝牙网络共享下电脑的 IP 是对方 DHCP 现分的，用户不可能知道。
       所以扫本机所在的 192.168 网段，谁开着 8765 就连谁——Wi-Fi 和蓝牙都适用。 */
    private void scanAndConnect(final EditText input, final Button btn) {
        btn.setEnabled(false);
        btn.setText("正在找电脑…");
        new Thread(new Runnable() {
            public void run() {
                final String found = scanLan();
                runOnUiThread(new Runnable() {
                    public void run() {
                        btn.setEnabled(true);
                        btn.setText("蓝牙连接");
                        if (found != null) {
                            input.setText(found);
                            prefs().edit().putString(KEY_ADDR, found).apply();
                            load(found);
                        } else {
                            Toast.makeText(MainActivity.this,
                                "没找到。先配对电脑，手机开「蓝牙网络共享」，电脑加入这个网络（两边要在同一个网络里），再点一次",
                                Toast.LENGTH_LONG).show();
                        }
                    }
                });
            }
        }).start();
    }

    private String scanLan() {
        List<String> prefixes = new ArrayList<String>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    InetAddress a = ia.getAddress();
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) {
                        String ip = a.getHostAddress();
                        if (ip != null && ip.startsWith("192.168.")) {
                            String p = ip.substring(0, ip.lastIndexOf('.') + 1);
                            if (!prefixes.contains(p)) prefixes.add(p);
                        }
                    }
                }
            }
        } catch (Exception e) {
            return null;
        }
        if (prefixes.isEmpty()) return null;

        final String[] hit = {null};
        ExecutorService pool = Executors.newFixedThreadPool(32);
        for (final String p : prefixes) {
            for (int i = 1; i < 255; i++) {
                final int n = i;
                pool.submit(new Runnable() {
                    public void run() {
                        if (hit[0] != null) return;
                        Socket s = new Socket();
                        try {
                            s.connect(new InetSocketAddress(p + n, 8765), 400);
                            synchronized (hit) {
                                if (hit[0] == null) hit[0] = p + n + ":8765";
                            }
                        } catch (Exception ignored) {
                            // 没开就是没开
                        } finally {
                            try { s.close(); } catch (Exception ignored) {}
                        }
                    }
                });
            }
        }
        pool.shutdown();
        try { pool.awaitTermination(12, TimeUnit.SECONDS); } catch (InterruptedException ignored) {}
        return hit[0];
    }

    private String normalize(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.startsWith("http://")) s = s.substring(7);
        if (s.startsWith("https://")) s = s.substring(8);
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        if (s.isEmpty()) return "";
        if (s.indexOf(':') < 0) s = s + ":8765";
        return s;
    }

    // ---------------------------------------------------------------- WebView

    private void load(final String addr) {
        open("http://" + addr + "/", addr);
    }


    private void open(final String url, final String addr) {
        root.removeAllViews();
        clearLoading();

        web = new WebView(this);
        web.setBackgroundColor(BG);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        // 页面永远从插件现取：之前改完 JS 手机上还在跑旧缓存，排查了很久
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.clearCache(true);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }

        // 设置页「断开连接」要能退回连接页：清掉记住的地址，重建 setup 界面
        web.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface
            public void openSetup() {
                runOnUiThread(new Runnable() {
                    public void run() {
                        prefs().edit().remove(KEY_ADDR).apply();
                        showSetup("");
                    }
                });
            }

            // 页面切到手机/平板的竖横屏状态时调用：真正锁住屏幕方向
            @android.webkit.JavascriptInterface
            public void setOrientation(final String state) {
                final String st = state == null ? "" : state;
                if (!("phoneP".equals(st) || "phoneL".equals(st) ||
                      "tabletL".equals(st) || "tabletP".equals(st))) return;
                prefs().edit().putString(KEY_ORIENT, st).apply();
                runOnUiThread(new Runnable() {
                    public void run() {
                        applyOrientation(st);
                    }
                });
            }

            // 设置页显示 APP 版本用：versionCode 每版递增，versionName 直接回真实版本字符串
            @android.webkit.JavascriptInterface
            public int appVersionCode() {
                try {
                    return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                } catch (Exception e) {
                    return 0;
                }
            }

            @android.webkit.JavascriptInterface
            public String appVersionName() {
                try {
                    return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                } catch (Exception e) {
                    return "";
                }
            }
        }, "KBNative");

        // 默认的 WebChromeClient 不实现文件选择，<input type="file"> 点了毫无反应。
        // 这里接上系统的图片选择器，把结果回传给页面
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                             FileChooserParams params) {
                if (fileCb != null) {
                    fileCb.onReceiveValue(null);
                    fileCb = null;
                }
                fileCb = cb;
                try {
                    // 按页面 <input accept> 挑选择器：自选壁纸是 image/*，视频壁纸是 video/*（只有一格，所以二选一）
                    String want = "";
                    String[] acc = params != null ? params.getAcceptTypes() : null;
                    if (acc != null) {
                        for (int k = 0; k < acc.length; k++) {
                            if (acc[k] != null) want += acc[k].toLowerCase() + ",";
                        }
                    }
                    boolean wantImg = want.indexOf("image") >= 0;
                    boolean wantVid = want.indexOf("video") >= 0
                            || want.indexOf(".mp4") >= 0 || want.indexOf(".webm") >= 0
                            || want.indexOf(".mov") >= 0 || want.indexOf(".m4v") >= 0
                            || want.indexOf(".mkv") >= 0 || want.indexOf(".3gp") >= 0;
                    boolean isVideo = wantVid && !wantImg;
                    // 没写 accept（或写了 */*）：页面要的是「任意文件」——给文档界面自己翻
                    boolean isAny = !wantImg && !wantVid;
                    Intent i;
                    if (isVideo) {
                        // 视频走 ACTION_OPEN_DOCUMENT（系统文档/文件管理界面，按 video/* 过滤）：
                        // 部分机型（如 OPPO ColorOS）会把 ACTION_GET_CONTENT 的请求一律转给相册的照片选择器，
                        // 即使类型写的是 video/* 也只列图片，所以视频这一路绕开它。
                        // 没有能处理 OPEN_DOCUMENT 的机型（resolveActivity 为空）再退回 GET_CONTENT + video/*
                        i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        i.addCategory(Intent.CATEGORY_OPENABLE);
                        i.setType("video/*");
                        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"video/*"});
                        if (i.resolveActivity(getPackageManager()) == null) {
                            i = new Intent(Intent.ACTION_GET_CONTENT);
                            i.addCategory(Intent.CATEGORY_OPENABLE);
                            i.setType("video/*");
                            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"video/*"});
                        }
                    } else if (isAny) {
                        // 页面的兜底入口（accept 为空）：全部文件类型，文档界面里自己找视频
                        i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        i.addCategory(Intent.CATEGORY_OPENABLE);
                        i.setType("*/*");
                        if (i.resolveActivity(getPackageManager()) == null) {
                            i = new Intent(Intent.ACTION_GET_CONTENT);
                            i.addCategory(Intent.CATEGORY_OPENABLE);
                            i.setType("*/*");
                        }
                    } else {
                        i = new Intent(Intent.ACTION_GET_CONTENT);
                        i.addCategory(Intent.CATEGORY_OPENABLE);
                        i.setType("image/*");
                    }
                    String chooserTitle = isVideo ? "选一段视频" : (isAny ? "选视频文件（mp4 / webm 等）" : "选一张图");
                    startActivityForResult(Intent.createChooser(i, chooserTitle), REQ_PICK);
                    return true;
                } catch (Exception e) {
                    fileCb = null;
                    cb.onReceiveValue(null);
                    return false;
                }
            }
        });
        web.setWebViewClient(new WebViewClient() {
            private boolean failed = false;

            // 面板里的外链（更新公告的「查看发布页」等）交给系统浏览器；
            // 指向面板自己（同一个局域网地址）的跳转仍留在 WebView 里
            private boolean openOutside(String url) {
                if (url == null) return false;
                Uri u = Uri.parse(url);
                String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
                if (!scheme.equals("http") && !scheme.equals("https")) return true;
                String au = u.getAuthority() == null ? "" : u.getAuthority();
                if (au.equalsIgnoreCase(addr)) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception e) {
                    // 没装浏览器就算了，别把面板带离当前页
                }
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return openOutside(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, android.webkit.WebResourceRequest req) {
                if (Build.VERSION.SDK_INT >= 21 && req != null) return openOutside(req.getUrl().toString());
                return false;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (!failed) {
                    hideLoading();
                    immersive();
                }
            }

            @Override
            public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
                failed = true;
                showError(addr, desc);
            }

            @Override
            public void onReceivedError(WebView v, android.webkit.WebResourceRequest req,
                                        android.webkit.WebResourceError err) {
                if (Build.VERSION.SDK_INT >= 21 && req != null && req.isForMainFrame()) {
                    failed = true;
                    showError(addr, String.valueOf(err.getDescription()));
                }
            }

            @Override
            public void onReceivedHttpError(WebView v, android.webkit.WebResourceRequest req,
                                            android.webkit.WebResourceResponse res) {
                if (Build.VERSION.SDK_INT >= 21 && req != null && req.isForMainFrame()) {
                    failed = true;
                    showError(addr, "HTTP " + res.getStatusCode());
                }
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // 页面加载本身可能卡住（地址打错、IP 变了），先盖一层能看能按的
        loadingView = buildLoading("http://" + addr + "/", addr);
        root.addView(loadingView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        loadTimeout = new Runnable() {
            public void run() {
                if (loadingView == null) return;
                if (web != null) web.stopLoading();
                showError(addr, "等了 12 秒没有响应");
            }
        };
        root.postDelayed(loadTimeout, 12000);

        web.loadUrl(url);
    }

    private View buildLoading(final String shown, final String addr) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(BG);
        int pad = dp(28);
        box.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("正在连接");
        title.setTextColor(FG);
        title.setTextSize(20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView sub = new TextView(this);
        sub.setText(shown);
        sub.setTextColor(MUTED);
        sub.setTextSize(13);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, dp(10), 0, dp(6));
        box.addView(sub);

        TextView hint = new TextView(this);
        hint.setText("一直停在这里，多半是地址不对或 Krita 没开");
        hint.setTextColor(MUTED);
        hint.setTextSize(12);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, 0, 0, dp(22));
        box.addView(hint);

        Button cancel = new Button(this);
        cancel.setText("取消");
        cancel.setTextSize(15);
        cancel.setTextColor(FG);
        cancel.setBackgroundColor(0xFF242428);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(140), dp(44));
        cancel.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { cancelLoad(addr); }
        });
        box.addView(cancel, lp);
        return box;
    }

    private void hideLoading() {
        if (loadTimeout != null) {
            root.removeCallbacks(loadTimeout);
            loadTimeout = null;
        }
        if (loadingView != null) {
            root.removeView(loadingView);
            loadingView = null;
        }
    }

    private void clearLoading() {
        hideLoading();
        if (web != null) {
            try { web.stopLoading(); } catch (Exception e) { /* 忽略 */ }
            root.removeView(web);
            web.destroy();
            web = null;
        }
    }

    private void cancelLoad(String addr) {
        clearLoading();
        showError(addr, "已取消");
    }

    private void showError(final String addr, String desc) {
        // 这里可能是 WebView 自己的回调栈里进来的，别当场 destroy，只摘掉视图
        hideLoading();
        root.removeAllViews();

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        int pad = dp(28);
        box.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText(addr == null ? "演示没打开" : "连不上电脑");
        title.setTextColor(FG);
        title.setTextSize(20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        box.addView(title);

        TextView sub = new TextView(this);
        sub.setText((addr == null ? "" : "http://" + addr + "/\n") + (desc == null ? "" : desc));
        sub.setTextColor(MUTED);
        sub.setTextSize(12);
        sub.setPadding(0, dp(10), 0, dp(20));
        box.addView(sub);

        TextView hint = new TextView(this);
        hint.setText("检查三件事：\n1. Krita 开着，并且在同一个 Wi-Fi\n2. 电脑防火墙允许了 Krita 的专用网络\n3. 地址里的 IP 没变（路由器重连会变）");
        hint.setTextColor(MUTED);
        hint.setTextSize(13);
        hint.setLineSpacing(dp(5), 1f);
        box.addView(hint);

        Button retry = new Button(this);
        retry.setText("重试");
        retry.setTextSize(15);
        retry.setTextColor(0xFF0C447C);
        retry.setBackgroundColor(ACCENT);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        lp.topMargin = dp(22);
        retry.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                load(addr);
            }
        });
        box.addView(retry, lp);

        Button change = new Button(this);
        change.setText("换一个地址");
        change.setTextSize(15);
        change.setTextColor(FG);
        change.setBackgroundColor(0xFF242428);
        LinearLayout.LayoutParams lp2 = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        lp2.topMargin = dp(10);
        change.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { showSetup(addr); }
        });
        box.addView(change, lp2);

        root.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private int dp(float v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.getVisibility() == View.VISIBLE && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (loadTimeout != null && root != null) root.removeCallbacks(loadTimeout);
        loadTimeout = null;
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
