package com.lismumidia.android;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * 本地曲库插件：通过 MediaStore 只读查询音频，SAF 选择文件/目录，读取同名 .lrc。
 * 不写入媒体库，不请求悬浮窗权限。
 */
@CapacitorPlugin(
        name = "MediaStorePlugin",
        permissions = {
                @Permission(alias = "audio33", strings = {Manifest.permission.READ_MEDIA_AUDIO}),
                @Permission(alias = "audioLegacy", strings = {Manifest.permission.READ_EXTERNAL_STORAGE})
        },
        requestCodes = {1001, 1002, 1003, 1004}
)
public class MediaStorePlugin extends Plugin {

    private static final String[] AUDIO_PROJECTION = new String[]{
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.MIME_TYPE,
            MediaStore.Audio.Media.RELATIVE_PATH
    };

    @PluginMethod
    public void requestAudioPermission(PluginCall call) {
        String alias = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "audio33" : "audioLegacy";
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias(alias, call, "permissionCallback");
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        String alias = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "audio33" : "audioLegacy";
        JSObject result = new JSObject();
        result.put("granted", getPermissionState(alias) == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void queryAudio(PluginCall call) {
        JSArray items = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        Uri uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        String selection = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            selection = MediaStore.Audio.Media.IS_MUSIC + " != 0";
        }
        try (Cursor cursor = resolver.query(uri, AUDIO_PROJECTION, selection, null,
                MediaStore.Audio.Media.DATE_ADDED + " DESC")) {
            if (cursor == null) {
                call.resolve(new JSObject().put("items", items));
                return;
            }
            int idIdx = cursor.getColumnIndex(MediaStore.Audio.Media._ID);
            int nameIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DISPLAY_NAME);
            int titleIdx = cursor.getColumnIndex(MediaStore.Audio.Media.TITLE);
            int artistIdx = cursor.getColumnIndex(MediaStore.Audio.Media.ARTIST);
            int albumIdx = cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM);
            int durationIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DURATION);
            int sizeIdx = cursor.getColumnIndex(MediaStore.Audio.Media.SIZE);
            int mimeIdx = cursor.getColumnIndex(MediaStore.Audio.Media.MIME_TYPE);
            int relativeIdx = cursor.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH);
            while (cursor.moveToNext()) {
                String id = safeString(cursor, idIdx);
                if (id.isEmpty()) {
                    continue;
                }
                Uri mediaUri = Uri.withAppendedPath(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
                JSObject item = new JSObject();
                item.put("id", id);
                item.put("uri", mediaUri.toString());
                item.put("displayName", safeString(cursor, nameIdx));
                item.put("title", safeString(cursor, titleIdx));
                item.put("artist", safeString(cursor, artistIdx));
                item.put("album", safeString(cursor, albumIdx));
                item.put("durationMs", durationIdx >= 0 ? cursor.getLong(durationIdx) : 0L);
                item.put("size", sizeIdx >= 0 ? cursor.getLong(sizeIdx) : 0L);
                item.put("mimeType", safeString(cursor, mimeIdx));
                item.put("relativePath", safeString(cursor, relativeIdx));
                items.put(item);
            }
        } catch (Exception ex) {
            // 权限被拒/媒体库不可用时返回空列表，由 TS 层 Filesystem 兜底
        }
        JSObject result = new JSObject();
        result.put("items", items);
        call.resolve(result);
    }

    private static String safeString(Cursor cursor, int index) {
        if (index < 0 || cursor.isNull(index)) {
            return "";
        }
        String value = cursor.getString(index);
        return value == null ? "" : value;
    }

    /**
     * 通用文件选择（可指定 MIME，如 application/json 用于导入 PC 导出的收藏文件）。
     * type 为空时退化为不指定 MIME，不做过滤。
     */
    @PluginMethod
    public void openFiles(PluginCall call) {
        String type = call.getString("type", "");
        boolean multiple = call.getBoolean("multiple", true);
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        if (type != null && !type.isEmpty()) {
            intent.setType(type);
        }
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "openDocumentsResult");
    }

    /** 音频文件选择（曲库导入/本地选歌，保持 audio/* 过滤） */
    @PluginMethod
    public void openDocuments(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("audio/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "openDocumentsResult");
    }

    @ActivityCallback
    private void openDocumentsResult(PluginCall call, ActivityResult result) {
        JSArray uris = new JSArray();
        Intent data = result.getData();
        if (result.getResultCode() == android.app.Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                for (int i = 0; i < count; i += 1) {
                    persistUri(data.getClipData().getItemAt(i).getUri());
                    uris.put(data.getClipData().getItemAt(i).getUri().toString());
                }
            } else if (data.getData() != null) {
                persistUri(data.getData());
                uris.put(data.getData().toString());
            }
        }
        JSObject response = new JSObject();
        response.put("uris", uris);
        call.resolve(response);
    }

    @PluginMethod
    public void openDirectory(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "openDirectoryResult");
    }

    @ActivityCallback
    private void openDirectoryResult(PluginCall call, ActivityResult result) {
        JSObject response = new JSObject();
        Intent data = result.getData();
        if (result.getResultCode() == android.app.Activity.RESULT_OK && data != null && data.getData() != null) {
            persistUri(data.getData());
            response.put("uri", data.getData().toString());
        } else {
            response.put("uri", null);
        }
        call.resolve(response);
    }

    @PluginMethod
    public void openImages(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("image/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "openImagesResult");
    }

    @ActivityCallback
    private void openImagesResult(PluginCall call, ActivityResult result) {
        JSArray uris = new JSArray();
        Intent data = result.getData();
        if (result.getResultCode() == android.app.Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                for (int i = 0; i < count; i += 1) {
                    persistUri(data.getClipData().getItemAt(i).getUri());
                    uris.put(data.getClipData().getItemAt(i).getUri().toString());
                }
            } else if (data.getData() != null) {
                persistUri(data.getData());
                uris.put(data.getData().toString());
            }
        }
        JSObject response = new JSObject();
        response.put("uris", uris);
        call.resolve(response);
    }

    private void persistUri(Uri uri) {
        try {
            getContext().getContentResolver().takePersistableUriPermission(
                    uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
            // 某些 provider 不支持持久化授权，仍可在本次会话读取
        }
    }

    /** 读取同名 .lrc：按音频文件名查 MediaStore.Files，再经 ContentResolver 读取文本 */
    @PluginMethod
    public void readLrc(PluginCall call) {
        String uriString = call.getString("uri", "");
        JSObject response = new JSObject();
        response.put("text", "");
        if (uriString == null || uriString.isEmpty()) {
            call.resolve(response);
            return;
        }
        String displayName = getDisplayName(uriString);
        if (displayName == null || displayName.isEmpty()) {
            call.resolve(response);
            return;
        }
        int dot = displayName.lastIndexOf('.');
        String lrcName = (dot > 0 ? displayName.substring(0, dot) : displayName) + ".lrc";
        ContentResolver resolver = getContext().getContentResolver();
        String[] projection = new String[]{MediaStore.Files.FileColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME};
        try (Cursor cursor = resolver.query(
                MediaStore.Files.getContentUri("external"), projection,
                MediaStore.MediaColumns.DISPLAY_NAME + " = ?", new String[]{lrcName}, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idIdx = cursor.getColumnIndex(MediaStore.Files.FileColumns._ID);
                Uri lrcUri = Uri.withAppendedPath(MediaStore.Files.getContentUri("external"),
                        String.valueOf(cursor.getLong(idIdx)));
                response.put("text", readTextFromUri(resolver, lrcUri));
            }
        } catch (Exception ignored) {
            // 无同名歌词返回空串
        }
        call.resolve(response);
    }

    /** 读取 content:// 文件文本（JSON 导入、.lrc 通用） */
    @PluginMethod
    public void readText(PluginCall call) {
        String uriString = call.getString("uri", "");
        JSObject response = new JSObject();
        response.put("text", "");
        if (uriString == null || uriString.isEmpty()) {
            call.resolve(response);
            return;
        }
        try {
            response.put("text", readTextFromUri(getContext().getContentResolver(), Uri.parse(uriString)));
        } catch (Exception ex) {
            call.reject("读取文件失败：" + ex.getMessage());
            return;
        }
        call.resolve(response);
    }

    private static String readTextFromUri(ContentResolver resolver, Uri uri) throws Exception {
        try (InputStream stream = resolver.openInputStream(uri)) {
            if (stream == null) {
                return "";
            }
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = stream.read(chunk)) > 0) {
                buffer.write(chunk, 0, read);
            }
            return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    @PluginMethod
    public void getDisplayName(PluginCall call) {
        String uriString = call.getString("uri", "");
        JSObject response = new JSObject();
        response.put("name", uriString == null ? "" : getDisplayName(uriString));
        call.resolve(response);
    }

    private String getDisplayName(String uriString) {
        try {
            Uri uri = Uri.parse(uriString);
            try (Cursor cursor = getContext().getContentResolver().query(
                    uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (index >= 0 && !cursor.isNull(index)) {
                        return cursor.getString(index);
                    }
                }
            }
            String last = uri.getLastPathSegment();
            return last == null ? "" : last;
        } catch (Exception ex) {
            return "";
        }
    }
}
