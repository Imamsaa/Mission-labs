# C++ Mission Lab — ICT Class

Platform ujian praktik C++ untuk siswa SMP. Aplikasi menyediakan **5 tantangan bertingkat Easy, Medium, dan Hard**, compiler C++20 WebAssembly, editor CodeMirror, STDIN, pengujian otomatis, timer sesi, proteksi pelanggaran, dan integrasi Google Spreadsheet.

## Daftar tantangan

| No. | Tantangan | Level | Materi utama |
|---:|---|---|---|
| 1 | Toko Alat Tulis | Easy | Contoh solusi tersedia di editor; variabel, switch-case, if bertingkat, diskon, biaya QRIS |
| 2 | Tagihan Listrik Rumah | Easy | switch-case, if, persentase, perhitungan tagihan |
| 3 | Pengiriman Paket | Medium | switch-case, beberapa kondisi, biaya ekspres dan asuransi |
| 4 | Analisis Nilai Satu Kelas | Medium | Array, dua perulangan for, rata-rata, nilai tertinggi/terendah |
| 5 | Sistem Kasir Multi-Pelanggan | Hard | Fungsi, parameter, array sejajar, for, switch-case, diskon bertingkat, rekap |

## Contoh solusi

- Tantangan nomor 1 (**Toko Alat Tulis**) sudah terisi dengan contoh program C++ lengkap yang mengikuti instruksi dan test case.
- Tantangan nomor 2–5 tetap dimulai dari template kosong agar siswa dapat mengerjakan sendiri dengan menjadikan nomor 1 sebagai referensi.

## Bentuk instruksi dan pengujian

Setiap tantangan memiliki petunjuk yang menjelaskan:
1. **Tujuan tantangan** dan permasalahan yang harus diselesaikan.
2. **Input**, urutan data yang dimasukkan, serta rentang nilai yang diperbolehkan.
3. **Proses**, rumus, tarif, aturan diskon, dan kondisi yang harus diterapkan.
4. **Output**, nama label yang harus ditampilkan oleh program.
5. **Contoh input dan output** sebagai acuan hasil.

Setiap tantangan memiliki tiga test case: satu publik dan dua tersembunyi. Sistem memeriksa nilai yang muncul setelah label output yang ditentukan. Penulisan label harus sama persis dengan instruksi. Rubrik penilaian juga tersedia pada tab **Penilaian**, sedangkan materi terkait ada pada tab **Materi**.

## Status akses dan aturan pengerjaan

- Website tetap dikunci melalui frontend sampai **Rabu, 9 Desember 2026 pukul 09.00 WIB**. Layar menampilkan hitung mundur dan akses terbuka otomatis ketika waktu tiba.
- Penguncian hanya berlaku pada frontend; backend Apps Script tetap menerima submission seperti biasa.
- Durasi sesi tetap **120 menit** setelah website dibuka kembali.
- Anti-cheating aktif: copy, cut, paste, drag-and-drop, pindah tab, klik kanan pada area soal, dan shortcut sistem dibatasi.
- Setiap pelanggaran yang terdeteksi mengurangi waktu **5 menit**.
- Untuk membuka kembali website, ubah `siteLocked` menjadi `false` pada `js/rules.config.js`, lalu deploy ulang GitHub Pages. Apps Script tidak perlu diubah untuk mengatur akses frontend.

## Alur siswa

1. Siswa memasukkan nama lengkap dan menekan **Mulai Sesi**.
2. Siswa mendapat waktu **120 menit** untuk mengerjakan lima tantangan dalam satu sesi.
3. Tantangan dapat dipilih dan dikerjakan dalam urutan apa pun.
4. **Run Code** menjalankan program dengan input siswa. **Check Tests** menjalankan tiga input pengujian otomatis.
5. Setelah pengujian, siswa dapat mengirim hasil melalui **Submit Mission**.
6. Setelah menekan **Mulai Sesi**, timer berjalan selama 120 menit. Tidak tersedia tombol untuk mereset sesi atau mengganti peserta.

