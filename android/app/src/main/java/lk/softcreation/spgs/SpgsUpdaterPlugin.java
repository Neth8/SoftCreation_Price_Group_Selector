package lk.softcreation.spgs;

import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "SpgsUpdater")
public class SpgsUpdaterPlugin extends Plugin {

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final String urlStr = call.getString("url", "");
        final String fileName = call.getString("fileName", "SoftCreation-SPGS-Update.apk");
        if (urlStr == null || urlStr.trim().isEmpty()) {
            call.reject("Download URL is required");
            return;
        }

        final Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
            );
            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(permIntent);
            JSObject ret = new JSObject();
            ret.put("status", "PERMISSION_REQUIRED");
            call.resolve(ret);
            return;
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            InputStream in = null;
            FileOutputStream out = null;
            try {
                File apkFile = new File(ctx.getCacheDir(), fileName);
                if (apkFile.exists()) {
                    apkFile.delete();
                }

                // Follow GitHub release redirects cleanly
                String currentUrl = urlStr;
                for (int redirects = 0; redirects < 6; redirects++) {
                    conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(60000);
                    conn.setInstanceFollowRedirects(false);
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_TEMP ||
                            code == HttpURLConnection.HTTP_MOVED_PERM ||
                            code == HttpURLConnection.HTTP_SEE_OTHER ||
                            code == 307 || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) break;
                        currentUrl = loc;
                    } else {
                        break;
                    }
                }

                int status = conn.getResponseCode();
                if (status != HttpURLConnection.HTTP_OK) {
                    call.reject("Download failed with HTTP " + status);
                    return;
                }

                long totalBytes = conn.getContentLengthLong();
                in = new BufferedInputStream(conn.getInputStream());
                out = new FileOutputStream(apkFile);

                byte[] buf = new byte[16384];
                long received = 0;
                int len;
                long lastEmit = 0;
                while ((len = in.read(buf)) != -1) {
                    out.write(buf, 0, len);
                    received += len;
                    long now = System.currentTimeMillis();
                    if (now - lastEmit >= 180) {
                        lastEmit = now;
                        JSObject prog = new JSObject();
                        int pct = totalBytes > 0 ? (int) Math.min(100, (received * 100) / totalBytes) : 0;
                        prog.put("percent", pct);
                        prog.put("mbDone", String.format("%.1f", received / (1024.0 * 1024.0)));
                        prog.put("mbTotal", totalBytes > 0 ? String.format("%.1f", totalBytes / (1024.0 * 1024.0)) : "?");
                        notifyListeners("downloadProgress", prog);
                    }
                }
                out.flush();
                out.close();
                out = null;

                Uri apkUri = FileProvider.getUriForFile(
                        ctx,
                        ctx.getPackageName() + ".fileprovider",
                        apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(installIntent);

                JSObject ret = new JSObject();
                ret.put("status", "STARTED");
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Update failed: " + e.getMessage());
            } finally {
                try { if (out != null) out.close(); } catch (Exception ignored) {}
                try { if (in != null) in.close(); } catch (Exception ignored) {}
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        final String base64 = call.getString("base64", "");
        final String rawName = call.getString("fileName", "SoftCreation_Document.pdf");
        final String mimeType = call.getString("mimeType", "application/pdf");
        final boolean openAfter = call.getBoolean("openAfter", true);
        if (base64 == null || base64.isEmpty()) {
            call.reject("Empty file data");
            return;
        }
        final String fileName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
        final Context ctx = getContext();

        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                Uri savedUri = null;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SoftCreation");
                    savedUri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (savedUri == null) throw new Exception("MediaStore insert returned null");
                    try (OutputStream os = ctx.getContentResolver().openOutputStream(savedUri)) {
                        if (os == null) throw new Exception("Unable to open Downloads output stream");
                        os.write(bytes);
                        os.flush();
                    }
                } else {
                    File dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir != null && !dir.exists()) dir.mkdirs();
                    File outFile = new File(dir != null ? dir : ctx.getCacheDir(), fileName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    savedUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", outFile);
                }

                if (openAfter && savedUri != null) {
                    try {
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                        viewIntent.setDataAndType(savedUri, mimeType);
                        viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(Intent.createChooser(viewIntent, "Open " + fileName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception ignored) {}
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("fileName", fileName);
                ret.put("uri", savedUri != null ? savedUri.toString() : "");
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Save file failed: " + e.getMessage());
            }
        }).start();
    }
}
