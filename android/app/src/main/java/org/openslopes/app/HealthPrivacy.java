package org.openslopes.app;

import android.app.Activity;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Local explanation linked directly from the system permission screen. */
public final class HealthPrivacy extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        boolean cs=getSharedPreferences("controls",MODE_PRIVATE).getBoolean("cs","cs".equals(java.util.Locale.getDefault().getLanguage()));
        ScrollView scroll=new ScrollView(this);
        LinearLayout box=new LinearLayout(this);
        int p=(int)(24*getResources().getDisplayMetrics().density);
        box.setPadding(p,p*2,p,p*2);box.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(box);
        TextView title=new TextView(this);title.setTextSize(25);
        title.setText(cs?"OpenSlopes a Health Connect":"OpenSlopes and Health Connect");
        box.addView(title);
        TextView details=new TextView(this);details.setTextSize(17);
        details.setText(cs?
            "\nPřístup je volitelný. GPS funguje i bez něj.\n\nČteme čas a druh tréninku při výběru dne nebo kontrole duplicit. Importovaný den je běžná položka deníku. Můžete ho sdílet nebo zálohovat.\n\nPři zobrazení dne čteme tep jen pro příslušný čas. Při živém sledování se měření ukládají do zařízení. Můžete je smazat v nabídce Kondice. Tep se nesdílí s přáteli ani v zálohách deníku.\n\nJen na vaše přání zapíšeme trénink a vzdálenost, případně měření tepu z Bluetooth. Nepíšeme souřadnice ani poznámky. Přístup můžete odebrat a záznamy odstranit v aplikaci Health Connect.":
            "\nAccess is optional. GPS recording works without it.\n\nWe read exercise times and types for the workout picker and to check for duplicates. Imported days become regular logbook entries you can choose to share or back up.\n\nWhen reviewing a day, heart samples are read for that time period. Live monitoring stores readings locally. Remove them under Fitness for that day. Heart readings stay out of friend sharing and logbook backups.\n\nOnly when you choose Save workout do we write exercise, distance and optionally Bluetooth heart readings. We never write GPS or notes. Revoke access or remove health records in Health Connect.");
        box.addView(details);
        Button done=new Button(this);done.setText(cs?"Hotovo":"Done");done.setOnClickListener(v->finish());box.addView(done);
        setContentView(scroll);
    }
}
