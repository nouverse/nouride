// @ts-check
/** The words of the install picker. `backticks` are code. */

export const en = {
  title: 'Where will Nouride live?',
  note: 'This runs in your browser only. Nothing is installed until you run the command yourself.',
  machine: 'The machine',
  machines: { linux: 'Linux server or VPS', pi: 'Raspberry Pi', mac: 'Mac', docker: 'Docker', alpine: 'Alpine' },
  extras: 'What else',
  switches: {
    network: { name: 'Open the dashboard to my network', says: 'Otherwise only that machine itself can open it.' },
    packages: { name: 'Let agents install system packages', says: 'Each change asks you first, unless you set an agent to `trusted`.' },
  },
  port: 'Dashboard port',
  address: 'that-machine',
  steps: {
    check: 'See first whether the system is 64-bit. `aarch64` is good. `armv7l` is a 32-bit system, and there is no build for it.',
    library: 'First, as root: the library Nouride needs, and `curl`. A bare Alpine has neither.',
    run: 'Run this in a terminal on that machine. It needs `sudo`, because it sets up a service with a user of its own.',
    runMac: 'Run this in Terminal, as yourself: no `sudo`.',
    runRoot: 'Run this on that machine, still as root. It installs Nouride with a user of its own.',
    byHand: 'Alpine has no systemd, so nothing starts Nouride for you. Start it by hand, and keep that terminal open: your first password is printed there.',
    file: 'Save this as a file.',
    start: 'Start it from the same folder.',
    open: 'Once it is up, finish in a browser on that machine:',
    tunnel: 'From another computer, open a tunnel first, then use the same address there:',
    openNetwork: 'Once it is up, finish in a browser on the same network. `that-machine` stands for its address there:',
    mind: 'Everyone who can reach that machine can then reach the login page. On a server with a public address, leave it closed and put a proxy with TLS in front of it.',
  },
  now: '{machine}: {n} steps.',
};

/** @type {typeof en} */
export const id = {
  title: 'Nouride mau tinggal di mana?',
  note: 'Ini cuma jalan di browser kamu. Gak ada yang terpasang sampai kamu menjalankan perintahnya sendiri.',
  machine: 'Mesinnya',
  machines: { linux: 'Server Linux atau VPS', pi: 'Raspberry Pi', mac: 'Mac', docker: 'Docker', alpine: 'Alpine' },
  extras: 'Tambahan',
  switches: {
    network: { name: 'Buka dashboard ke jaringan', says: 'Kalau gak, cuma mesin itu sendiri yang bisa membukanya.' },
    packages: { name: 'Izinkan agent memasang system package', says: 'Tiap perubahan tanya kamu dulu, kecuali agent-nya kamu set `trusted`.' },
  },
  port: 'Port dashboard',
  address: 'mesin-itu',
  steps: {
    check: 'Cek dulu apakah sistemnya 64-bit. `aarch64` berarti aman. `armv7l` itu sistem 32-bit, dan gak ada build untuknya.',
    library: 'Pertama, sebagai root: library yang dibutuhkan Nouride, dan `curl`. Alpine polos gak punya keduanya.',
    run: 'Jalankan ini di terminal mesin itu. Perlu `sudo`, karena ia menyiapkan service dengan user-nya sendiri.',
    runMac: 'Jalankan ini di Terminal, sebagai kamu sendiri: tanpa `sudo`.',
    runRoot: 'Jalankan ini di mesin itu, masih sebagai root. Nouride terpasang dengan user-nya sendiri.',
    byHand: 'Alpine gak punya systemd, jadi gak ada yang menjalankan Nouride untukmu. Jalankan sendiri, dan biarkan terminalnya terbuka: password pertamamu muncul di situ.',
    file: 'Simpan ini sebagai file.',
    start: 'Jalankan dari folder yang sama.',
    open: 'Kalau sudah jalan, selesaikan setup di browser mesin itu:',
    tunnel: 'Dari komputer lain, buka tunnel dulu, lalu pakai alamat yang sama di situ:',
    openNetwork: 'Kalau sudah jalan, selesaikan setup di browser pada jaringan yang sama. `mesin-itu` kamu ganti dengan alamatnya di situ:',
    mind: 'Siapa pun yang bisa menjangkau mesin itu jadi bisa membuka halaman login-nya. Di server dengan alamat publik, biarkan tertutup dan pasang proxy dengan TLS di depannya.',
  },
  now: '{machine}: {n} langkah.',
};
