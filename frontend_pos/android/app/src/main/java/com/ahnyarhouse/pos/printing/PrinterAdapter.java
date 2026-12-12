package com.ahnyarhouse.pos.printing;

public interface PrinterAdapter {
    PrintResult print(PrintPayload payload) throws Exception;
    boolean isConnected();
}
