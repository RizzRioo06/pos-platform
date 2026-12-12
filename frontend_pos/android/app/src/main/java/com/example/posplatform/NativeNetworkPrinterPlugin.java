package com.example.posplatform;

import com.example.posplatform.printing.PrinterAccess;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeNetworkPrinter")
public class NativeNetworkPrinterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void print(PluginCall call) {
        String ipAddress = call.getString("ipAddress", "").trim();
        Integer port = call.getInt("port");
        String base64 = call.getString("base64", "");

        if (ipAddress.isEmpty()) {
            call.reject("Printer IP address is required.");
            return;
        }

        int printerPort = port == null || port < 1 ? 9100 : port;

        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("Invalid network print payload.", error);
            return;
        }

        executor.submit(() -> printToNetworkPrinter(call, ipAddress, printerPort, bytes));
    }

    private void printToNetworkPrinter(PluginCall call, String ipAddress, int port, byte[] bytes) {
        try {
            PrinterAccess.run("network:" + ipAddress + ":" + port, () -> printToNetworkPrinterUnlocked(call, ipAddress, port, bytes));
        } catch (Exception error) {
            call.reject("Printer operation failed: " + error.getMessage(), error);
        }
    }

    private void printToNetworkPrinterUnlocked(PluginCall call, String ipAddress, int port, byte[] bytes) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(ipAddress, port), 5000);
            socket.setSoTimeout(5000);
            OutputStream outputStream = socket.getOutputStream();
            outputStream.write(bytes);
            outputStream.flush();

            JSObject result = new JSObject();
            result.put("printed", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Unable to print to network printer at " + ipAddress + ":" + port + ".", error);
        }
    }
}
