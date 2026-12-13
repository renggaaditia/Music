package com.renggaaditia.sonara;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;

/**
 * Saves and shares the lyrics card image. Android's WebView ignores download links, so the
 * web page hands the PNG to this plugin instead.
 *
 * JavaScript API (window.Capacitor.Plugins.RMusicShare):
 *   saveImage({ base64, fileName })  -> { uri, location }
 *       Saves the PNG into Pictures/RMusic, so it shows up in the gallery.
 *       Needs Android 10 or newer; older versions reject with code "UNSUPPORTED".
 *   shareImage({ base64, fileName, title, text })
 *       Opens the Android share sheet with the PNG attached.
 */
@CapacitorPlugin(name = "RMusicShare")
public class RMusicSharePlugin extends Plugin {

    private static final String GALLERY_FOLDER = "RMusic";

    @PluginMethod
    public void saveImage(PluginCall call) {
        byte[] bytes = readBytes(call);
        if (bytes == null) return;

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Saving to the gallery needs Android 10 or newer", "UNSUPPORTED");
            return;
        }

        String fileName = safeName(call.getString("fileName"));
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + GALLERY_FOLDER);
        values.put(MediaStore.Images.Media.IS_PENDING, 1);

        Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) {
            call.reject("Could not create the image file", "WRITE_FAILED");
            return;
        }

        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) throw new IOException("No output stream");
            out.write(bytes);
        } catch (IOException e) {
            resolver.delete(uri, null, null);
            call.reject("Could not write the image", "WRITE_FAILED", e);
            return;
        }

        // The image is complete: let the gallery show it.
        ContentValues done = new ContentValues();
        done.put(MediaStore.Images.Media.IS_PENDING, 0);
        resolver.update(uri, done, null, null);

        JSObject result = new JSObject();
        result.put("uri", uri.toString());
        result.put("location", Environment.DIRECTORY_PICTURES + "/" + GALLERY_FOLDER);
        call.resolve(result);
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        byte[] bytes = readBytes(call);
        if (bytes == null) return;

        String fileName = safeName(call.getString("fileName"));
        String title = call.getString("title", "");
        String text = call.getString("text", "");

        final Intent chooser;
        try {
            File dir = new File(getContext().getCacheDir(), "shared");
            if (!dir.exists() && !dir.mkdirs()) {
                call.reject("Could not prepare the image", "WRITE_FAILED");
                return;
            }
            // Earlier cards are no longer needed. Keep the cache small.
            File[] old = dir.listFiles();
            if (old != null) {
                for (File f : old) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
            File file = new File(dir, fileName);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("image/png");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.setClipData(ClipData.newRawUri("RMusic lyrics card", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            chooser = Intent.createChooser(send, (title == null || title.isEmpty()) ? "Share lyrics card" : title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (IOException | IllegalArgumentException e) {
            call.reject("Could not prepare the image", "WRITE_FAILED", e);
            return;
        }

        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(chooser);
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("Could not open the share sheet", "SHARE_FAILED", e);
            }
        });
    }

    /** Decodes the "base64" argument. Rejects the call and returns null when it is missing or broken. */
    private byte[] readBytes(PluginCall call) {
        String data = call.getString("base64");
        if (data == null || data.isEmpty()) {
            call.reject("No image data", "NO_DATA");
            return null;
        }
        int comma = data.indexOf(',');
        if (data.startsWith("data:") && comma >= 0) data = data.substring(comma + 1);
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            if (bytes.length == 0) {
                call.reject("No image data", "NO_DATA");
                return null;
            }
            return bytes;
        } catch (IllegalArgumentException e) {
            call.reject("The image data is not valid", "BAD_DATA", e);
            return null;
        }
    }

    /** Letters, digits, dot, dash and underscore only, always ending in .png. */
    private static String safeName(String raw) {
        String name = raw == null ? "" : raw.replaceAll("[^A-Za-z0-9._-]", "-");
        if (name.isEmpty() || name.startsWith(".")) name = "rmusic-lyrics";
        if (!name.toLowerCase(Locale.US).endsWith(".png")) name = name + ".png";
        if (name.length() > 80) name = name.substring(0, 76) + ".png";
        return name;
    }
}
