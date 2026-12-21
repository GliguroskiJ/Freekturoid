# Změny

Sekce verze se při vydání zkopíruje do poznámek na GitHubu a appka ji ukáže v okně aktualizace.
Jedna odrážka = jedna změna, psáno pro uživatele.

## 0.2.1

- Celková částka v editoru faktury a oznámení jsou v tmavém režimu tmavé.
- Opravené otevírání PDF, příloh a složek, které dřív skončilo chybou „not allowed by ACL“.
- Ikona appky má na macOS 26 a novějším světlé nebo tmavé pozadí podle nastavení systému.

## 0.2.0

- Při zakládání faktury vidíš vpravo živý náhled dokladu, který se mění, jak píšeš. Dá se skrýt tlačítkem Náhled.
- Nový vzhled faktury v náhledu i v PDF: čisté rozložení se dvěma sloupci, písmo IBM Plex Sans, QR platba vlevo dole a celková částka vpravo.
- Animace v celé appce: přechody stránek, řádky tabulek, tlačítka, okna, oznámení, grafy a ukazatel paušálu.
- Tlačítka ukazují kolečko, když se něco načítá nebo ukládá, a appka má úvodní obrazovku při startu.

## 0.1.1

- Aktualizace fungují stejně jako u T212 Widgetu: appka je hledá po spuštění, po probuzení počítače, každý den ve 12:00 a na vyžádání v Nastavení.
- Nové okno aktualizace ukáže, co je nového, a nabídne Stáhnout a nainstalovat, Teď ne nebo Přeskočit tuto verzi.
- Stažený soubor se před instalací ověřuje (velikost a SHA-256) a appka se po instalaci sama znovu otevře.
- K aktualizacím už není potřeba podpisový klíč. Token je potřeba jen, dokud je repozitář soukromý.

## 0.1.0

- První verze: faktury, kontakty, náklady, paušální režim, kontrola plateb, import historie ze složky.
