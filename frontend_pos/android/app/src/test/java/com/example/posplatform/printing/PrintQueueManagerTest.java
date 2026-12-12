package com.example.posplatform.printing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PrintQueueManagerTest {
    @Test
    public void rejectsDuplicateJobsAndUsesPriorityOrder() throws Exception {
        PrintQueueManager queue = new PrintQueueManager();
        assertTrue(queue.enqueue(new PrintQueueManager.Job("low", "kitchen", "low", 0, 1, 3)));
        assertTrue(queue.enqueue(new PrintQueueManager.Job("high", "kitchen", "high", 10, 2, 3)));
        assertFalse(queue.enqueue(new PrintQueueManager.Job("high", "kitchen", "high duplicate", 10, 2, 3)));

        FakePrinterAdapter printer = new FakePrinterAdapter(FakePrinterAdapter.Mode.SUCCESS, 0);
        queue.drain(printer);

        assertEquals("high", printer.getPrintedJobIds().get(0));
        assertEquals("low", printer.getPrintedJobIds().get(1));
        assertEquals(1, printer.getMaxActivePrints());
    }

    @Test
    public void retriesUntilMaxAttemptsThenFails() throws Exception {
        PrintQueueManager queue = new PrintQueueManager();
        queue.enqueue(new PrintQueueManager.Job("paper", "kitchen", "paper", 0, 1, 2));

        FakePrinterAdapter printer = new FakePrinterAdapter(FakePrinterAdapter.Mode.OUT_OF_PAPER, 0);
        queue.drain(printer);

        PrintQueueManager.Job job = queue.get("paper");
        assertEquals("FAILED", job.status);
        assertEquals(2, job.attempts);
        assertEquals(1, printer.getMaxActivePrints());
    }

    @Test
    public void stateMachineRejectsInvalidTransitions() {
        assertTrue(PrintStateMachine.canTransition("DISPATCHED", "RECEIVED"));
        assertTrue(PrintStateMachine.canTransition("PRINTING", "PRINTED"));
        assertFalse(PrintStateMachine.canTransition("QUEUED", "PRINTED"));
        assertFalse(PrintStateMachine.canTransition("PRINTED", "FAILED"));
    }
}
