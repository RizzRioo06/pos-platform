package com.example.posplatform.printing;

import java.io.IOException;

public final class UsbTransfer {
    public interface Writer {
        int write(byte[] bytes, int offset, int length) throws Exception;
    }

    private UsbTransfer() {}

    public static void writeFully(byte[] bytes, int chunkSize, Writer writer) throws Exception {
        int offset = 0;
        boolean attempted = false;
        try {
            while (offset < bytes.length) {
                int length = Math.min(chunkSize, bytes.length - offset);
                attempted = true;
                int written = writer.write(bytes, offset, length);
                if (written <= 0 || written > length) {
                    throw new IOException("USB bulkTransfer returned " + written + " requested=" + length);
                }
                offset += written;
            }
        } catch (Exception error) {
            throw new PrinterWriteException("usb", "write", offset, attempted, error);
        }
    }
}
