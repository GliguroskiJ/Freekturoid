# Freekturoid

Desktopová fakturace pro OSVČ a firmy. Běží lokálně na macOS a Windows, data drží ve tvé složce s fakturami.

## Co umí

- Faktury, zálohové faktury a opravné doklady, koncepty, duplikace, číselné řady
- PDF s QR platbou, export ISDOC, čeština i angličtina, cizí měny s kurzem ČNB
- Kontakty s doplněním z ARES, ověření DIČ ve VIES, statistiky podle klienta
- Podle IČO pozná z ARES, jestli jde o OSVČ, nebo o firmu, a podle toho ukazuje, co je potřeba
- OSVČ: hlídání pásma paušálního režimu a hranice obratu pro DPH
- Firma: odhad zisku a daně z příjmů, daňové termíny s upozorněním, zápis v rejstříku na faktuře
- Plátci DPH: přehled daně po obdobích, přenesená daňová povinnost, DPH u nákladů
- Víc firem a živností v jedné appce, každá s vlastní složkou
- Automatická kontrola plateb: e-mailová avíza z banky (Air Bank a další) nebo Fio API
- Pravidelné faktury a náklady, automatické upomínky, odesílání e-mailem přes vlastní SMTP
- Evidence nákladů s přílohami, ceník, statistiky příjmů a výdajů
- Hlavní složka rozdělená po rocích, načtení starších faktur z PDF do historie
- Aktualizace přímo v appce z GitHub Releases

## Vývoj

```bash
npm install
npm run tauri dev      # spustí appku
npm test               # testy logiky
npm run build          # typová kontrola a build webové části
```

Potřebuješ Node 22 a Rust. Frontend je React + TypeScript (`src/`), nativní část Tauri 2 (`src-tauri/`).

## Vydání nové verze

```bash
git tag v0.2.0 && git push origin v0.2.0
```

GitHub Actions sestaví instalátory pro Mac (`.dmg`) a Windows (`.exe`), založí Release a appka si aktualizaci nabídne sama.
Poznámky k verzi se berou ze sekce dané verze v `CHANGELOG.md`. Žádný klíč ani secret není potřeba.

## Aktualizace

Stejně jako u T212 Widgetu: appka hledá nové verze v GitHub Releases po spuštění, po probuzení počítače, každý den ve 12:00 a na vyžádání v Nastavení. Ukáže, co je nového, a nabídne **Stáhnout a nainstalovat**, **Teď ne** nebo **Přeskočit tuto verzi**. Stažený soubor ověří (velikost a SHA-256), nainstaluje a sama se znovu otevře. Bez tokenu to funguje u veřejného repozitáře, u soukromého se v Nastavení jednou vloží token jen pro čtení.

## Kde jsou data

- `<hlavní složka>/.freekturoid/db.json`: všechna data, denní zálohy v `zalohy/`
- `<hlavní složka>/<rok>/<číslo>.pdf`: vystavené faktury
- Hesla a tokeny (SMTP, pošta, GitHub) zůstávají jen v nastavení appky na daném počítači
