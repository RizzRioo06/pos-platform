package com.example.posplatform.printing;

/** Transport acceptance cannot prove that a receipt did, or did not, physically print. */
public class PrinterWriteException extends Exception {
    public final String transport;
    public final String phase;
    public final int acceptedBytes;
    public final boolean deliveryPossible;

    public PrinterWriteException(String transport, String phase, int acceptedBytes,
        boolean deliveryPossible, Throwable cause) {
        super("transport=" + transport + " phase=" + phase + " acceptedBytes=" + acceptedBytes +
            " deliveryPossible=" + deliveryPossible + " cause=" + cause.getClass().getName() +
            ": " + cause.getMessage(), cause);
        this.transport = transport;
        this.phase = phase;
        this.acceptedBytes = acceptedBytes;
        this.deliveryPossible = deliveryPossible;
    }

    public static boolean isRetrySafe(Exception error) {
        return error instanceof PrinterWriteException && !((PrinterWriteException) error).deliveryPossible;
    }
}
