# Změny

Sekce verze se při vydání zkopíruje do poznámek na GitHubu a appka ji ukáže v okně aktualizace.
Jedna odrážka = jedna změna, psáno pro uživatele.

## 0.3.0

- Freekturoid je teď i pro firmy. Zadáš IČO a appka podle ARES pozná, jestli jde o OSVČ, nebo o firmu, a doplní název, sídlo, DPH i zápis v obchodním rejstříku na fakturu.
- Firma místo paušálu a pásem vidí stránku Daně firmy: výnosy, náklady, odhad daně z příjmů a čistého zisku a kolik by zbylo společníkům po srážkové dani.
- Termíny DPH, kontrolního hlášení, daně z příjmů, záloh, odvodů a účetní závěrky. Počítají s víkendy a svátky a tři dny předem přijde upozornění.
- V jedné appce můžeš mít víc firem a živností. Přepínají se vlevo nahoře a každá má vlastní složku, faktury i nastavení pošty.
- Plátci DPH mají přehled daně po měsících nebo čtvrtletích, DPH u nákladů a faktury s přenesenou daňovou povinností.
- Revize animací: výběr v přepínačích a menu plynule přejíždí, okna a oznámení se zavírají stejně hladce, jako se otevírají, a částky se při změně dopočítají. Zaplacená faktura dostane razítko.
- Přehlednější grafy s osou a hodnotami po najetí myší, nový pruh s hlavními čísly na Přehledu a ve Statistikách.
- Smazání jde vrátit přímo z oznámení. Přibyly zkratky pro novou fakturu (N), hledání (F) a nastavení (,) s klávesou Cmd nebo Ctrl.
- V nastavení se dá zvolit barva linek na faktuře.
- Opravy: číselné řady začínající písmenem N, částky ve tvaru 1.234,50, DPH u pravidelných faktur a nákladů, CSV výpisy s čárkou uvnitř textu a přepínání světlého a tmavého režimu podle systému.
- Rozepsaná faktura ze zálohové faktury už zálohovku předčasně neuzavře a poškozený soubor s daty se nepřepíše prázdným.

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
