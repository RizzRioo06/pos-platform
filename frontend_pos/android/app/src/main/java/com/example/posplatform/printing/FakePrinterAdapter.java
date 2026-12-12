package com.example.posplatform.printing;

import java.util.ArrayList;
import java.util.List;

public final class FakePrinterAdapter implements PrinterAdapter {
    public enum Mode {
        SUCCESS,
        TIMEOUT,
        DISCONNECTED,
        OUT_OF_PAPER,
        COVER_OPEN,
        UNSUPPORTED_TEXT,
        DELAYED_COMPLETION,
        PARTIAL_FAILURE
    }

    private final Mode mode;
    private final long delayMs;
    private boolean connected = true;
    private int activePrints = 0;
    private int maxActivePrints = 0;
    private final List<String> printedJobIds = new ArrayList<>();

    public FakePrinterAdapter(Mode mode, long delayMs) {
        this.mode = mode;
        this.delayMs = delayMs;
        if (mode == Mode.DISCONNECTED) connected = false;
    }

    @Override
    public synchronized boolean isConnected() {
        return connected;
    }

    @Override
    public PrintResult print(PrintPayload payload) throws Exception {
        synchronized (this) {
            activePrints++;
            maxActivePrints = Math.max(maxActivePrints, activePrints);
        }

        try {
            if (delayMs > 0 || mode == Mode.DELAYED_COMPLETION) {
                Thread.sleep(Math.max(delayMs, 100));
            }
            if (!connected) return PrintResult.failure("PRINTER_DISCONNECTED", "Simulated disconnected printer");
            if (mode == Mode.TIMEOUT) return PrintResult.failure("PRINTER_TIMEOUT", "Simulated printer timeout");
            if (mode == Mode.OUT_OF_PAPER) return PrintResult.failure("OUT_OF_PAPER", "Simulated out of paper");
            if (mode == Mode.COVER_OPEN) return PrintResult.failure("COVER_OPEN", "Simulated cover open");
            if (mode == Mode.UNSUPPORTED_TEXT) return PrintResult.failure("UNSUPPORTED_TEXT", "Simulated unsupported text");
            if (mode == Mode.PARTIAL_FAILURE) return PrintResult.failure("PARTIAL_FAILURE", "Simulated partial failure");

            synchronized (this) {
                printedJobIds.add(payload.jobId);
            }
            return PrintResult.success();
        } finally {
            synchronized (this) {
                activePrints--;
            }
        }
    }

    public synchronized int getMaxActivePrints() {
        return maxActivePrints;
    }

    public synchronized List<String> getPrintedJobIds() {
        return new ArrayList<>(printedJobIds);
    }
}
