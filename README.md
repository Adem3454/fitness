# Antrenman Takip (PWA)

iPhone'da Safari'den "Ana Ekrana Ekle" ile kullanılan, GitHub Pages'te barındırılan kişisel antrenman takip uygulaması.

## Dosyalar
| Dosya | Ne işe yarar |
|---|---|
| `index.html` | Uygulamanın tamamı (arayüz, veri katmanı, hesaplamalar) |
| `service-worker.js` | Çevrimdışı çalışma ve yeni sürüm bildirimi |
| `manifest.json` | Ana ekran simgesi ve adı |
| `tests/run.js` | Uçtan uca testler (gerçek tarayıcıda) |
| `.github/workflows/test.yml` | Her `git push`'ta testleri GitHub'da çalıştırır |

## Yayınlama
Değişen dosyaları GitHub deposuna yükle (commit). Uygulama açıkken birkaç dakika içinde üstte **"Yeni sürüm hazır – Yenile"** çıkar; ayarlardan "Güncellemeleri denetle" ile de zorlanabilir.

## Testleri çalıştırma
```
npm install
npx playwright install chromium
npm test            # tüm testler
node tests/run.js yedek   # adında "yedek" geçen testler
```
Testler uygulamayı yerel bir sunucudan açar, interneti keser ve gerçek tıklamalarla dener. Bir hata düzeltince onu yakalayan bir test eklemek için `tests/run.js` içindeki örneklere bak.

## Veri
Veriler tarayıcıda (`localStorage` anahtarı `fitdb`) durur. Otomatik yedekler IndexedDB'dedir (son 14 gün). Bilgisayarda Chrome/Edge ile bir yedek klasörü seçilirse her antrenman sonunda oraya JSON yazılır. Şema sürümü `VER`; eski veri açılışta `MIG` ile yeni şemaya taşınır.
