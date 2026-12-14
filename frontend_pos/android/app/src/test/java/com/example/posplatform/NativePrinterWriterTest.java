package com.example.posplatform;

import static org.junit.Assert.*;

import com.example.posplatform.printing.PrinterWriteException;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.concurrent.*;
import org.junit.Test;

public class NativePrinterWriterTest {
    @Test public void freshConnectionPrintsAfterConnectionRefusal() throws Exception {
        int port;
        try (ServerSocket reservation = new ServerSocket(0)) { port = reservation.getLocalPort(); }
        try {
            NativePrinterWriter.print(null, "network_ip", "127.0.0.1", port, new byte[] {1});
            fail("Expected connection refusal");
        } catch (PrinterWriteException error) {
            assertEquals("connect", error.phase);
            assertTrue(PrinterWriteException.isRetrySafe(error));
            assertNotNull(error.getCause());
        }

        ExecutorService worker = Executors.newSingleThreadExecutor();
        byte[] receipt = new byte[] {0x1b, 0x40, 0x41, 0x0a};
        try (ServerSocket printer = new ServerSocket(port)) {
            printer.setSoTimeout(3000);
            Future<byte[]> received = worker.submit(() -> {
                try (Socket connection = printer.accept()) {
                    connection.setSoTimeout(3000);
                    return connection.getInputStream().readAllBytes();
                }
            });
            NativePrinterWriter.print(null, "network_ip", "127.0.0.1", port, receipt);
            assertArrayEquals(receipt, received.get(3, TimeUnit.SECONDS));
        } finally { worker.shutdownNow(); }
    }
}
