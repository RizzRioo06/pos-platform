package com.ahnyarhouse.pos.printing;

public final class PrintPayload {
    public final String jobId;
    public final String printerId;
    public final String content;
    public final int attemptNumber;

    public PrintPayload(String jobId, String printerId, String content, int attemptNumber) {
        this.jobId = jobId;
        this.printerId = printerId;
        this.content = content == null ? "" : content;
        this.attemptNumber = attemptNumber;
    }
}
