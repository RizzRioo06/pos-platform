package com.example.posplatform;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeDocumentPrinter")
public class NativeDocumentPrinterPlugin extends Plugin {
    private WebView activePrintView;

    @PluginMethod
    public void printHtml(PluginCall call) {
        String html = call.getString("html");
        String jobName = call.getString("jobName", "POS Platform QR");

        if (html == null || html.trim().isEmpty()) {
            call.reject("Printable HTML is required.");
            return;
        }

        getActivity().runOnUiThread(() -> {
            try {
                if (activePrintView != null) {
                    activePrintView.destroy();
                }

                WebView printView = new WebView(getActivity());
                activePrintView = printView;
                printView.getSettings().setJavaScriptEnabled(false);
                printView.getSettings().setLoadsImagesAutomatically(true);
                printView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager printManager =
                            (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        if (printManager == null) {
                            call.reject("Android print service is unavailable.");
                            return;
                        }

                        PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(jobName);
                        PrintAttributes.MediaSize fiveByEight =
                            new PrintAttributes.MediaSize("POS_PLATFORM_5X8", "5 x 8 in", 5000, 8000);
                        PrintAttributes attributes = new PrintAttributes.Builder()
                            .setMediaSize(fiveByEight)
                            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                            .build();

                        printManager.print(jobName, adapter, attributes);
                        JSObject result = new JSObject();
                        result.put("opened", true);
                        call.resolve(result);
                    }
                });
                printView.loadDataWithBaseURL(
                    call.getString("baseUrl", "https://localhost/"),
                    html,
                    "text/html",
                    "UTF-8",
                    null
                );
            } catch (Exception error) {
                call.reject("Unable to open Android print dialog.", error);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (activePrintView != null) {
            activePrintView.destroy();
            activePrintView = null;
        }
    }
}
