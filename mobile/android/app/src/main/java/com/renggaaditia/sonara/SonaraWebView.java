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
        // No native scroll bars: the app scrolls like a phone app, without the thin bar on the edge
        setVerticalScrollBarEnabled(false);
        setHorizontalScrollBarEnabled(false);
    }

    // When the app goes to the background Android reports GONE (not INVISIBLE)
    // for the window. Passing GONE on would hide the page and pause the player,
    // so the WebView is always told its window is VISIBLE.
    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(View.VISIBLE);
    }

    // Same for the view's own visibility changes caused by its parents.
    @Override
    protected void onVisibilityChanged(View changedView, int visibility) {
        super.onVisibilityChanged(changedView, changedView == this ? visibility : View.VISIBLE);
    }
}
