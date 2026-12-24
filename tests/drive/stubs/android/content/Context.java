package android.content;

import java.io.File;

/** A phone's private folders under one temp directory. */
public class Context {
    public static final int MODE_PRIVATE = 0;
    public static final String CONNECTIVITY_SERVICE = "connectivity";
    private final File root;
    private final SharedPreferences prefs = new SharedPreferences();
    public Context(File root) { this.root = root; }
    private File sub(String n) { File f = new File(root, n); f.mkdirs(); return f; }
    public SharedPreferences getSharedPreferences(String n, int mode) { return prefs; }
    public File getFilesDir() { return sub("files"); }
    public File getNoBackupFilesDir() { return sub("no_backup"); }
    public File getCacheDir() { return sub("cache"); }
    public Object getSystemService(String n) { return null; }
}
