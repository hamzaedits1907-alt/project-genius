# Iris

Windows, web ve telefon için kişisel asistan. Şu an alfa: hesap açılır, sıra gelince kapı açılır.

- İndir: [Iris-setup.exe](https://github.com/hamzaedits1907-alt/project-genius/releases/latest/download/Iris-setup.exe)
- Web: https://iris-asistan.netlify.app

## Geliştirme

    npm install
    npm run app        # uygulamayı geliştirme modunda açar
    npm test
    npm run app:build  # kurulum dosyası (imza anahtarı ister)
    npm run web        # site + web Iris, dist-web/ klasörüne

Tauri 2 ve React. Hesaplar ve eşitleme Supabase'de (`supabase/`), tanıtım sayfası `site/` klasöründe.
