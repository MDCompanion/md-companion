package app.mdcompanion;

/** A built-in pad is there even before Android lists the input device. */
final class Handheld {
    static boolean builtInController(String model) {
        return "Retroid Pocket Flip2".equalsIgnoreCase(model)
                || "Retroid Pocket Flip2 (D1100)".equalsIgnoreCase(model)
                || "Retroid Pocket Duo".equalsIgnoreCase(model);
    }
}
