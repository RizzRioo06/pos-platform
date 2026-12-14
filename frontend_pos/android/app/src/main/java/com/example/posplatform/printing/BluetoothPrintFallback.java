package com.example.posplatform.printing;

/** Transport changes must never translate or strip the rendered ticket. */
public final class BluetoothPrintFallback {
    public interface Attempt { void print(String profile, byte[] bytes) throws Exception; }
    private BluetoothPrintFallback() {}

    public static String print(byte[] bytes, Attempt attempt) throws Exception {
        return print(bytes, "AUTO", false, attempt);
    }

    public static String print(byte[] bytes, String selectedProfile, boolean retryAfterPartialFailure,
        Attempt attempt) throws Exception {
        String[] profiles;
        // Explicit SPP selection means the operator wants the paired Classic printer path.
        // Falling back to BLE after an SPP connection failure hides the useful SPP error
        // and can make the saved transport appear to be ignored.
        if ("SPP".equals(selectedProfile)) profiles = new String[] {"SPP"};
        else if ("BLE_RELIABLE".equals(selectedProfile)) profiles = new String[] {"BR", "SPP", "B3", "B2"};
        else profiles = new String[] {"B3", "B2", "SPP"};

        Exception lastError = null;
        for (String profile : profiles) {
            try {
                attempt.print(profile, bytes);
                return "BR".equals(profile) ? "BLE_RELIABLE" : profile;
            } catch (Exception error) {
                if (!PrinterWriteException.isRetrySafe(error) && !retryAfterPartialFailure) throw error;
                if (lastError != null) error.addSuppressed(lastError);
                lastError = error;
            }
        }
        throw lastError == null ? new Exception("No Bluetooth transport profile was attempted.") : lastError;
    }
}
