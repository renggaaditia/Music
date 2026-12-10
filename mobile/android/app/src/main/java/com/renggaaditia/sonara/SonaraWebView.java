package com.renggaaditia.sonara;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/**
 * WebView that always reports itself as visible to the page.
 *
 * When the app goes to the background, Android tells the WebView its window is
 * hidden, the page gets document.visibilityState = "hidden", and the embedded
 * YouTube player pauses. Reporting VISIBLE instead keeps the page (and the
 * player inside it) running. The foreground service in PlaybackService keeps
 * the process alive at the same time.
 */
public class SonaraWebView extends CapacitorWebView {

    public SonaraWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (visibility != View.GONE) {
            super.onWindowVisibilityChanged(View.VISIBLE);
        } else {
            super.onWindowVisibilityChanged(visibility);
        }
    }
}
