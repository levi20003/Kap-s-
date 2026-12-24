package android.content;

import java.util.HashMap;
import java.util.Map;

/** In-memory stand-in for the desktop test of DriveSync. */
public class SharedPreferences {
    private final Map<String, Object> m = new HashMap<>();
    public synchronized String getString(String k, String d) { return m.containsKey(k) ? (String) m.get(k) : d; }
    public Editor edit() { return new Editor(); }
    public class Editor {
        public Editor putString(String k, String v) { synchronized (SharedPreferences.this) { m.put(k, v); } return this; }
        public Editor putLong(String k, long v) { synchronized (SharedPreferences.this) { m.put(k, v); } return this; }
        public Editor remove(String k) { synchronized (SharedPreferences.this) { m.remove(k); } return this; }
        public void apply() {}
    }
}
