package com.example.posplatform.printing;

public final class PrintResult {
    public final boolean success;
    public final String errorCode;
    public final String message;

    private PrintResult(boolean success, String errorCode, String message) {
        this.success = success;
        this.errorCode = errorCode;
        this.message = message;
    }

    public static PrintResult success() {
        return new PrintResult(true, null, null);
    }

    public static PrintResult failure(String errorCode, String message) {
        return new PrintResult(false, errorCode, message);
    }
}
