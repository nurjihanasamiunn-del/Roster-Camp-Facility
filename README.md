# Ruang 85

Desktop web bergaya komputer era 1980-an. Mesin Rust yang dikompilasi ke WebAssembly menangani jendela, struktur berkas, dan kalkulator. Antarmukanya memakai HTML, CSS, dan JavaScript.

## Unggah ke GitHub Pages

1. Ekstrak ZIP. Buka repositori GitHub dan pastikan branch `main` tersedia.
2. Pilih **Add file → Upload files**. Unggah seluruh isi hasil ekstrak, termasuk `.nojekyll` dan folder `assets`, `wasm`, serta `rust`. Letakkan `index.html` di tingkat teratas repositori. Commit ke `main`.
3. Buka **Settings → Pages**. Pilih **Deploy from a branch**, lalu **main** dan **/(root)**. Klik **Save**.
4. Buka alamat situs yang ditampilkan di halaman **Pages** setelah deployment selesai.

[Panduan GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Gunakan desktop

- **Pengelola File** membuat folder dan berkas, mengubah nama, menghapus, serta mengimpor dan mengunduh berkas teks UTF-8 hingga 2 MiB per berkas. Pilih item lalu klik **Buka**, atau klik dua kali.
- **Editor Teks** membuka berkas dari Pengelola File. Klik **Simpan** atau tekan `Ctrl+S` untuk menyimpan. **Unduh** menyalin teks yang sedang tampil ke perangkat.
- **Kalkulator** mendukung operasi dasar, tanda kurung, dan persen. Ketik pada layar kalkulator atau gunakan tombol. Tekan `Enter` untuk menghitung.
- **Susun jendela** menampilkan kembali jendela yang diminimalkan. Di layar kecil, jendela tersusun ke bawah.

Berkas tersimpan di IndexedDB dalam browser dan profil perangkat yang membuka situs. Gunakan **Unduh** untuk memindahkan berkas ke perangkat lain.

## Jalankan dan build secara lokal

Untuk membuka paket yang sudah dibuild, jalankan server HTTP dari folder yang memuat `index.html`.

```sh
python -m http.server 8000
```

Buka `http://localhost:8000/`.

Untuk mengubah kode Rust, build ulang modul WebAssembly. Paket ini dibuild dengan Rust 1.100.1.

```sh
rustup target add wasm32-unknown-unknown
cargo build --manifest-path rust/Cargo.toml --target wasm32-unknown-unknown --release --locked
```

Salin `rust/target/wasm32-unknown-unknown/release/ruang85.wasm` hasil build ke `wasm/ruang85.wasm`, lalu unggah kembali berkas yang berubah.
