// Portable, offline screenshot review. All images are actual app captures.
// The image data is never included in the phone or PWA bundle.
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const cssFont=await readFile('web/assets/manrope.ttf','base64');
const mark=await readFile('web/assets/icon.svg','base64');
const groups=[
  ['Mountain','Areál'],
  ['Conditions','Podmínky'],
  ['Sunlight','Slunce'],
  ['Ski day','Na svahu'],
  ['Friends','Přátelé'],
  ['Devices','Zařízení']
];
const scenes=[
  ['aerial',0,'aerial','Klínovec from above','Klínovec z výšky',
    'Follow the blue Rondo from Klínovec past Neklid toward Jáchymov. The 2025 ČÚZK aerial survey is stored on the device. Shaded terrain fills the space beyond the survey.',
    'Sledujte modré Rondo z Klínovce přes Neklid směrem k Jáchymovu. Ortofoto ČÚZK z roku 2025 je uložené v zařízení. Za hranicemi snímku navazuje stínovaný terén.'],
  ['cs-aerial',0,'aerial','Three connected sectors','Tři propojené části',
    'The Czech phone view includes Boží Dar on the left. The resort lists 31.5 km of slopes and 18 lifts including conveyor belts.',
    'Na mapě v telefonu je vlevo Boží Dar. Areál uvádí 31,5 km sjezdovek a 18 lanovek, vleků a pásů.'],
  ['cs-aerial-parezovka',0,'parezovka','Pařezovka · 3','Pařezovka · 3',
    'Compare the red line with the clearing in the forest. The trace measures 1.41 km. The resort lists 1,500 m with 285 m of descent.',
    'Porovnejte červenou trasu s průsekem v lese. Délka podle mapy je 1,41 km. Areál uvádí délku 1 500 m a převýšení 285 m.'],
  ['aerial-tilt',0,'parezovka','A closer look at the slope','Detail svahu',
    'Switch to the tilted view. The line and the aerial image use the same local 5 m elevation grid. Trees, snow depth and individual obstacles are outside this model.',
    'Přepněte na nakloněný pohled. Trasa i letecký snímek využívají stejnou výškovou síť s krokem 5 m. Model nezohledňuje jednotlivé stromy, výšku sněhu ani překážky.'],
  ['cs-directory',0,'directory','Trails and lifts','Sjezdovky a lanovky',
    'Find 31 trail listings and 18 lifts. Six listings have no verified map line. Two more have mapped boundaries. Switch to map sections to see each trace separately.',
    'V seznamu je 31 tratí a 18 lanovek, vleků a pásů. U šesti položek chybí ověřená trasa, další dvě mají obrys plochy. Přepněte na jednotlivé úseky v mapě.'],
  ['cs-rondo',0,'directory','Rondo · 24','Rondo · 24',
    'The full trail has three mapped parts. Open a part to inspect its profile. Gaps remain visible so the app never suggests an invented connection.',
    'Trasa má tři zmapované části. Otevřete jednu z nich a prohlédněte si její profil. Chybějící spojení zůstávají na mapě viditelná jako mezery.'],
  ['cs-meeting',0,'arrival','Where to meet','Kde se sejít',
    'Look up any of the four ski-school meeting numbers. Search P5 for the Jáchymov parking group. Parking availability is unknown.',
    'Najděte jedno ze čtyř míst srazu lyžařské školy. Vyhledáním P5 zobrazíte parkoviště u Jáchymova. Obsazenost neznáme.'],
  ['cs-hugo',0,'meet1','Jáchymov · meeting area 1','Jáchymov · sraz 1',
    'Find the children’s park near chair A. The circle indicates the wider area. Tap its label for the school’s original map link and check the sign on site.',
    'Dětský park leží v okolí dolní stanice lanovky A. Kruh ukazuje širší okolí. Klepněte na popisek a otevřete mapu školy. Na místě ověřte číslo na ceduli.'],
  ['cs-meet-summit',0,'meet3','Dámská · meeting area 3','Dámská · sraz 3',
    'Meeting point 3 is at the top of the Dámská chair. Point 4 is at the opposite end of the same chair, down in Loučná.',
    'Sraz 3 je u horní stanice lanovky Dámská. Sraz 4 leží na opačném konci téže lanovky dole v Loučné.'],
  ['status',1,'conditions','Lift and trail report','Provoz lanovek a tratí',
    'Operator report retrieved on 28 December 2026. A report expires in the app after 30 minutes. Use the phone app, local server or configured relay to refresh.',
    'Údaje provozovatele získané 28. prosince 2026. V aplikaci platí 30 minut. Aktualizaci umožňuje mobilní aplikace, místní server nebo nastavený skupinový server.'],
  ['forecast-phone',1,'conditions','Snow at the resort','Sníh v areálu',
    'Weather model captured on 28 December 2026. Night runs from 18:00 to 06:00 in Prague time, even when your device is set to another time zone.',
    'Výstup modelu počasí z 28. prosince 2026. Noc trvá od 18:00 do 06:00 pražského času i při jiném nastavení časového pásma zařízení.'],
  ['stations',1,'conditions','Measured snowpack','Měření sněhové pokrývky',
    'Compare the dates of nearby ČHMÚ readings with the historical median where available. Stations can be at very different elevations.',
    'Porovnejte data měření blízkých stanic ČHMÚ a historický medián, pokud je k dispozici. Stanice mohou ležet v různých nadmořských výškách.'],
  ['cs-sun-morning',2,'sun','Morning · 08:45','Ráno · 08:45',
    'The model estimates direct light on 28 December. Yellow means sun and blue means shade. It considers the local terrain and mapped woods. Clouds can change actual conditions.',
    'Odhad přímého světla 28. prosince. Žlutá značí slunce, modrá stín. Výpočet využívá terén a zmapované lesy. Skutečné podmínky ovlivňuje i oblačnost.'],
  ['cs-sun-noon',2,'sun','Four hours later · 12:45','O čtyři hodiny později · 12:45',
    'Compare the western and northern slopes. Choose the date in the app, then drag the slider in 15-minute steps. Tap a point to check first sun and estimated hours of direct light.',
    'Porovnejte západní a severní svahy. Zvolte datum a posouvejte čas po 15 minutách. Klepnutím na bod zjistíte první osvit i odhad hodin na slunci.'],
  ['replay',3,'sample','Six simulated runs','Šest simulovaných jízd',
    'Use the timeline or drag the cursor over the speed and altitude charts. The sample follows mapped trails without adding a recording to your logbook.',
    'Použijte časovou osu nebo táhněte po grafu rychlosti a výšky. Ukázka sleduje zmapované tratě a nepřidává nový záznam do deníku.'],
  ['peak',3,'peak','Peak on Pařezovka','Maximum na Pařezovce',
    'Tap Top speed to jump to the same moment in the chart and on the map. The clock uses local resort time. This is a simulated run.',
    'Klepnutím na maximální rychlost zobrazíte stejný okamžik v grafu i na mapě. Čas odpovídá časovému pásmu areálu. Jde o simulovanou jízdu.'],
  ['cs-runs-phone',3,'runs','Run table','Přehled jízd',
    'The table breaks down each descent. Sort it to find the fastest run, then select a row to see its trace. These numbers come from the simulated day.',
    'Tabulka rozlišuje jednotlivé sjezdy. Seřaďte je podle rychlosti a vyberte řádek pro zobrazení trasy. Hodnoty vycházejí ze simulace.'],
  ['cs-compare-map',3,'compare','Pařezovka and Dámská','Pařezovka a Dámská',
    'The blue and orange lines start at the first movement of two sample runs. Move the time slider to see how far each skier has traveled. A stop partway down counts toward the time.',
    'Modrá a oranžová trasa začínají rozjezdem dvou ukázkových jízd. Posunem času zjistíte, jakou vzdálenost už každý lyžař ujel. Zastávky během jízdy se započítávají.'],
  ['cs-compare',3,'split','Two runs, one clock','Dvě jízdy vedle sebe',
    'Each map fits its own route. Read the scale bars to compare distances. The time shown is simulated and the routes have different lengths.',
    'Každá mapa má vlastní měřítko podle délky trasy. Při porovnávání vzdáleností sledujte měřítka. Časy jsou simulované a trasy mají různou délku.'],
  ['iphone-friend',4,'','From Android to iPhone','Z Androidu na iPhone',
    'Finn started recording near Pařezovka on an Android emulator. A private test relay delivered the GPS fix to Alex on an iPhone simulator. The label shows the time of the fix and its age.',
    'Finn spustil záznam u Pařezovky na emulátoru Androidu. Soukromý zkušební server doručil polohu Alexovi do simulátoru iPhonu. Štítek ukazuje čas a stáří měření GPS.'],
  ['android-mixed',4,'','From iPhone to Android','Z iPhonu na Android',
    'Now Alex is recording. Finn paused his own day and stopped sending his location. He can still see the position Alex chose to share. Both riders used simulated GPS.',
    'Teď nahrává Alex. Finn svůj záznam pozastavil a přestal posílat polohu. Polohu, kterou Alex sdílí, ale stále vidí. Oba používají simulovanou GPS.'],
  ['friend-profile',4,'','A friend nearby','Kamarád v okolí',
    'Test positions at Klínovec. Sharing a day and sharing a pin have separate permissions. A pin becomes last known at two minutes and expires one hour after the GPS fix.',
    'Zkušební polohy na Klínovci. Souhrn dne a poloha se povolují zvlášť. Po dvou minutách se bod označí jako poslední známá poloha. Hodinu od měření GPS zmizí.'],
  ['iphone-near-expiry',4,'','Before the one-hour limit','Před koncem platnosti',
    'In a separate test the iPhone received a point on Pařezovka, measured at 14:41:34. The profile shows its original GPS time, accuracy and exact expiry. The test relay is now offline.',
    'V samostatném testu přijal iPhone polohu z Pařezovky naměřenou ve 14:41:34. V profilu je čas původního měření GPS, přesnost a konec platnosti. Zkušební server je teď vypnutý.'],
  ['iphone-last-known',4,'','Last known · 59 minutes','Poslední poloha · 59 minut',
    'The iPhone reopened the map offline. The pin is amber and the fix time is unchanged. This is the last position Finn shared. It gives no indication of his current location.',
    'iPhone znovu otevřel mapu bez připojení. Bod je oranžový, čas měření se nezměnil. Je to poslední poloha, kterou Finn sdílel. Jeho současná poloha není známá.'],
  ['iphone-expired',4,'','An hour after the fix','Hodinu po měření',
    'The same part of Klínovec after 15:41:34. The phone removed the expired pin without a network connection. The map, contact list and profile were checked on both iPhone and Android.',
    'Stejná část Klínovce po 15:41:34. Telefon odstranil neplatný bod i bez připojení k síti. Na iPhonu i Androidu jsme ověřili mapu, seznam přátel a profil.'],
  ['android-aerial',5,'aerial','Android · aerial map','Android · ortofoto',
    'The 2025 survey is included in the Android build. Compare the clearings and mapped trail lines while offline.',
    'Ortofoto z roku 2025 je součástí aplikace pro Android. Porovnejte průseky a zmapované tratě i bez signálu.'],
  ['iphone-aerial',5,'aerial','iPhone · aerial map','iPhone · ortofoto',
    'The same nine survey tiles are available on an iPhone. The photo and terrain layer work without a map account.',
    'Stejných devět snímků je dostupných také na iPhonu. K ortofotu a terénu nepotřebujete účet.'],
  ['android-parezovka',5,'parezovka','Android · Pařezovka','Android · Pařezovka',
    'An Android emulator followed the mapped trail with simulated GPS. The recording was interrupted and resumed. The app preserves a gap between the two parts.',
    'Emulátor Androidu sledoval trasu se simulovanou GPS. Záznam byl přerušen a obnoven. Mezi oběma částmi aplikace zachovává mezeru.'],
  ['android-recovered',5,'','Recover a recording','Obnovení záznamu',
    'After stopping the Android process during a simulated descent, the app reopened paused with the previous GPS fixes still on the phone.',
    'Po ukončení procesu Androidu při simulovaném sjezdu se záznam otevřel pozastavený. Předchozí body GPS zůstaly v telefonu.'],
  ['android-sections',5,'','After resuming','Po pokračování',
    'Both sections matched Pařezovka. The run table keeps them separate. There is no measured distance or speed across the interruption.',
    'Oba úseky odpovídají Pařezovce. V tabulce zůstávají oddělené. Aplikace přes přerušení nepočítá vzdálenost ani rychlost.'],
  ['android-friend',5,'','Android · shared pin','Android · sdílená poloha',
    'Two Android emulators exchanged test positions with the displays locked. The receiving phone shows the GPS time. Select the pin to see the closest mapped trail.',
    'Dva emulátory Androidu si při zamčených displejích vyměnily testovací polohy. Přijímající telefon ukazuje čas měření GPS. Klepnutím na bod zobrazíte nejbližší zmapovanou trať.'],
  ['dynamic-island',5,'','iPhone · recording controls','iPhone · ovládání záznamu',
    'An iPhone simulator followed Pařezovka. The expanded Dynamic Island provides recording controls. GPS accuracy and battery use still need testing on snow.',
    'Simulátor iPhonu sledoval Pařezovku. Rozbalený Dynamic Island nabízí ovládání záznamu. Přesnost GPS a spotřebu baterie je ještě potřeba ověřit na sněhu.'],
  ['watch-cs',5,'','Apple Watch · Klínovec','Apple Watch · Klínovec',
    'The paired Watch simulator received the selected resort from iPhone. Choose which device records a day. Watch-only recording keeps live sharing off.',
    'Spárovaný simulátor hodinek převzal z iPhonu zvolený areál. Vyberte, které zařízení bude zaznamenávat den. Při záznamu jen na hodinkách se živá poloha nesdílí.'],
  ['transfer',5,'','Watch to iPhone','Z hodinek na iPhone',
    'The simulated Watch ride reaches the paired iPhone for review. Check the estimated descent and distance before choosing whether to continue.',
    'Simulovaná jízda z hodinek dorazí ke kontrole do spárovaného iPhonu. Před pokračováním zkontrolujte odhad převýšení a vzdálenosti.'],
  ['handoff',5,'','Ready to resume','Připraveno k pokračování',
    'The same ride is paused on iPhone. Recording and any live sharing wait for an explicit action. No straight segment is drawn across the handoff.',
    'Stejná jízda je na iPhonu pozastavená. Záznam i sdílení polohy čekají na vaše rozhodnutí. Přerušení při předání se nepropojí přímkou.']
];
const captures=[];
for(const [id,group,target,name,local,body,localized] of scenes){
  const bytes=await readFile('docs/screens/klinovec/klinovec-'+id+'.png');
  assert.equal(bytes.toString('ascii',1,4),'PNG');
  const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
  captures.push({id,group,target,title:[name,local],text:[body,localized],w,h,data:'data:image/png;base64,'+bytes.toString('base64')});
}
const template=await readFile('tools/review.html','utf8');
const page=template.replace('/* FONT */',()=>cssFont).replace('/* MARK */',()=>mark)
  .replace('/* GROUPS */',()=>JSON.stringify(groups)).replace('/* CAPTURES */',()=>JSON.stringify(captures).replaceAll('<','\\u003c'));
await mkdir('dist',{recursive:true});
await writeFile('dist/Klinovec-screens.html',page);
console.log('Klínovec screenshot gallery prepared with',captures.length,'captures.');
