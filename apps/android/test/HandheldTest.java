package app.mdcompanion;

public class HandheldTest {
    public static void main(String[] args) {
        for (String model : new String[]{"Retroid Pocket Flip2", "Retroid Pocket Flip2 (D1100)", "Retroid Pocket Duo"}) {
            if (!Handheld.builtInController(model)) throw new AssertionError(model);
        }
        for (String model : new String[]{null, "", "Phone", "Surface Duo", "Retroid Pocket Flip", "Retroid Pocket Flip20"}) {
            if (Handheld.builtInController(model)) throw new AssertionError(model);
        }
        System.out.println("ok");
    }
}
