package ai.katuro.app;

import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Online updates of the app (KaturoUpdatePlugin): registered before the bridge starts.
        registerPlugin(KaturoUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        // Learner names and scores are on screen: Android's recent-apps preview and screenshots stay blank.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
    }
}