## Timer dan mode latihan bebas

- Durasi setiap sesi: **120 menit**.
- Anti-cheating aktif kembali.
- Copy, cut, paste, dan drag-and-drop dibatasi selama sesi.
- Menu konteks pada area soal dan shortcut sistem dibatasi.
- Berpindah tab atau meninggalkan halaman mengurangi waktu 5 menit.
- Timer, penguncian sesi saat waktu habis, compiler, dan pengiriman otomatis tetap aktif.


## Compiler

- Compiler: `browsercc@0.1.1` (Clang C++20 → WebAssembly).
- Runtime: `@bjorn3/browser_wasi_shim@0.4.2`.
- Kompilasi dan eksekusi berjalan pada Web Worker.
- Run Code mendukung input interaktif untuk `cin` dan `getline()` pada browser yang mendukung `SharedArrayBuffer`. Browser tanpa dukungan tersebut menggunakan STDIN manual.
- Check Tests menggunakan input otomatis; siswa tidak perlu mengetik ulang input pengujian.
- Setiap test case dijalankan dalam instance WebAssembly terpisah.
- Batas runtime per program/test case: lima detik untuk mencegah infinite loop.
- Kunjungan pertama memerlukan koneksi internet untuk memuat dependensi CDN.

## Integrasi Google Spreadsheet

1. Buka Spreadsheet tujuan → Extensions → Apps Script.
2. Ganti isi Apps Script dengan file `Code.gs` terbaru dari repository.
3. Jalankan `setup()` satu kali. Script menambahkan header yang belum ada tanpa menghapus data lama.
4. Pastikan deployment Web App dijalankan sebagai akun pemilik dan aksesnya **Anyone**.
5. Buka **Deploy → Manage deployments → Edit → New version → Deploy**.
6. Pertahankan URL `/exec` yang sama. URL yang telah diatur pada `js/config.js` dapat tetap digunakan bila deployment yang sama diperbarui.
7. Backend menjalankan pemeriksaan kesehatan dengan `schemaVersion: 3). Pemeriksaan memastikan Script Properties berisi Spreadsheet ID dan sheet `Hasil Tugas C++` tersedia. Bila belum, jalankan `setup()` satu kali dari editor Apps Script.

Google Sheets mencatat submission dan aktivitas Run Code/Check Tests. Data dapat mencakup nama peserta, tantangan, kode, status eksekusi, STDIN, STDOUT, skor, durasi, pelanggaran, jenis aktivitas, dan ID pengiriman untuk mencegah duplikasi. Backend hanya menerima nama tantangan yang terdaftar pada `allowedTasks` di `Code.gs`; daftar tersebut harus disesuaikan saat nama tantangan diganti. Frontend memeriksa versi backend sebelum mengirim log aktivitas maupun submission manual/otomatis.

## Penyimpanan data

- Draft kode, progres, input standar, timer, dan penalti disimpan pada `localStorage`.
- Data sesi dan draft dipisahkan berdasarkan nama peserta.
- Draft otomatis disimpan saat kode berubah dan ketika halaman berpindah ke background atau ditutup.
- Penyimpanan lokal hanya berlaku pada browser/perangkat yang sama; data tidak otomatis tersinkron ke perangkat lain.
- Antrean pengiriman yang tertunda disimpan di browser dan dicoba kembali saat halaman dibuka lagi.
- Nilai otomatis sebaiknya ditinjau guru bersama source code siswa.

## Deployment GitHub Pages

1. Push perubahan ke branch `main`.
2. Buka Settings → Pages.
3. Pilih **GitHub Actions** sebagai Build and deployment.
4. Workflow `.github/workflows/deploy.yml` menerbitkan isi root repository.

Aplikasi statis ini tidak membutuhkan npm, Vite, proses build, atau folder `dist`.
