# Analisa Mux Sendiri (Own TX) — TOMS Logsheet & Telemetry

Proyek standalone untuk mengupload, mem-parse, dan menganalisa logsheet bulanan **Mux Sendiri** (TX, MUX, Encoder, IRD, UPS, Genset, PLN) yang terhubung ke proyek Supabase `dqdffbgxusdmsuhjcqxr` dengan tabel & bucket terpisah (`own_*` & `own-mux-logsheets`).

## Setup Cepat

1. **Jalankan Migrasi SQL di Supabase SQL Editor (`dqdffbgxusdmsuhjcqxr`)**:
   - `supabase/migrations/20261214000001_init_own_mux.sql`
2. **Jalankan Lokal (Port 5174 agar tidak bentrok dengan Rented Mux 5173)**:
   ```bash
   npm install
   npm run dev
   ```
3. **Verifikasi**:
   ```bash
   npm test
   npm run build
   ```
