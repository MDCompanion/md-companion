package app.mdcompanion;

public final class AssetPolicyTest {
    static void check(boolean expected, String address, boolean page) {
        if (AssetPolicy.accepts(address, page) != expected) throw new AssertionError(address);
    }

    public static void main(String[] args) {
        String root = AssetPolicy.ORIGIN + "/";
        for (String page : new String[] {root, root + "?launch=7", root + "?panel=1&size=1280x960",
                root + "index.html?play=sample", AssetPolicy.ORIGIN + ":443/"}) {
            check(true, page, true);
            check(true, page, false);
        }
        for (String asset : new String[] {"packages/standalone/boot.js", "__launch/rom?id=2",
                "__saves/list", "__saves/file?key=save%2Fsample"}) {
            check(true, root + asset, false);
            check(false, root + asset, true);
        }
        for (String bad : new String[] {null, "file:///index.html", "content://local/", "data:text/html,x",
                "about:blank", "http://appassets.androidplatform.net/", "https://other.invalid/",
                "https://user@appassets.androidplatform.net/", AssetPolicy.ORIGIN + ":444/",
                AssetPolicy.ORIGIN + ".invalid/", root + "../other", root + "%2e%2e/other",
                root + "/anything", root + "bad path"}) {
            check(false, bad, false);
            check(false, bad, true);
        }
        if (!AssetPolicy.CSP.contains("frame-src 'none'") || !AssetPolicy.CSP.contains("object-src 'none'"))
            throw new AssertionError("unexpected frame policy");
        System.out.println("ok");
    }
}
