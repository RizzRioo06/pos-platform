package com.example.posplatform.printing;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

public final class PrintStateMachine {
    private static final Map<String, Set<String>> TRANSITIONS = new HashMap<>();

    static {
        TRANSITIONS.put("PENDING", set("QUEUED", "DISPATCHED", "CANCELLED"));
        TRANSITIONS.put("QUEUED", set("DISPATCHED", "CANCELLED"));
        TRANSITIONS.put("DISPATCHED", set("RECEIVED", "FAILED", "CANCELLED"));
        TRANSITIONS.put("RECEIVED", set("PRINTING", "FAILED", "CANCELLED"));
        TRANSITIONS.put("PRINTING", set("PRINTED", "FAILED"));
        TRANSITIONS.put("PRINTED", set());
        TRANSITIONS.put("FAILED", set("RETRYING", "CANCELLED"));
        TRANSITIONS.put("RETRYING", set("DISPATCHED", "FAILED", "CANCELLED"));
        TRANSITIONS.put("CANCELLED", set());
    }

    private PrintStateMachine() {}

    public static boolean canTransition(String current, String next) {
        Set<String> allowed = TRANSITIONS.get(current);
        return allowed != null && allowed.contains(next);
    }

    public static String failureStatus(int attemptCount, int maxAttempts) {
        return attemptCount < maxAttempts ? "RETRYING" : "FAILED";
    }

    private static Set<String> set(String... values) {
        return new HashSet<>(Arrays.asList(values));
    }
}
