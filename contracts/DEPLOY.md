# ForgeArcade Contract — SIFIRDAN EKSİKSİZ Remix Deploy Rehberi

Bu rehber Remix'teki HER ekranı, HER butonu, HER dropdown'u adım adım anlatır.
Hiçbir şey atlanmadı. Kontrat: `contracts/ForgeArcade.sol` (Solidity 0.8.28).

---

## BÖLÜM 1 — Remix'e git ve dosyayı oluştur

1. Tarayıcıda aç: **https://remix.ethereum.org**
2. Sol üstte "Home" sekmesi görünür. Sol kenarda dikey ikon çubuğu var:
   - 1. ikon: File Explorer (dosya ağacı)
   - 2. ikon: Solidity Compiler (çekiç)
   - 3. ikon: Deploy & Run Transactions (▶)
3. **File Explorer**'a tıkla (1. ikon).
4. Sol üstte "contracts/" klasörü görünür. Üzerine **sağ tık** → **"New File"**.
5. Açılan kutucuğa yaz: `ForgeArcade.sol` → Enter.
6. Sağdaki boş editör alanına, bilgisayarındaki
   `C:\Users\90530\forgehub\contracts\ForgeArcade.sol`
   dosyasının **TAMAMINI** kopyala-yapıştır.
   (Veya dosyayı doğrudan Remix'e sürükle-bırak — ama içeriğin aynısı olduğunu doğrula.)
7. Ctrl+S (veya Cmd+S) ile kaydet. Sol ağaçta `contracts/ForgeArcade.sol` mavi nokta olmadan görünmeli.

---

## BÖLÜM 2 — Derle (Solidity Compiler)

1. Sol ikon çubuğundan **2. ikon (Solidity Compiler / çekiç)** tıkla.
2. Üstte **"Compiler"** başlığı altında bir dropdown görünür.
   - **Solidity version (compiler):** dropdown'da `0.8.28` olduğunu seç.
     (Eğer listede yoksa, en yakın `0.8.28` ya da `v0.8.28+commit...` olanı seç.
      Kesinlikle 0.8.28 olmalı — 0.8.19 veya 0.8.30 DEĞİL.)
3. Compiler ayarları altında **"Advanced Configurations"** (veya "Compiler Configuration")
   başlığını aç (sağ üstte dişli/ayar ikonu ya da "Show all" linki olabilir).
   İçinde:
   - **Enable Optimization:** **ON** (checkbox işaretli)
   - **Runs:** `200` yaz (default 200 zaten, ama emin ol)
   - **EVM Version:** **cancun** seç (solc 0.8.28'in default'ı budur;
     "default" bırakırsan zaten cancun olur — ikisi de aynı)
   - **Via IR (Yul):** **OFF** (işaretli değil)
   - **Language:** Solidity (değiştirme)
4. Sayfanın altında büyük bir buton: **"Compile ForgeArcade.sol"** → tıkla.
5. Bekle (3-10 sn). Sol ikon çubuğunda 2. ikonun üzerinde **yeşil bir tik** ve
   "1" rozeti belirir → "Compilation successful" mesajı görünür.
   - EĞER KIRMIZI HATA görürsen: mesajı bana ilet. (Yerelde solc 0.8.28 ile
     hatasız derlendiğini doğruladık, görünmemeli.)
6. (Opsiyonel) "ABI" ve "Bytecode" sekmelerini açıp bakabilirsin — ama dokunma.

---

## BÖLÜM 3 — Cüzdanı bağla (Deploy & Run)

1. Sol ikon çubuğundan **3. ikon (Deploy & Run Transactions / ▶)** tıkla.
2. Sayfanın üstünde **"ENVIRONMENT"** başlıklı dropdown var.
   - Aç → **"Injected Provider - MetaMask"** (veya "Injected Provider" + cüzdanın)
     seç.
   - Remix bir popup açar: cüzdanını bağlamanı ister → **Connect / bağla**.
   - Cüzdanın **Arc Testnet** ağında olduğundan emin ol (MetaMask/Rabby'de ağ
     seçili olmalı). Değilse önce cüzdanda Arc Testnet'e geç.
3. "ENVIRONMENT" altında **"ACCOUNT"** satırı görünür:
   - Senin cüzdan adresin (0x...) yazmalı. **Bu adres ilk `owner` olur.**
   - (Eğer boşsa veya yanlışsa: cüzdanını Arc Testnet'e al, sayfayı yenile.)

---

## BÖLÜM 4 — Deploy (constructor argümanları)

1. "Deploy" panelinde **"CONTRACT"** başlıklı dropdown var.
   - Aç → listede **"ForgeArcade - contracts/ForgeArcade.sol"** seç.
   - (Eğer birden fazla varsa, tam bu isimli olanı seç. "ForgeArcade" yazısını ara.)
2. Dropdown'un altında **constructor input** kutuları belirir:
   ```
   usdcTokenAddress (address)   [ boş kutu ]
   treasuryAddress (address)     [ boş kutu ]
   ```
3. Kutuları **sırayla** doldur:
   - **usdcTokenAddress:** `0x3600000000000000000000000000000000000000`
     (KOPYALA-YAPIŞTIR — elle yazma. Arc Testnet resmi USDC ERC-20, 6 decimals.)
   - **treasuryAddress:** `0x` + **kendi cüzdan adresin**
     (Buraya USDC'lerin gideceği adres. Deploy eden cüzdan olabilir,
      ya da ayrı bir treasury cüzdanı. Karar senin.)
4. "Deploy" butonuna tıkla (yanında gaz tahmini görünür).
5. Cüzdan popup'ı açılır → **Confirm / Onayla** (gas ücreti öde).
6. İşlem onaylanana kadar bekle (Arc Testnet'te 1-5 sn).
7. Sayfanın EN ALTINDA **"Deployed Contracts"** bölümü açılır.
   İçinde: **"ForgeArcade at 0x..."** (yeni kontrat adresin) görünür.

---

## BÖLÜM 5 — Adresi kopyala ve bana gönder

1. "Deployed Contracts" altındaki "ForgeArcade at **0xABC...**" satırında
   adresin hemen yanında **kopyala ikonu** (veya adrese tıkla) var.
2. Adresi kopyala.
3. Bu adresi bana (Hermes'e) yapıştır.
   → Ben `forge.js` içindeki `CONTRACT_ADDRESS`'i güncellerim + Vercel'e push ederim
     (otomatik deploy). Sonra sıradaki adımları (fiyat sync, verify) anlatacağım.

---

## ÖNEMLİ NOTLAR (atlama)

- **USDC adresi immutable.** Yanlış girersen kontrat çöp olur, düzeltemezsin.
  `0x3600000000000000000000000000000000000000` — başka bir şey DEĞİL.
- **EVM version:** cancun (0.8.28 default). "default" da olur.
- **Optimization:** MUTLAKA ON, runs 200. (Off olursa bytecode farklı olur,
  verify ederken uyumsuzluk çıkar.)
- **Via IR:** OFF. (IR ile derlersen bytecode bambaşka olur, verify edemezsin.)
- **Compiler:** KESİNLIKLE 0.8.28. Farklı bir minor versiyon verify'i bozar.

---

## SONRAKI ADIMLAR (adresi verdikten sonra ben halledeceğim)

A. `forge.js` → `CONTRACT_ADDRESS` güncelle + push (Vercel auto-deploy)
B. Tarayıcı console'dan `await ForgeHub.syncAllPrices()` → tüm fiyatlar on-chain'e yazılır
C. ArcScan'de "Verify & Publish" (source self-contained, flatten gerekmiyor)
D. (İsteğe bağlı) Multi-Sig'e 2-aşamalı ownership devri

---

## Fiyat tablosu (syncAllPrices otomatik yazar)

| gameId | itemId | USDC | repeatable |
|--------|--------|------|-----------|
| (membership) | — | 1.0 | no |
| deep-waters | golden-lure | 0.1 | no |
| deep-waters | mystery-crate | 0.2 | no |
| deep-waters | gear-rod | 0.1 | no |
| deep-waters | gear-reel | 0.1 | no |
| deep-waters | gear-boat | 0.1 | no |
| forge-clicker | hammer-v2 | 0.1 | no |
| forge-clicker | power-gem | 0.1 | no |
| forge-clicker | crit-forge | 0.2 | no |
| forge-clicker | auto-forge | 0.5 | no |
| star-catcher | supernova | 2.0 | no |
| star-catcher | shield-boost | 0.1 | no |
| tower-archer | upgrade-power | 0.1 | no |
| tower-archer | upgrade-rate | 0.1 | no |
| tower-archer | upgrade-pierce | 0.1 | no |
| tower-archer | boss-rush | 0.1 | no |
| tower-archer | rain-of-arrows | 0.2 | no |
