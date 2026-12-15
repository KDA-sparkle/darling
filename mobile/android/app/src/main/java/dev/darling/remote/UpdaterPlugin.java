package dev.darling.remote;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Downloads a new APK from the GitHub release and hands it to the system
 * installer. Android always asks the user to confirm a sideloaded install, and
 * it refuses an APK that is not signed with the same key as this app.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private static final long MAX_BYTES = 150L * 1024 * 1024;

    private File target() {
        File dir = new File(getContext().getCacheDir(), "updates");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, "darling-remote.apk");
    }

    private static boolean allowedHost(URL u) {
        String h = u.getHost().toLowerCase(Locale.ROOT);
        return "https".equals(u.getProtocol())
            && (h.equals("github.com") || h.endsWith(".githubusercontent.com"));
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        if (url == null || sha256 == null || !sha256.matches("[0-9a-fA-F]{64}")) {
            call.reject("bad arguments");
            return;
        }
        new Thread(() -> {
            File out = target();
            try {
                URL current = new URL(url);
                HttpURLConnection conn = null;
                // Follow the release redirects by hand, checking every host.
                for (int hop = 0; hop < 5; hop++) {
                    if (!allowedHost(current)) throw new Exception("host not allowed");
                    conn = (HttpURLConnection) current.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    int code = conn.getResponseCode();
                    if (code >= 300 && code < 400) {
                        current = new URL(current, conn.getHeaderField("Location"));
                        conn.disconnect();
                        conn = null;
                        continue;
                    }
                    if (code != 200) throw new Exception("http " + code);
                    break;
                }
                if (conn == null) throw new Exception("too many redirects");
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long total = 0;
                try (InputStream in = conn.getInputStream(); FileOutputStream fo = new FileOutputStream(out)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        total += n;
                        if (total > MAX_BYTES) throw new Exception("file too large");
                        md.update(buf, 0, n);
                        fo.write(buf, 0, n);
                    }
                } finally {
                    conn.disconnect();
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : md.digest()) hex.append(String.format("%02x", b));
                if (!hex.toString().equalsIgnoreCase(sha256)) throw new Exception("checksum mismatch");
                JSObject ret = new JSObject();
                ret.put("bytes", total);
                call.resolve(ret);
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                call.reject(e.getMessage() == null ? "download failed" : e.getMessage());
            }
        }).start();
    }

    /** Opens the system install screen, or the "install unknown apps" setting the first time. */
    @PluginMethod
    public void install(PluginCall call) {
        File apk = target();
        if (!apk.exists()) {
            call.reject("nothing downloaded");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(s);
            JSObject ret = new JSObject();
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        JSObject ret = new JSObject();
        ret.put("needsPermission", false);
        call.resolve(ret);
    }
}
