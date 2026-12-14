package com.example.posplatform.printing;

import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;

public class BluetoothPrintFallbackTest {
    private PrinterWriteException failure(boolean uncertain) {
        return new PrinterWriteException("fake", "write", 0, uncertain, new Exception("isolated failure"));
    }

    @Test public void bleSuccessStopsFallbackAndSppKeepsRasterBytes() throws Exception {
        byte[] raster = {0x1d, 0x76, 0x30, 0, 1, 0, 1, 0, (byte) 0xff};
        for (String successful : Arrays.asList("B3", "B2", "SPP")) {
            List<String> calls = new ArrayList<>();
            String result = BluetoothPrintFallback.print(raster, (profile, bytes) -> {
                calls.add(profile);
                assertSame(raster, bytes); // No ASCII/English replacement on any path.
                if (!profile.equals(successful)) throw failure(false);
            });
            assertEquals(successful, result);
            assertEquals(Arrays.asList("B3", "B2", "SPP").subList(0, calls.size()), calls);
            assertEquals(Arrays.asList("B3", "B2", "SPP").indexOf(successful) + 1, calls.size());
        }
    }

    @Test public void possibleDeliveryStopsEveryLaterTransportIncludingOnSpp() throws Exception {
        for (int stopAt = 1; stopAt <= 3; stopAt++) {
            final int uncertainAttempt = stopAt;
            int[] calls = {0};
            PrinterWriteException error = assertThrows(PrinterWriteException.class, () ->
                BluetoothPrintFallback.print(new byte[] {1}, (profile, bytes) -> {
                    throw failure(++calls[0] == uncertainAttempt);
                }));
            assertFalse(PrinterWriteException.isRetrySafe(error));
            assertEquals(stopAt, calls[0]);
        }
    }

    @Test public void unclassifiedFailureCannotTriggerFallback() {
        int[] calls = {0};
        assertThrows(Exception.class, () -> BluetoothPrintFallback.print(new byte[] {1}, (profile, bytes) -> {
            calls[0]++;
            throw new Exception("Unclassified delivery");
        }));
        assertEquals(1, calls[0]);
    }
}
