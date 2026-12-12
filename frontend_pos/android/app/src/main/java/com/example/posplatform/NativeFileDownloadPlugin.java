package com.example.posplatform;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "NativeFileDownload")
public class NativeFileDownloadPlugin extends Plugin {

    @PluginMethod
    public void saveFile(PluginCall call) {
        String base64 = call.getString("base64", "");
        String fileName = call.getString("fileName", "").trim();
        String mimeType = call.getString("mimeType", "application/octet-stream").trim();

        if (base64.isEmpty()) {
            call.reject("File content is required.");
            return;
        }

        if (fileName.isEmpty()) {
            call.reject("File name is required.");
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("Invalid file payload.", error);
            return;
        }

        try {
            Uri savedUri = saveToDownloads(bytes, fileName, mimeType);
            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("uri", savedUri != null ? savedUri.toString() : "");
            result.put("fileName", fileName);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Unable to save file to Downloads.", error);
        }
    }

    private Uri saveToDownloads(byte[] bytes, String fileName, String mimeType) throws Exception {
        String folderName = BuildConfig.DEMO_POS ? "POSPlatformDemo" : "POSPlatform";
        String relativePath = Environment.DIRECTORY_DOWNLOADS + File.separator + folderName;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            Uri itemUri = getContext().getContentResolver().insert(collection, values);
            if (itemUri == null) {
                throw new Exception("Unable to create download entry.");
            }

            try (OutputStream outputStream = getContext().getContentResolver().openOutputStream(itemUri)) {
                if (outputStream == null) {
                    throw new Exception("Unable to open download output stream.");
                }
                outputStream.write(bytes);
                outputStream.flush();
            }

            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContext().getContentResolver().update(itemUri, values, null, null);
            return itemUri;
        }

        File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File appDir = new File(downloadsDir, folderName);
        if (!appDir.exists() && !appDir.mkdirs()) {
            throw new Exception("Unable to create Downloads folder.");
        }

        File targetFile = new File(appDir, fileName);
        try (FileOutputStream outputStream = new FileOutputStream(targetFile)) {
            outputStream.write(bytes);
            outputStream.flush();
        }

        return Uri.fromFile(targetFile);
    }
}
