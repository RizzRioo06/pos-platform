package com.example.posplatform.printing;

public interface PrinterAdapter {
    PrintResult print(PrintPayload payload) throws Exception;
    boolean isConnected();
}
