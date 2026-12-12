package com.example.posplatform.printing;

import static org.junit.Assert.*;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class PrinterTransportTest {
    @Test public void simultaneousServiceAndPluginCallsShareOwnership() throws Exception {
        ExecutorService workers = Executors.newFixedThreadPool(8);
        AtomicInteger active = new AtomicInteger();
        AtomicInteger maxActive = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> calls = new ArrayList<>();
        try {
            for (int i = 0; i < 24; i++) calls.add(workers.submit(() -> {
                start.await();
                PrinterAccess.run("bluetooth", () -> {
                    int count = active.incrementAndGet();
                    maxActive.accumulateAndGet(count, Math::max);
                    try { Thread.sleep(2); } finally { active.decrementAndGet(); }
                });
                return null;
            }));
            start.countDown();
            for (Future<?> call : calls) call.get(5, TimeUnit.SECONDS);
            assertEquals(1, maxActive.get());
        } finally { workers.shutdownNow(); }
    }

    @Test public void failedOperationClosesBeforeNextCallerReconnects() throws Exception {
        List<String> lifecycle = new ArrayList<>();
        IOException cause = new IOException("connection reset");
        try {
            PrinterAccess.run("network:test:9100", () -> {
                lifecycle.add("connect-1");
                try { throw cause; } finally { lifecycle.add("close-1"); }
            });
            fail("Expected failure");
        } catch (IOException error) { assertSame(cause, error); }
        PrinterAccess.run("network:test:9100", () -> {
            lifecycle.add("connect-2"); lifecycle.add("write-2"); lifecycle.add("close-2");
        });
        assertEquals(java.util.Arrays.asList("connect-1", "close-1", "connect-2", "write-2", "close-2"), lifecycle);
    }

    @Test public void usbShortTransfersSendEveryByteExactlyOnce() throws Exception {
        byte[] data = new byte[] {1, 2, 3, 4, 5, 6, 7};
        ByteArrayOutputStream received = new ByteArrayOutputStream();
        UsbTransfer.writeFully(data, 4, (bytes, offset, length) -> {
            int accepted = Math.min(2, length);
            received.write(bytes, offset, accepted);
            return accepted;
        });
        assertArrayEquals(data, received.toByteArray());
    }

    @Test public void usbWriteFailurePreservesProgressAndBlocksWholeReceiptRetry() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        try {
            UsbTransfer.writeFully(new byte[8], 4, (bytes, offset, length) -> calls.incrementAndGet() == 1 ? 2 : -1);
            fail("Expected failure");
        } catch (PrinterWriteException error) {
            assertEquals(2, error.acceptedBytes);
            assertTrue(error.deliveryPossible);
            assertFalse(PrinterWriteException.isRetrySafe(error));
            assertTrue(error.getMessage().contains("bulkTransfer returned -1"));
            assertTrue(error.getMessage().contains("java.io.IOException"));
            assertEquals("write", error.phase);
        }
    }

    @Test public void zeroTransferFailsAndConnectionErrorsRemainSafeToRetry() throws Exception {
        try {
            UsbTransfer.writeFully(new byte[1], 4, (bytes, offset, length) -> 0);
            fail("Zero must not skip data or loop forever");
        } catch (PrinterWriteException error) { assertTrue(error.deliveryPossible); }
        IOException cause = new IOException("GATT status=133 state=0");
        PrinterWriteException error = new PrinterWriteException("ble/B3", "connect", 0, false, cause);
        assertTrue(PrinterWriteException.isRetrySafe(error));
        assertSame(cause, error.getCause());
        assertTrue(error.getMessage().contains("status=133"));
    }
}
