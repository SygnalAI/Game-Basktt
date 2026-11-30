# BASKET67

Basket velkých hlav v prohlížeči. Je to neoficiální hra kamarádů a nemá nic společného s žádnou basketbalovou ligou. Panáčci s velkými hlavami hází na koš, smečují a blokují hlavou na nočním stadionu. Hraje se 1 v 1 nebo 2 v 2 proti počítači, nebo online s kamarády, každý na svém telefonu. Hra běží přes celou obrazovku na šířku v obyčejném HTML5 canvasu a nic se neinstaluje.

**Podle hry [FIFA67](https://github.com/jenik864/moje-aplikace) od jenik864** (s jeho svolením). Postavy, příběh, online i celý styl pochází z FIFA67, BASKET67 z ní dělá basket.

## Spuštění

Stačí otevřít `index.html` v prohlížeči. Pro online hru, žebříček a hraní z mobilu spusť server (Node.js 22+):

```sh
node server.mjs          # hra i API na http://localhost:8000
npm test                 # testy fyziky, pravidel, počítače a žebříčku
```

Port a adresu mění proměnné `PORT` a `HOST`. Server ukládá profily a přátele do SQLite v `.basket67/`, jinou složku nastaví `BASKET67_DATA_DIR`.

## Jak se hraje

- **Koše**: na každé straně je koš se stojanem a deskou. Body padají, když míč propadne obroučkou shora. Hod zpoza trojkové čáry dá **3 body**, jinak **2**. **Smeč** (hráč ve výskoku u koše soupeře) dá 2 body. Míč, který propadne vlastním košem, dá body soupeři.
- **Míč nikdo nedrží**: letí volně jako ve FIFA67, dá se odrazit hlavou a tělem. Hlavou se blokuje a doráží.
- **Hod** (dřív Střela): míč v dosahu rukou (od palubovky po kousek nad hlavu) letí obloukem na koš soupeře. Zblízka je hod skoro jistý, z dálky a za trojku je těžší. Hod zmáčknutý o chvilku dřív počká, až míč doletí.
- **Čas**: 4 čtvrtiny po 30 s, hodiny ukazují 12:00 → 0:00 v každé čtvrtině. Po 2. čtvrtině je poločasová přestávka se statistikami.
- **Remíza**: rozhodnou **trestné hody** pohledem za střelcem. Týmy se střídají, každý hází 5×, pak náhlá smrt. Zaměřovač se chvěje (zelený = koš, žlutý = obroučka, červený = vedle), HOD hodí, po 6 s se hodí samo.
- **Statistiky**: body, držení míče, hody, úspěšnost, trojky, smeče, bloky, superschopnosti a odstřelení.

## Ovládání

**Telefon** (na šířku): joystick vlevo (do stran běh, nahoru skok), vpravo tlačítko **Hod** a nad ním **Super**. Strany jdou prohodit tlačítkem *Joystick vlevo / vpravo*.

| | Klávesy |
| --- | --- |
| Běh | `A` `D` nebo `←` `→` |
| Skok | `W` nebo `↑` |
| Hod | `mezerník`, `S`, `↓` nebo `Enter` |
| Superschopnost | `E`, `Q` nebo `Shift` |
| Pauza | `Esc` nebo `P` |

## Postavy a superschopnosti

Dvojice pro 2 v 2: Nelcis & Majda, Marsal & Durcado, Tóma & Peli, Bémič & Kiki, Šimša & Jenda, Tlustej páv & Suli (odemkne Příběh). Milan Voračka se odemkne úkolem. Superschopnost se nabíjí časem a každým hodem.

| Postava | Superschopnost |
| --- | --- |
| Nelcis | **Obří hermelín**: na koš jejího týmu spadne hermelín a na 3 s ho zavře. |
| Šimša | **VO2max 67**: 5 s běhá 2× rychleji. |
| Marsal | **Trojka**: u míče ho chytí nad hlavu a hodí jistou trojku. Obránce ji může cestou vyrazit. |
| Bémič | **Skiper**: promění se v tučňáka a koš jeho týmu na 3 s zamrzne. |
| Jenda | **JENDA PRIME**: 5 s rychlejší, skáče výš, hází přesněji a superhod ho neodstřelí. |
| Tlustej páv | **Obří páv**: na 3 s se zvětší, kdo do něj narazí, je omráčený. |
| Suli | **Flash**: soupeři na 3 s ztuhnou. |
| Milan | **Červená karta**: soupeři na 2 s ztuhnou. |
| ostatní | **Superhod**: ohnivý hod do koše, kdo mu stojí v cestě, odletí. |

## Příběh a úkoly

Příběh má 10 zápasů proti počítači, každý s úkolem v bodech (např. *Vyhraj o 5 bodů*, *Vyhraj a soupeř dá nejvýš 6 bodů*, boss Milan *o 12 bodů*). Odměny: skin Moncler-Jenda (5. úroveň) a dvojice Tlustej páv & Suli (10. úroveň). Příběh je otevřený všem hned, bez kódu (úrovně se odemykají postupně). Kód z FIFA67 dál odemkne všechno najednou.

Úkoly: odehraj 15 zápasů (Milan), dej 35 bodů v jednom zápase (Kiki v bikinách), dej 75 bodů za Bémiče (Michael Bémič).

Za zápasy jsou poháry a ligy jako ve FIFA67 (body se přepočítají tak, aby poháry přibývaly stejně rychle). Žebříček a přátelé běží přes `server.mjs`.

## Online

Jeden hráč dá *Založit hru* a dostane kód, ostatní dají *Připojit*. Hostitel počítá zápas a posílá stav ostatním. Spojení jde přes místnost na serveru hry (WebSocket `/api/room/KÓD` v `server.mjs`), takže online nezávisí na cizích službách. Když hra běží bez serveru (např. GitHub Pages bez `SOCIAL_API`), použije se PeerJS / WebRTC a záložně veřejný MQTT přes WebSocket. Místnosti BASKET67 jsou oddělené od FIFA67.

Pro testy: `window.HLAVOUNI_NET = 'bc'` (BroadcastChannel mezi panely), `window.HLAVOUNI_ROOM = false` (bez serveru hry), `window.HLAVOUNI_PEER`, `window.HLAVOUNI_RELAY`.

## Zveřejnění

Hra běží na **https://basket67-production.up.railway.app/** (Railway: hra i žebříček v jedné službě, nasazuje se automaticky z větve `claude/sharp-hopper-xp7m6u`, databáze je na volume `/data`).

### GitHub Pages (volitelně)

1. Repozitář musí být veřejný (nebo organizace s placeným plánem): *Settings → General → Change visibility*.
2. *Settings → Pages → Build and deployment*: **Deploy from a branch**, větev `main` (nebo vývojová větev), složka **/ (root)**.
3. Hra poběží na `https://sygnalai.github.io/Game-Basktt/`.

### Railway (hra + žebříček)

1. Projekt z tohoto repozitáře, služba spouští `node server.mjs` (`npm start`).
2. **Volume** s přípojným bodem `/data` a proměnná `BASKET67_DATA_DIR=/data`, jedna instance.
3. Když hra běží jinde (např. GitHub Pages), nastav na serveru `BASKET67_WEB_ORIGIN` na její adresu a do `SOCIAL_API` v `js/config.js` adresu Railway s cestou `/api/social/`.

## Struktura

```
index.html, style.css      stránka, menu, lobby, dialogy
js/config.js               rozměry, koše, fyzika, týmy, postavy, příběh, úkoly
js/physics.js              míč, hráči, koše, hody, smeče, superschopnosti
js/ai.js                   počítačový hráč
js/render.js               stadion, palubovka, koše, postavy, efekty
js/penalty.js              trestné hody pohledem za střelcem
js/main.js                 zápas, čtvrtiny, obrazovky, online hostitel a host
js/net.js, js/social.js    online přenos, žebříček a přátelé
server.mjs                 webový server a SQLite pro žebříček
tests/                     testy (node --test) a prohlížečový test tests/e2e/smoke.cjs
docs/superpowers/          návrh a plán převodu z FIFA67
```

## Verze

- 0.2 – Příběh otevřený všem bez kódu, přísnější chytání míče (ne pod hráčem, ve výskoku jen od pasu nahoru)
- 0.1 – první verze BASKET67: koše, hody, smeče, trojky, čtvrtiny, trestné hody, počítač hraje basket.
