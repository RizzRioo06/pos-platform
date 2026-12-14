package com.example.posplatform.printing;

import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.PriorityQueue;

public final class PrintQueueManager {
    public static final class Job {
        public final String id;
        public final String printerId;
        public final String content;
        public final int priority;
        public final long createdAt;
        public final int maxAttempts;
        public int attempts;
        public String status;

        public Job(String id, String printerId, String content, int priority, long createdAt, int maxAttempts) {
            this.id = id;
            this.printerId = printerId;
            this.content = content;
            this.priority = priority;
            this.createdAt = createdAt;
            this.maxAttempts = maxAttempts;
            this.status = "QUEUED";
        }
    }

    private final Object lock = new Object();
    private final Map<String, Job> knownJobs = new HashMap<>();
    private final PriorityQueue<Job> queue = new PriorityQueue<>(
        Comparator.<Job>comparingInt(job -> job.priority).reversed().thenComparingLong(job -> job.createdAt)
    );
    private boolean processing = false;

    public boolean enqueue(Job job) {
        synchronized (lock) {
            if (knownJobs.containsKey(job.id)) return false;
            knownJobs.put(job.id, job);
            queue.offer(job);
            return true;
        }
    }

    public void drain(PrinterAdapter printerAdapter) throws Exception {
        synchronized (lock) {
            if (processing) return;
            processing = true;
        }

        try {
            while (true) {
                Job job;
                synchronized (lock) {
                    job = queue.poll();
                }
                if (job == null) return;
                if ("PRINTED".equals(job.status) || "FAILED".equals(job.status)) continue;

                job.status = "PRINTING";
                job.attempts++;
                PrintResult result = printerAdapter.print(
                    new PrintPayload(job.id, job.printerId, job.content, job.attempts)
                );

                if (result.success) {
                    job.status = "PRINTED";
                    continue;
                }

                job.status = PrintStateMachine.failureStatus(job.attempts, job.maxAttempts);
                if ("RETRYING".equals(job.status)) {
                    synchronized (lock) {
                        queue.offer(job);
                    }
                }
            }
        } finally {
            synchronized (lock) {
                processing = false;
            }
        }
    }

    public Job get(String id) {
        synchronized (lock) {
            return knownJobs.get(id);
        }
    }
}
