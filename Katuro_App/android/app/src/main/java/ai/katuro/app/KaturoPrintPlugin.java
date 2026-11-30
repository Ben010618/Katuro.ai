package ai.katuro.app;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.util.Base64;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/**
 * Prints a PDF made in the app (bubble sheets) with Android's own print screen: a Wi-Fi printer,
 * or "Save as PDF". The PDF stays in memory; nothing is stored here.
 */
@CapacitorPlugin(name = "KaturoPrint")
public class KaturoPrintPlugin extends Plugin {
    private static final int MAX_BYTES = 25 * 1024 * 1024;

    /** { name, data (base64 PDF), paper: 'a4' | 'letter' | 'legal' | 'long' } */
    @PluginMethod
    public void print(PluginCall call) {
        final byte[] pdf;
        try {
            pdf = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("The sheets could not be read.");
            return;
        }
        if (pdf.length < 5 || pdf.length > MAX_BYTES || pdf[0] != '%' || pdf[1] != 'P' || pdf[2] != 'D' || pdf[3] != 'F') {
            call.reject("These sheets cannot be printed.");
            return;
        }
        final String name = call.getString("name", "KaTuro").replaceAll("[\\\\/:*?\"<>|]", "-");
        final String paper = call.getString("paper", "a4");
        getActivity().runOnUiThread(() -> {
            PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            if (manager == null) {
                call.reject("This phone cannot print.");
                return;
            }
            PrintAttributes attributes = new PrintAttributes.Builder().setMediaSize(mediaSize(paper)).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build();
            try {
                manager.print(name, new PdfAdapter(name, pdf), attributes);
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("The print screen could not open.");
            }
        });
    }

    private static PrintAttributes.MediaSize mediaSize(String paper) {
        switch (paper) {
            case "letter": return PrintAttributes.MediaSize.NA_LETTER;
            case "legal": return PrintAttributes.MediaSize.NA_LEGAL;
            // Long bond (8.5 x 13 in), in thousandths of an inch.
            case "long": return new PrintAttributes.MediaSize("KATURO_LONG", "Long bond 8.5 x 13 in", 8500, 13000);
            default: return PrintAttributes.MediaSize.ISO_A4;
        }
    }

    private static class PdfAdapter extends PrintDocumentAdapter {
        private final String name;
        private final byte[] pdf;

        PdfAdapter(String name, byte[] pdf) {
            this.name = name;
            this.pdf = pdf;
        }

        @Override
        public void onLayout(PrintAttributes before, PrintAttributes after, CancellationSignal cancel, LayoutResultCallback callback, Bundle extras) {
            if (cancel.isCanceled()) {
                callback.onLayoutCancelled();
                return;
            }
            PrintDocumentInfo info = new PrintDocumentInfo.Builder(name + ".pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN).build();
            callback.onLayoutFinished(info, !after.equals(before));
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor out, CancellationSignal cancel, WriteResultCallback callback) {
            try (OutputStream stream = new FileOutputStream(out.getFileDescriptor())) {
                stream.write(pdf);
                callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
            } catch (IOException e) {
                callback.onWriteFailed("The sheets could not be sent to the printer.");
            }
        }
    }
}
