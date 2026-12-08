# C++ Mission Lab — ICT Class

Platform ujian praktik C++ untuk siswa SMP. Versi ini berisi **5 tantangan** dengan tingkat **Easy, Medium, dan Hard**, compiler C++20 WebAssembly, editor CodeMirror, STDIN interaktif, pengujian otomatis, timer sesi, proteksi pelanggaran, dan integrasi Google Spreadsheet.

## Daftar 5 tantangan

| No. | Tantangan | Level | Materi utama |
|---:|---|---|---|
| 1 | Kalkulator Belanja | Easy | Variabel, input/output, perkalian |
| 2 | Pemeriksa Kelulusan | Easy | Operator perbandingan, if-else |
| 3 | Tarif Parkir Sekolah | Medium | switch-case, if-else, aritmatika |
| 4 | Rata-rata dan Predikat | Medium | double, rata-rata, if-else berantai |
| 5 | Rekap Nilai Satu Kelas | Hard | Array, for, penghitungan, pencarian nilai tertinggi |

Setiap tantangan memiliki instruksi terpisah yang menjelaskan **Input**, **Proses**, **Output**, dan contoh input/output. Setiap tantangan juga memiliki tiga test case: satu publik dan dua tersembunyi. Label output yang diminta harus ditulis persis seperti pada instruksi agar dapat diperiksa oleh sistem.

## Alur siswa

1. Siswa memasukkan nama lengkap dan menekan **Mulai Sesi**.
2. Siswa mendapat waktu **60 menit** untuk mengerjakan lima tantangan dalam satu sesi.
3. Tantangan dapat dipilih dan dikerjakan dalam urutan apa pun.
4. Siswa menggunakan **Run Code** untuk mencoba program sendiri dan **Check Tests** untuk menjalankan tiga pengujian otomatis.
5. Setelah pengujian selesai, siswa dapat mengirim hasil melalui **Submit Mission**.
6. Siswa dapat menekan **Reset Sesi** untuk memulai jatah 60 menit baru. Draft kode dan progres tantangan tetap tersimpan.
7. Gunakan **Ganti Peserta** untuk mengakhiri sesi peserta saat ini dan memulai sesi dengan nama berbeda.

## Timer dan proteksi

- Durasi setiap sesi: **60 menit**.
- Setiap pelanggaran yang terdeteksi mengurangi waktu lima menit.
- Copy, cut, paste, dan drag-and-drop kode dibatasi.
- Seleksi teks soal dan menu konteks dibatasi.
- Shortcut screenshot, print, Developer Tools, dan View Source dikenai penalti.
- Meninggalkan tab Mission Lab dikenai penalti.
- Jika waktu habis, sesi dan editor dikunci. Kode pada tantangan yang sedang terbuka diuji otomatis dan dikirim ke Google Spreadsheet dengan jenis submit `OTOMATIS - WAKTU HABIS`.
- Proteksi browser adalah penghalang, bukan jaminan anti-cheat mutlak. Screenshot sistem operasi, kamera eksternal, dan beberapa jalur Developer Tools tidak dapat dipastikan terblokir oleh halaman web.

## Compiler

- Compiler: `browsercc@0.1.1` (Clang C++20 → WebAssembly).
- Runtime: `@bjorn3/browser_wasi_shim@0.4.2`.
- Kompilasi dan eksekusi berjalan pada Web Worker.
- Run Code mendukung input interaktif untuk `cin` dan `getline()` pada browser yang mendukung `SharedArrayBuffer`. Browser tanpa dukungan tersebut menggunakan STDIN manual.
- Check Tests menjalankan input otomatis dari sistem; siswa tidak perlu mengetik input pengujian.
- Setiap test case dijalankan dalam instance WebAssembly terpisah.
- Batas runtime setiap program/test case adalah lima detik untuk mencegah infinite loop.
- Kunjungan pertama memerlukan koneksi internet untuk memuat dependensi CDN.

## Integrasi Google Spreadsheet

1. Buka Spreadsheet tujuan → Extensions → Apps Script.
2. Ganti isi Apps Script dengan file `Code.gs` dari repository.
3. Jalankan `setup()` satu kali.
4. Buka **Deploy → Manage deployments → Edit → New version → Deploy**.
5. Pertahankan URL `/exec` yang sama. URL yang telah diatur di `js/config.js` dapat tetap digunakan jika deployment yang sama diperbarui.

Google Sheets mencatat pengiriman tantangan serta aktivitas Run Code dan Check Tests. Data mencakup nama peserta, tantangan, kode, status eksekusi, input/output, skor, durasi, pelanggaran, jenis aktivitas, dan ID pengiriman untuk mencegah duplikasi.

## Penyimpanan data

- Draft kode, progres, input standar, timer, dan penalti disimpan pada `localStorage` browser.
- Data sesi dan draft dipisahkan berdasarkan nama peserta.
- Draft otomatis disimpan saat kode berubah dan saat halaman ditutup atau berpindah ke background.
- Data lokal hanya tersedia pada browser/perangkat yang sama. Data tidak otomatis tersinkron ke perangkat lain.
- Antrean pengiriman yang tertunda disimpan di browser dan dicoba kembali saat halaman dibuka lagi.
- Nilai otomatis sebaiknya tetap ditinjau guru bersama source code siswa.

## Deployment GitHub Pages

1. Push perubahan ke branch `main`.
2. Buka Settings → Pages.
3. Pilih **GitHub Actions** sebagai Build and deployment.
4. Workflow `.github/workflows/deploy.yml` menerbitkan isi root repository.

Aplikasi statis ini tidak membutuhkan npm, Vite, proses build, atau folder `dist`.
