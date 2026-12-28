# Pilah Sampah, versi web

Butuh Node.js 18 ke atas. Tidak ada paket lain yang perlu dipasang.

## Menjalankan
- **Satu Wi-Fi (kelas, balai RW):** klik dua kali `mulai.bat`. HP peserta harus di Wi-Fi yang sama. Jika Windows Firewall bertanya, izinkan jaringan privat.
- **Lewat internet, sementara:** klik dua kali `mulai-online.bat`, lalu buka alamat `https://....trycloudflare.com` yang muncul. Alamat berganti setiap kali dijalankan.
- **Permanen:** unggah folder ini ke VPS atau hosting Node.js, lalu jalankan `node server.js`. Ada `Dockerfile` bila diperlukan.

## Memindahkan ke perangkat lain
1. Pasang Node.js versi LTS dari https://nodejs.org di perangkat baru.
2. Salin folder `web` ke perangkat itu.
3. Klik dua kali `mulai.bat` (Windows), atau jalankan `node server.js` di folder ini (Mac dan Linux).
4. Buka http://localhost:3000.

Folder `data` berisi soal, video, dan PIN yang sudah diubah. Salin juga folder itu supaya semuanya ikut pindah. Tanpa folder `data`, game mulai dari isi awal dengan PIN baru yang muncul sekali di jendela server. Folder `data` sengaja tidak masuk git.

## Mengadakan kuis
Masuk sebagai super admin, buka tab **Buat ruang**, atur level dan durasi, lalu bagikan kode atau QR ke peserta. Kuis berhenti saat semua peserta selesai, durasi habis, atau admin menekan **Hentikan kuis**.

## Pengaturan (environment variable)
| Nama | Guna |
|---|---|
| `PORT` | Port server, bawaan 3000 |
| `ADMIN_PIN` | PIN super admin saat pertama kali dijalankan. Bila kosong, PIN acak muncul sekali di jendela server |
| `DATA_DIR` | Folder penyimpanan soal, video, dan PIN. Di hosting harus folder yang permanen |
| `PROXY=1` | Nyalakan hanya bila server berada di belakang proxy, hosting, atau Cloudflare |

## Lupa PIN
Matikan server, pindahkan `data/isi.json` ke tempat lain sebagai cadangan, lalu jalankan server lagi untuk mendapat PIN baru. Soal dan video kembali ke isi awal.

## Data peserta
Nama dan skor ruang hanya ada di memori server. Data itu hilang 30 menit setelah permainan selesai, paling lama 4 jam setelah ruang dibuat, atau saat server dimatikan. Jalankan hanya satu server, karena ruang tidak dibagi antarserver.
