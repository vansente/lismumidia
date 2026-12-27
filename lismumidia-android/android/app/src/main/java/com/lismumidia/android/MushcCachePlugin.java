package com.lismumidia.android;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.concurrent.locks.ReentrantLock;

/**
 * mushc 缓存：在应用安装/数据目录下维护一个名为 mushc 的 SQLite 文件，
 * 把听过的音乐（完整音频流）以 BLOB 形式缓存在文件内。
 * 播放命中缓存时把 BLOB 物化为 files/mushc-cache/<key>.<ext> 并返回 file:// 地址，
 * 由 WebView 直接播放，无需再次联网解析。
 * 提供统计与清空能力；清空只删本插件管理的数据，不触碰用户其他文件。
 */
@CapacitorPlugin(name = "MushcCachePlugin")
public class MushcCachePlugin extends Plugin {

    private static final String TAG = "MushcCachePlugin";
    /** 缓存容器文件名（应用数据目录下） */
    private static final String DB_FILE = "mushc";
    /** 物化播放文件目录（cache 命中时提取到此处） */
    private static final String EXTRACT_DIR = "mushc-cache";

    private final ReentrantLock lock = new ReentrantLock(true);
    private MushcOpenHelper helper;

    @Override
    public void load() {
        super.load();
        helper = new MushcOpenHelper(getContext());
        try (SQLiteDatabase db = helper.getWritableDatabase()) {
            db.execSQL("PRAGMA journal_mode=WAL");
        } catch (Exception error) {
            Log.w(TAG, "mushc 缓存初始化失败: " + error.getMessage());
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (helper != null) {
            try {
                helper.close();
            } catch (Exception ignored) {
                // 关闭时忽略
            }
            helper = null;
        }
        super.handleOnDestroy();
    }

    /** 容器信息：确保 mushc 文件与提取目录就绪，返回路径与占用 */
    @PluginMethod
    public void ensure(PluginCall call) {
        File dbFile = dbFile();
        ensureExtractDir();
        JSObject result = new JSObject();
        result.put("path", dbFile.getAbsolutePath());
        result.put("exists", dbFile.exists());
        long size = dbFile.exists() ? dbFile.length() : 0L;
        result.put("containerBytes", size);
        Stats stats = stats();
        result.put("fileCount", stats.fileCount);
        result.put("totalBytes", stats.totalBytes);
        call.resolve(result);
    }

    /** 由代理旁路写入缓存：把临时文件整体读入 mushc 容器的 BLOB 表 */
    @PluginMethod
    public void commit(PluginCall call) {
        String key = call.getString("key", "");
        String tempPath = call.getString("filePath", "");
        String ext = call.getString("ext", "bin");
        String mime = call.getString("mime", "");
        String title = call.getString("title", "");
        String artist = call.getString("artist", "");
        if (key.isEmpty() || tempPath.isEmpty()) {
            call.reject("缓存写入参数缺失");
            return;
        }
        try {
            long bytes = commit(getContext(), key, tempPath, ext, mime, title, artist);
            JSObject result = new JSObject();
            result.put("key", key);
            result.put("bytes", bytes);
            call.resolve(result);
        } catch (Exception error) {
            Log.w(TAG, "mushc 写入失败: " + error.getMessage());
            call.reject("缓存写入失败");
        }
    }

    /**
     * 播放命中：把对应 BLOB 提取为 files/mushc-cache/<key>.<ext>，返回 file:// 地址。
     * 文件已存在且大小一致时直接复用。
     */
    @PluginMethod
    public void materialize(PluginCall call) {
        String key = call.getString("key", "");
        if (key.isEmpty()) {
            call.reject("缓存键缺失");
            return;
        }
        try {
            JSObject result = new JSObject();
            boolean hit = materialize(getContext(), key, result);
            call.resolve(result);
        } catch (Exception error) {
            Log.w(TAG, "mushc 提取失败: " + error.getMessage());
            call.reject("缓存提取失败");
        }
    }

    /** 清空全部缓存（只删 mushc 容器内数据与提取目录中本插件管理的文件） */
    @PluginMethod
    public void clear(PluginCall call) {
        try {
            int removed = clear(getContext());
            JSObject result = new JSObject();
            result.put("removed", removed);
            call.resolve(result);
        } catch (Exception error) {
            Log.w(TAG, "mushc 清空失败: " + error.getMessage());
            call.reject("缓存清空失败");
        }
    }

    /** 缓存统计：文件数量与总字节数 */
    @PluginMethod
    public void stats(PluginCall call) {
        Stats stats = stats();
        JSObject result = new JSObject();
        result.put("dir", new File(getContext().getFilesDir(), DB_FILE).getAbsolutePath());
        result.put("fileCount", stats.fileCount);
        result.put("totalBytes", stats.totalBytes);
        call.resolve(result);
    }

    // ---------- 静态核心逻辑：供插件方法与 AudioProxyPlugin 旁路复用 ----------

    private static final class Stats {
        final long fileCount;
        final long totalBytes;

        Stats(long fileCount, long totalBytes) {
            this.fileCount = fileCount;
            this.totalBytes = totalBytes;
        }
    }

    private static File dbFile(Context context) {
        return new File(context.getFilesDir(), DB_FILE);
    }

    private File dbFile() {
        return dbFile(getContext());
    }

    private void ensureExtractDir() {
        File dir = new File(getContext().getFilesDir(), EXTRACT_DIR);
        if (!dir.exists() && !dir.mkdirs()) {
            Log.w(TAG, "mushc 提取目录创建失败: " + dir.getAbsolutePath());
        }
    }

    /** 打开容器（每次操作独立连接，避免长事务持锁） */
    private SQLiteDatabase openDb() {
        return helper.getWritableDatabase();
    }

    private Stats stats() {
        if (helper == null) {
            return new Stats(0, 0);
        }
        lock.lock();
        try (SQLiteDatabase db = helper.getReadableDatabase()) {
            long count = 0;
            long bytes = 0;
            try (android.database.Cursor cursor = db.query(
                    "audio_cache", new String[]{"COUNT(*)", "COALESCE(SUM(LENGTH(data)),0)"},
                    null, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    count = cursor.getLong(0);
                    bytes = cursor.getLong(1);
                }
            }
            return new Stats(count, bytes);
        } catch (Exception error) {
            Log.w(TAG, "mushc 统计失败: " + error.getMessage());
            return new Stats(0, 0);
        } finally {
            lock.unlock();
        }
    }

    /**
     * 把临时音频文件写入 mushc 容器。key 为音频缓存键，ext 为扩展名。
     * 返回写入的字节数。供 AudioProxyPlugin 旁路写入复用。
     */
    public static long commit(Context context, String key, String tempPath, String ext,
                              String mime, String title, String artist) throws IOException {
        File temp = new File(tempPath);
        if (!temp.exists()) {
            return 0L;
        }
        byte[] data = Files.readAllBytes(temp.toPath());
        MushcOpenHelper holder = new MushcOpenHelper(context);
        try (SQLiteDatabase db = holder.getWritableDatabase()) {
            db.execSQL("PRAGMA journal_mode=WAL");
            db.execSQL("CREATE TABLE IF NOT EXISTS audio_cache ("
                    + "key TEXT PRIMARY KEY, ext TEXT, mime TEXT, title TEXT, artist TEXT,"
                    + "size INTEGER, created_at INTEGER, data BLOB)");
            db.execSQL("DELETE FROM audio_cache WHERE key = ?", new Object[]{key});
            db.execSQL("INSERT INTO audio_cache (key, ext, mime, title, artist, size, created_at, data)"
                            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    new Object[]{key, ext, mime, title, artist, (long) data.length,
                            System.currentTimeMillis(), data});
            db.close();
        } finally {
            temp.delete();
        }
        return data.length;
    }

    /**
     * 物化缓存为可播放的 file:// 文件。命中返回 true 并填充 result。
     */
    static boolean materialize(Context context, String key, JSObject result) throws IOException {
        File dir = new File(context.getFilesDir(), EXTRACT_DIR);
        if (!dir.exists() && !dir.mkdirs()) {
            return false;
        }
        MushcOpenHelper holder = new MushcOpenHelper(context);
        String ext = "bin";
        long size = 0L;
        try (SQLiteDatabase db = holder.getReadableDatabase()) {
            try (android.database.Cursor cursor = db.query(
                    "audio_cache", new String[]{"ext", "size", "data"},
                    "key = ?", new String[]{key}, null, null, null)) {
                if (cursor == null || !cursor.moveToFirst()) {
                    return false;
                }
                ext = cursor.getString(0);
                if (ext == null || ext.isEmpty()) {
                    ext = "bin";
                }
                size = cursor.getLong(1);
                byte[] data = cursor.getBlob(2);
                if (data == null || data.length == 0) {
                    return false;
                }
                File target = new File(dir, key + "." + ext);
                if (!target.exists() || target.length() != data.length) {
                    File tmp = new File(dir, key + "." + ext + ".tmp");
                    try (OutputStream output = new FileOutputStream(tmp)) {
                        output.write(data);
                    }
                    if (!tmp.renameTo(target)) {
                        // 部分文件系统 rename 失败时退化为复制
                        try (OutputStream output = new FileOutputStream(target)) {
                            output.write(data);
                        }
                        tmp.delete();
                    }
                }
                result.put("path", target.getAbsolutePath());
                result.put("url", "file://" + target.getAbsolutePath());
                result.put("size", target.length());
            }
        } catch (Exception error) {
            Log.w(TAG, "mushc 提取失败: " + error.getMessage());
            return false;
        } finally {
            try {
                holder.close();
            } catch (Exception ignored) {
                // 忽略
            }
        }
        return true;
    }

    /** 清空全部缓存，返回移除的条目数 */
    static int clear(Context context) {
        MushcOpenHelper holder = new MushcOpenHelper(context);
        int removed = 0;
        try (SQLiteDatabase db = holder.getWritableDatabase()) {
            db.execSQL("PRAGMA journal_mode=WAL");
            db.execSQL("CREATE TABLE IF NOT EXISTS audio_cache ("
                    + "key TEXT PRIMARY KEY, ext TEXT, mime TEXT, title TEXT, artist TEXT,"
                    + "size INTEGER, created_at INTEGER, data BLOB)");
            try (android.database.Cursor cursor = db.query(
                    "audio_cache", new String[]{"COUNT(*)"}, null, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    removed = cursor.getInt(0);
                }
            }
            db.execSQL("DELETE FROM audio_cache");
            db.close();
        } catch (Exception error) {
            Log.w(TAG, "mushc 清空失败: " + error.getMessage());
        } finally {
            try {
                holder.close();
            } catch (Exception ignored) {
                // 忽略
            }
        }
        File dir = new File(context.getFilesDir(), EXTRACT_DIR);
        File[] files = dir.listFiles();
        if (files != null) {
            for (File file : files) {
                file.delete();
            }
        }
        return removed;
    }

    /** mushc 容器的 SQLite 帮助类 */
    private static final class MushcOpenHelper extends SQLiteOpenHelper {
        MushcOpenHelper(Context context) {
            super(context, DB_FILE, null, 1);
        }

        @Override
        public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE IF NOT EXISTS audio_cache ("
                    + "key TEXT PRIMARY KEY, ext TEXT, mime TEXT, title TEXT, artist TEXT,"
                    + "size INTEGER, created_at INTEGER, data BLOB)");
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            db.execSQL("DROP TABLE IF EXISTS audio_cache");
            onCreate(db);
        }
    }
}
