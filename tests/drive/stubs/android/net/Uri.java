package android.net;

public class Uri {
    private final String s;
    private Uri(String s) { this.s = s; }
    public static Uri parse(String s) { return new Uri(s); }
    public static Uri fromFile(java.io.File f) { return new Uri("file://" + f.getPath()); }
    public String getLastPathSegment() { return s.substring(s.lastIndexOf('/') + 1); }
    @Override public String toString() { return s; }
}
