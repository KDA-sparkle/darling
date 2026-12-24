package dev.darling.remote;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Edge-to-edge draws the WebView behind the status bar and the gesture /
        // navigation bar. Android's WebView does not reliably expose those as CSS
        // env(safe-area-inset-*), so the page would otherwise slide under the home
        // button and widgets. We consume the insets natively: pad the content root
        // by the system bars so the web content always sits inside the safe area,
        // on every device and API level. The (transparent) bars then show the app's
        // dark background instead of overlapping content.
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor("#0C0D12")));
        final View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
    }
}
