package com.example.posplatform.printing;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

/** Shared by the background service and foreground plugins, including connection cleanup. */
public final class PrinterAccess {
    private static final ConcurrentHashMap<String, ReentrantLock> LOCKS = new ConcurrentHashMap<>();

    private PrinterAccess() {}

    public interface Operation {
        void run() throws Exception;
    }

    public static void run(String printerKey, Operation operation) throws Exception {
        ReentrantLock lock = LOCKS.computeIfAbsent(printerKey, key -> new ReentrantLock(true));
        lock.lockInterruptibly();
        try {
            operation.run();
        } finally {
            lock.unlock();
        }
    }
}
