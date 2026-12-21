# Freekturoid

Desktopová fakturace pro OSVČ. Běží lokálně na macOS a Windows, data drží ve tvé složce s fakturami.

## Co umí

- Faktury, zálohové faktury a opravné doklady, koncepty, duplikace, číselné řady
- PDF s QR platbou, export ISDOC, čeština i angličtina, cizí měny s kurzem ČNB
- Kontakty s doplněním z ARES, ověření DIČ ve VIES, statistiky podle klienta
- Hlídání pásma paušálního režimu a hranice obratu pro DPH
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
V repozitáři musí být secret `TAURI_SIGNING_PRIVATE_KEY` (klíč, kterým se podepisují aktualizace).

## Kde jsou data

- `<hlavní složka>/.freekturoid/db.json`: všechna data, denní zálohy v `zalohy/`
- `<hlavní složka>/<rok>/<číslo>.pdf`: vystavené faktury
- Hesla a tokeny (SMTP, pošta, GitHub) zůstávají jen v nastavení appky na daném počítači
