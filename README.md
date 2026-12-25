# KonvoiLink — Ultra-Low Latency Touring Intercom

KonvoiLink adalah aplikasi web Walkie-Talkie (Push-to-Talk & Mesh Intercom) berbasis WebRTC Peer-to-Peer yang dirancang khusus untuk komunikasi rombongan touring motor. Aplikasi ini dioptimalkan agar tetap ringan, memiliki latensi sangat rendah, dan tahan terhadap kondisi jaringan seluler yang buruk maupun tidak stabil (pegunungan, pedesaan, atau area 1 bar sinyal).

## Fitur Utama

- Koneksi WebRTC P2P Mesh (Low Latency): Suara dikirim langsung antar perangkat pengendara tanpa memutar melalui server media pusat, menghasilkan jeda suara (latency) minimal.

- Optimasi Codec Opus Ultra-Low Bitrate (8 kbps):

- FEC (Forward Error Correction): Menyisipkan data pemulihan pada paket audio agar suara tetap terdengar jelas meskipun terjadi packet loss saat sinyal turun.

- DTX (Discontinuous Transmission): Pemakaian kuota data menjadi 0 KB/s saat tombol bicara tidak ditekan.

- Dukungan STUN + TURN Relay (Tembus CGNAT Seluler): Dilengkapi konfigurasi TURN Relay (UDP & TCP port 80/443) bawaan serta opsi kustomisasi kredensial (seperti Metered.ca) untuk menembus pemblokiran firewall antar operator seluler (4G/5G).

- Filter Suara Angin & Knalpot (DSP): Menggunakan Web Audio API (300Hz High-Pass Filter + Dynamics Compressor) untuk meredam deru angin di dalam helm dan suara mesin sebelum dikirim.

- Sinyal Taktis Kilat (~32 Bytes): Tombol cepat (BAHAYA, BENSIN, MENEPI, SOS) mengirimkan paket mikroskopis yang tetap terkirim pada jaringan sangat lemah, lengkap dengan antrean otomatis (offline queue) jika sinyal sempat hilang.

- Antarmuka Mobile Terbaru: Layar Masuk Cepat, panel ID SAYA di kartu Rombongan, kartu rider, Sinyal Kilat, ringkasan mode mic, dan Pengaturan Audio yang mudah diakses.

- Persistensi Sesi Otomatis (Anti-Refresh): Selama pengguna belum menekan tombol KELUAR, status sesi, ID rider, dan daftar rekan rombongan tersimpan otomatis sehingga halaman yang ter-refresh tidak sengaja akan langsung menyambung ulang.

- Ramah Pengendara (Glove-Friendly & Wake Lock): Tombol PTT raksasa yang mudah ditekan saat memakai sarung tangan, dukungan mode Otomatis/Bergantian serta Terbuka/Tahan, indikator warna state PTT, serta Screen Wake Lock API agar layar ponsel tidak mati otomatis selama perjalanan.

## Panduan Penggunaan Singkat

#### Masuk Cepat

Isi Nama Panggilan, pilih Mode Sinyal (Hemat, Standar, atau Jernih), lalu tekan MULAI RADIO. Gunakan Pengaturan Lanjutan jika perlu mengubah server TURN atau konfigurasi jaringan.

#### Hubungkan Rombongan:

Buka kartu Rombongan dan gunakan panel ID SAYA untuk melihat callsign serta ID rider. Tekan Salin untuk membagikan ID kepada rekan touring.

Rekan lain dapat menekan + Gabung pada kartu Rombongan, memasukkan ID teman, lalu menekan Gabung. Koneksi akan membentuk jaringan mesh otomatis.

#### Berkomunikasi:

Gunakan ringkasan mode di atas tombol mic untuk membuka Pengaturan Audio. Pilih Mode Bicara Otomatis atau Bergantian, serta Tombol Mic Terbuka atau Tahan.

Warna PTT menunjukkan state: abu-abu untuk standby, hijau saat Otomatis dan mic terbuka, serta orange saat MENGUDARA.

#### Mengakhiri Sesi:

Tekan KELUAR di pojok kanan atas apabila touring telah selesai untuk memutus koneksi dan menonaktifkan mikrofon.

## Teknologi yang Digunakan

HTML5, Tailwind CSS & Alpine.js — Antarmuka gelap kontras tinggi (asphalt dark theme) yang nyaman dilihat siang maupun malam hari.

WebRTC & PeerJS — Komunikasi suara dan pertukaran data peer-to-peer secara real-time.

Web Audio API — Pemrosesan sinyal audio (High-Pass Filter, Compressor, dan generator nada konfirmasi).

Screen Wake Lock API — Mencegah layar perangkat terkunci otomatis saat aplikasi aktif.
