package hu.fogasnaplo.app;

/**
 * Which of the positions the phone reports belongs to the catch. The first answer usually comes from the mobile network, hundreds of metres off; the
 * satellites need some seconds. So it waits a little for a good one, and takes the best it has when the time is up. Nothing of Android in here:
 * tests/native.test.js runs it.
 */
final class PlacePick {
    static final long SOON = 8000, LAST = 20000; // ms: when a fair one will do, and when it stops waiting
    private static final float GOOD = 25, FAIR = 100; // metres
    private static final long OLD = 10 * 60000; // ms: a position measured earlier may be another place, at home for one: worse than none

    double lat, lng;
    float acc = Float.MAX_VALUE; // of the best so far, metres

    /** A position the phone reports, measured ageMs ago (acc 0: the phone does not know how exact it is). */
    void offer(double lat, double lng, float acc, long ageMs) {
        if (ageMs > OLD) return;
        float a = (acc > 0 ? acc : 1000) + Math.max(0, ageMs) / 1000f; // on foot along the bank: about a metre a second since then
        if (a >= this.acc) return;
        this.acc = a;
        this.lat = lat;
        this.lng = lng;
    }

    boolean any() { return acc < Float.MAX_VALUE; }

    /** Is the best one good enough after waiting this long? */
    boolean enough(long waited) { return waited >= LAST || acc <= GOOD || (waited >= SOON && acc <= FAIR); }
}
