package com.cmsms.classmanager;

import android.content.ContentValues;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Android 客户端主页面（Capacitor WebView 壳）
 *
 * 补足 WebView 相比桌面端的差异：
 *  1. 浏览器 a[download]（Excel/PDF/图片/备份）在 WebView 里不落盘 —— 改为把 Blob 交回原生，存到系统「下载」；
 *  2. window.open('', '_blank') 的打印文档窗口在 WebView 里不存在 —— 改为收集 HTML 后交给系统打印服务（可另存 PDF）；
 *  3. 返回键默认退出应用 —— 改为先交给页面处理（返回列表/上一级），处理不了才退到后台；
 *  4. 状态栏配色跟随主题，避免浅色主题下深色状态栏割裂。
 */
public class MainActivity extends BridgeActivity {

    /** 打印用的离屏容器（复用） */
    private FrameLayout printHost;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge().getWebView();
        WebSettings settings = webView.getSettings();
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        // 固定字体缩放，避免系统「字体大小」把表格撑变形
        settings.setTextZoom(100);
        settings.setSupportZoom(false);

        webView.addJavascriptInterface(new NativeBridge(), "csmsNative");

        // 每次页面加载完成后注入适配脚本（SPA 内部切路由不重新加载页面，钩子常驻）
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                view.evaluateJavascript(INJECT_JS, null);
            }
        });

        applyStatusBar(false);
        registerBackHandler();
    }

    // ==================== JS 可调用的原生能力 ====================

    private class NativeBridge {

        /** 保存前端生成的 Blob（base64）到手机「下载」目录 */
        @JavascriptInterface
        public void saveFile(final String fileName, final String base64) {
            if (base64 == null || base64.length() == 0) return;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        byte[] data = Base64.decode(base64, Base64.DEFAULT);
                        String name = sanitizeName(fileName);
                        String where = writeToDownloads(name, data);
                        toastOnUi("已保存到「" + where + "」：" + name);
                    } catch (Exception e) {
                        toastOnUi("保存失败：" + e.getMessage());
                    }
                }
            }).start();
        }

        /** 打印一整册 HTML（奖状、卫生值日表等），系统打印服务里可选「另存为 PDF」 */
        @JavascriptInterface
        public void printHtml(final String html) {
            if (html == null || html.length() == 0) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startPrintHtml(html);
                }
            });
        }

        /** 打印当前页面（window.print 的替代） */
        @JavascriptInterface
        public void printPage() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        WebView wv = getBridge().getWebView();
                        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                        String job = "班级学生信息管理系统-" + stamp();
                        pm.print(job, wv.createPrintDocumentAdapter(job), a4Attributes(false));
                    } catch (Exception e) {
                        toast("无法调用打印服务：" + e.getMessage());
                    }
                }
            });
        }

        /** 主题切换时同步状态栏配色 */
        @JavascriptInterface
        public void setTheme(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    applyStatusBar(dark);
                }
            });
        }

        /** 原生短提示 */
        @JavascriptInterface
        public void toast(final String msg) {
            toastOnUi(msg);
        }
    }

    // ==================== 文件保存 ====================

    /** 写入系统「下载」目录；Android 10+ 走 MediaStore（免存储权限），更低版本写应用外部目录 */
    private String writeToDownloads(String name, byte[] data) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeOf(name));
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/班级学生信息管理系统");
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("无法创建下载文件");
            OutputStream os = getContentResolver().openOutputStream(uri);
            if (os == null) throw new Exception("无法写入下载文件");
            try {
                os.write(data);
            } finally {
                os.close();
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(uri, values, null, null);
            return "下载/班级学生信息管理系统";
        }

        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) dir = getFilesDir();
        if (!dir.exists()) dir.mkdirs();
        File out = new File(dir, name);
        FileOutputStream fos = new FileOutputStream(out);
        try {
            fos.write(data);
        } finally {
            fos.close();
        }
        // 低版本存到应用目录，用系统「打开方式」把文件交出去
        try {
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", out);
            android.content.Intent send = new android.content.Intent(android.content.Intent.ACTION_SEND);
            send.setType(mimeOf(name));
            send.putExtra(android.content.Intent.EXTRA_STREAM, uri);
            send.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(android.content.Intent.createChooser(send, "打开文件"));
        } catch (Exception ignored) {
        }
        return "应用文件目录";
    }

    private String sanitizeName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (name.length() == 0) name = "导出_" + stamp();
        name = name.replaceAll("[/\\\\:*?\"<>|]", "_");
        if (name.length() > 120) {
            String ext = "";
            int dot = name.lastIndexOf('.');
            if (dot > 0) ext = name.substring(dot);
            name = name.substring(0, 120 - ext.length()) + ext;
        }
        return name;
    }

    private String mimeOf(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (lower.endsWith(".xls")) return "application/vnd.ms-excel";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".csv")) return "text/csv";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".zip")) return "application/zip";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        return "application/octet-stream";
    }

    // ==================== 打印 ====================

    private void startPrintHtml(final String html) {
        try {
            if (printHost == null || printHost.getParent() == null) {
                printHost = new FrameLayout(this);
                printHost.setAlpha(0f);
                printHost.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                ViewGroup root = (ViewGroup) findViewById(android.R.id.content);
                root.addView(printHost, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            }
            printHost.removeAllViews();

            WebView pv = new WebView(this);
            WebSettings ps = pv.getSettings();
            ps.setJavaScriptEnabled(false);
            ps.setDomStorageEnabled(true);
            ps.setAllowFileAccess(true);
            ps.setTextZoom(100);
            pv.setBackgroundColor(Color.WHITE);
            printHost.addView(pv, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            final boolean landscape = html.contains("size:297mm") || html.contains("size: 297mm")
                    || html.contains("width:297mm") || html.contains("width: 297mm")
                    || html.contains("landscape");

            pv.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    // 等字体与布局稳定后再交给打印服务
                    view.postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                                String job = "班级学生信息管理系统-" + stamp();
                                PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(job);
                                pm.print(job, adapter, a4Attributes(landscape));
                            } catch (Exception e) {
                                toast("打印失败：" + e.getMessage());
                            }
                        }
                    }, 400);
                }
            });
            pv.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null);
        } catch (Exception e) {
            toast("打印失败：" + e.getMessage());
        }
    }

    private PrintAttributes a4Attributes(boolean landscape) {
        PrintAttributes.MediaSize size = landscape
                ? PrintAttributes.MediaSize.ISO_A4.asLandscape()
                : PrintAttributes.MediaSize.ISO_A4;
        return new PrintAttributes.Builder()
                .setMediaSize(size)
                .setResolution(new PrintAttributes.Resolution("csms", "300dpi", 300, 300))
                .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                .build();
    }

    // ==================== 状态栏 / 返回键 ====================

    private void applyStatusBar(boolean dark) {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.setStatusBarColor(Color.parseColor(dark ? "#2b3a8f" : "#4f6ef7"));
        window.setNavigationBarColor(Color.parseColor(dark ? "#0b1220" : "#ffffff"));
        int flags = window.getDecorView().getSystemUiVisibility();
        if (dark) {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        } else {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        window.getDecorView().setSystemUiVisibility(flags);
    }

    private void registerBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge().getWebView();
                wv.evaluateJavascript(
                        "(function(){try{return !!(window.__csmsAppBack && window.__csmsAppBack())}catch(e){return false}})()",
                        value -> {
                            if (!"true".equals(value)) {
                                // 页面没有可返回的层级：退到桌面，保留进程与数据
                                moveTaskToBack(true);
                            }
                        });
            }
        });
    }

    // ==================== 工具 ====================

    private String stamp() {
        return new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date());
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_LONG).show();
    }

    private void toastOnUi(final String msg) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                toast(msg);
            }
        });
    }

    /**
     * 页面加载后注入的适配脚本：
     *  - 拦截 a[download] 的 blob/data 下载 → 原生保存；
     *  - 接管 window.open('', '_blank') 的打印文档 → 原生打印；
     *  - window.print → 原生打印；
     *  - 暴露 __CSMS_ANDROID__ 供前端按平台调整界面。
     */
    private static final String INJECT_JS =
            "(function(){" +
            "  window.__CSMS_ANDROID__ = true;" +
            "  if (document.documentElement) { document.documentElement.classList.add('csms-android'); }" +
            "  if (window.__csmsPatched) { return; }" +
            "  window.__csmsPatched = true;" +
            "  var bridge = window.csmsNative;" +
            "  var origClick = HTMLAnchorElement.prototype.click;" +
            "  HTMLAnchorElement.prototype.click = function(){" +
            "    try {" +
            "      var name = this.getAttribute('download');" +
            "      var href = this.href || '';" +
            "      if (name && bridge) {" +
            "        if (href.indexOf('blob:') === 0) {" +
            "          fetch(href).then(function(r){ return r.blob(); }).then(function(b){" +
            "            var fr = new FileReader();" +
            "            fr.onload = function(){ var s = String(fr.result); var i = s.indexOf(','); bridge.saveFile(name, s.slice(i + 1)); };" +
            "            fr.readAsDataURL(b);" +
            "          }).catch(function(){});" +
            "          return;" +
            "        }" +
            "        if (href.indexOf('data:') === 0) {" +
            "          var i2 = href.indexOf(','); bridge.saveFile(name, href.slice(i2 + 1)); return;" +
            "        }" +
            "      }" +
            "    } catch(e) {}" +
            "    return origClick.apply(this, arguments);" +
            "  };" +
            "  var origOpen = window.open;" +
            "  window.open = function(url, name, features){" +
            "    if (!url) {" +
            "      var buf = '';" +
            "      var fake = {" +
            "        document: {" +
            "          open: function(){ buf = ''; }," +
            "          write: function(x){ buf += String(x); }," +
            "          writeln: function(x){ buf += String(x) + '\\n'; }," +
            "          close: function(){ if (buf && bridge) { bridge.printHtml(buf); } }," +
            "          get body(){ return null; }," +
            "          getElementById: function(){ return null; }," +
            "          querySelector: function(){ return null; }," +
            "          createElement: function(){ return { style:{}, setAttribute:function(){}, appendChild:function(){} }; }" +
            "        }," +
            "        focus: function(){}, blur: function(){}, close: function(){}, stop: function(){}," +
            "        print: function(){ if (buf && bridge) { bridge.printHtml(buf); } }," +
            "        location: { href:'about:blank', replace:function(){} }," +
            "        addEventListener: function(){}, removeEventListener: function(){}," +
            "        matchMedia: window.matchMedia ? window.matchMedia.bind(window) : function(){ return { matches:false, addListener:function(){} }; }" +
            "      };" +
            "      return fake;" +
            "    }" +
            "    return origOpen.apply(window, arguments);" +
            "  };" +
            "  window.print = function(){ if (bridge) { bridge.printPage(); } };" +
            "  try { window.dispatchEvent(new Event('csms:native-ready')); } catch(e) {}" +
            "})();";
}
