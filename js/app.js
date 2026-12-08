import { basicSetup, EditorView } from 'codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { oneDark } from '@codemirror/theme-one-dark';
import { indentMore, indentLess, toggleComment } from '@codemirror/commands';
import { Compartment } from '@codemirror/state';

const $ = s => document.querySelector(s);
const RULES = Object.freeze({
  restrictClipboard: true,
  penalizeTabSwitch: true,
  penalizeContextMenu: true,
  penalizeSystemShortcuts: true,
  penaltyMinutes: 5,
  ...(window.MISSION_RULES || {})
});
document.documentElement.classList.toggle('clipboard-protection-enabled', Boolean(RULES.restrictClipboard));
const ICON_PATHS = Object.freeze({
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  coffee: '<path d="M4 8h13v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8Z"/><path d="M17 10h2a2 2 0 0 1 0 4h-2M8 3v2m5-2v2"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  terminal: '<path d="m5 7 5 5-5 5M13 17h6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  x: '<path d="m18 6-12 12M6 6l12 12"/>',
  play: '<path d="m8 5 12 7-12 7V5Z"/>',
  reset: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 20h16"/>',
  alert: '<path d="M10.3 3.9 2.5 17.4A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3h.01"/>'
});
function icon(name,size=14,className='') {
  const shape=ICON_PATHS[name]||ICON_PATHS.terminal;
  return `<svg class="ui-icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${shape}</svg>`;
}

const SESSION_MINUTES = Math.max(1, Number(RULES.sessionMinutes) || 120);
const SESSION_SECONDS = SESSION_MINUTES * 60;
const SESSION_OPENS_AT = Number.isFinite(Date.parse(RULES.opensAt || '')) ? Date.parse(RULES.opensAt) : 0;
const SESSION_OPENS_AT_LABEL = RULES.opensAtLabel || new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(SESSION_OPENS_AT)) + ' WIB';
function isSessionAvailable() { return Date.now() >= SESSION_OPENS_AT; }
const INTERACTIVE_INPUT_CAPACITY = 65536;
const INTERACTIVE_INPUT_SUPPORTED = typeof SharedArrayBuffer === 'function' &&
  typeof Atomics === 'object' && typeof Atomics.wait === 'function' &&
  window.crossOriginIsolated === true;
let interactiveInputHeader = null;
let interactiveInputBytes = null;
let interactiveInputClosed = false;
let interactiveProgramActive = false;
let interactiveWaitingForInput = false;
let interactiveInputHistory = '';
let interactiveExecutionWatchdog = null;
const STUDENT_STORAGE_BASE = Object.freeze({
  START: 'cppMissionLab_sessionStart_v3',
  FINISHED: 'cppMissionLab_sessionFinished_v3',
  PENALTY: 'cppMissionLab_penaltySeconds_v1',
  VIOLATION_COUNT: 'cppMissionLab_violationCount_v1',
  VIOLATION_LOG: 'cppMissionLab_violationLog_v1',
  PROGRESS: 'cppMissionLab_progress_v3',
  DRAFT: 'cppMissionLab_draft_v1',
  PROJECT_DRAFT: 'cppMissionLab_projectDraft_v1',
  STDIN: 'cppMissionLab_stdin'
});
let activeStudentScope = '';
let START_KEY = '', FINISHED_KEY = '', PENALTY_KEY = '';
let VIOLATION_COUNT_KEY = '', VIOLATION_LOG_KEY = '', PROGRESS_KEY = '';
let DRAFT_PREFIX = '', PROJECT_DRAFT_PREFIX = '', STDIN_PREFIX = '';
const AUTO_PENDING_KEY = 'cppMissionLab_autoSubmissionPending_v1';
const LAST_SUBMISSION_PREFIX = 'cppMissionLab_lastSubmissionResult_v1_';
const ACTIVITY_PENDING_KEY = 'cppMissionLab_activityPending_v1';
const SENT_PREFIX = 'cppMissionLab_sent_';
const NAME_KEY = 'cppMissionLab_studentName_v3';

function getStudentStorageScope(name) {
  const normalized = String(name || '').normalize('NFKC').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' ');
  if (!normalized) return 'anonymous';
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 'student_' + (hash >>> 0).toString(36);
}
function configureStudentStorage(name) {
  activeStudentScope = getStudentStorageScope(name);
  const suffix = '__' + activeStudentScope;
  START_KEY = STUDENT_STORAGE_BASE.START + suffix;
  FINISHED_KEY = STUDENT_STORAGE_BASE.FINISHED + suffix;
  PENALTY_KEY = STUDENT_STORAGE_BASE.PENALTY + suffix;
  VIOLATION_COUNT_KEY = STUDENT_STORAGE_BASE.VIOLATION_COUNT + suffix;
  VIOLATION_LOG_KEY = STUDENT_STORAGE_BASE.VIOLATION_LOG + suffix;
  PROGRESS_KEY = STUDENT_STORAGE_BASE.PROGRESS + suffix;
  DRAFT_PREFIX = STUDENT_STORAGE_BASE.DRAFT + suffix + '_';
  PROJECT_DRAFT_PREFIX = STUDENT_STORAGE_BASE.PROJECT_DRAFT + suffix + '_';
  STDIN_PREFIX = STUDENT_STORAGE_BASE.STDIN + suffix + '_';
  return activeStudentScope;
}
function migrateLegacyStudentStorage() {
  const scalarPairs = [
    ['cppMissionLab_sessionStart_v3', START_KEY],
    ['cppMissionLab_sessionFinished_v3', FINISHED_KEY],
    ['cppMissionLab_penaltySeconds_v1', PENALTY_KEY],
    ['cppMissionLab_violationCount_v1', VIOLATION_COUNT_KEY],
    ['cppMissionLab_violationLog_v1', VIOLATION_LOG_KEY],
    ['cppMissionLab_progress_v3', PROGRESS_KEY]
  ];
  scalarPairs.forEach(([legacyKey, scopedKey]) => {
    const value = localStorage.getItem(legacyKey);
    if (value === null) return;
    if (localStorage.getItem(scopedKey) === null) localStorage.setItem(scopedKey, value);
    localStorage.removeItem(legacyKey);
  });
  const prefixPairs = [
    ['cppMissionLab_draft_v1_', DRAFT_PREFIX],
    ['cppMissionLab_projectDraft_v1_', PROJECT_DRAFT_PREFIX],
    ['cppMissionLab_stdin_', STDIN_PREFIX]
  ];
  const legacyKeys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && prefixPairs.some(([legacyPrefix]) => key.startsWith(legacyPrefix))) legacyKeys.push(key);
  }
  legacyKeys.forEach(legacyKey => {
    const pair = prefixPairs.find(([legacyPrefix]) => legacyKey.startsWith(legacyPrefix));
    const scopedKey = pair[1] + legacyKey.slice(pair[0].length);
    const value = localStorage.getItem(legacyKey);
    if (value !== null && localStorage.getItem(scopedKey) === null) localStorage.setItem(scopedKey, value);
    localStorage.removeItem(legacyKey);
  });
}
function transferStudentStorage(fromScope, toScope) {
  if (!fromScope || !toScope || fromScope === toScope) return;
  const scalarBases = [
    STUDENT_STORAGE_BASE.START, STUDENT_STORAGE_BASE.FINISHED,
    STUDENT_STORAGE_BASE.PENALTY, STUDENT_STORAGE_BASE.VIOLATION_COUNT,
    STUDENT_STORAGE_BASE.VIOLATION_LOG, STUDENT_STORAGE_BASE.PROGRESS
  ];
  scalarBases.forEach(base => {
    const fromKey = base + '__' + fromScope;
    const toKey = base + '__' + toScope;
    const value = localStorage.getItem(fromKey);
    if (value !== null && localStorage.getItem(toKey) === null) localStorage.setItem(toKey, value);
    localStorage.removeItem(fromKey);
  });
  const prefixBases = [STUDENT_STORAGE_BASE.DRAFT, STUDENT_STORAGE_BASE.PROJECT_DRAFT, STUDENT_STORAGE_BASE.STDIN];
  const oldKeys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && prefixBases.some(base => key.startsWith(base + '__' + fromScope + '_'))) oldKeys.push(key);
  }
  oldKeys.forEach(fromKey => {
    const toKey = fromKey.replace('__' + fromScope + '_', '__' + toScope + '_');
    const value = localStorage.getItem(fromKey);
    if (value !== null && localStorage.getItem(toKey) === null) localStorage.setItem(toKey, value);
    localStorage.removeItem(fromKey);
  });
}
function loadStudentProgress() {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{"solved":[],"drafts":{},"scores":{}}');
  } catch (error) {
    console.warn('Student progress could not be loaded:', error);
    return {solved:[],drafts:{},scores:{}};
  }
}
const APPS_SCRIPT_URL = window.CPP_MISSION_APPS_SCRIPT_URL || '';
const starterCode = `#include <iostream>
#include <string>
#include <iomanip>
using namespace std;

int main() {
    // Tulis programmu di sini.

    return 0;
}`;

const tasks = [{"id":"easy-alat-tulis-v2","title":"Toko Alat Tulis","subtitle":"Hitung harga beberapa barang, diskon member, dan biaya pembayaran QRIS.","category":"SWITCH CASE & IF BERTINGKAT","difficulty":"EASY","brief":"<p class=\"problem-description\">Sebuah toko alat tulis ingin membuat program kasir sederhana. Pembeli memilih satu jenis barang dan jumlahnya. Member mendapatkan diskon sesuai total belanja, sedangkan pembayaran QRIS dikenai biaya admin.</p>\n<div class=\"section-block\">\n<h3>1. Tujuan tantangan</h3><p>Buat program C++ dalam satu file <code>main.cpp</code> untuk menyelesaikan permasalahan berikut.</p>\n<h3>2. Input (data yang dimasukkan)</h3><ol><li>Kode barang: 1 = Buku (Rp6.000), 2 = Pensil (Rp2.500), 3 = Buku Tulis (Rp8.000), 4 = Penggaris (Rp3.000).</li><li>Jumlah barang yang dibeli (1 sampai 20).</li><li>Status member: 1 = Member, 0 = Bukan Member.</li><li>Metode pembayaran: 1 = Tunai, 2 = QRIS.</li></ol>\n<h3>3. Proses (yang harus dikerjakan program)</h3><ol><li>Gunakan <code>switch-case</code> untuk menentukan harga satuan berdasarkan kode barang.</li><li>Hitung Subtotal = Harga Satuan × Jumlah Barang.</li><li>Jika pembeli adalah member dan subtotal minimal Rp50.000, diskon sebesar 10%. Jika subtotal minimal Rp25.000 tetapi kurang dari Rp50.000, diskon sebesar 5%. Selain kondisi tersebut, diskon 0.</li><li>Hitung nilai setelah diskon = Subtotal − Diskon.</li><li>Jika pembayaran menggunakan QRIS, biaya admin adalah 1% dari nilai setelah diskon. Pembayaran tunai tidak dikenai admin.</li><li>Hitung Total Bayar = Subtotal − Diskon + Biaya Admin.</li></ol>\n<h3>4. Output (hasil yang harus ditampilkan)</h3><p>Tampilkan semua informasi berikut. <b>Nama label harus sama persis</b> agar hasil dapat diperiksa otomatis.</p><pre class=\"brief-code\">Harga Satuan: [harga barang]\nSubtotal: [harga satuan x jumlah]\nDiskon: [nilai diskon]\nBiaya Admin: [biaya QRIS atau 0]\nTotal Bayar: [subtotal - diskon + admin]</pre>\n<h3>5. Contoh input dan output</h3><p><b>Contoh input</b></p><pre class=\"brief-code\">1\n10\n1\n2</pre><p><b>Contoh output</b></p><pre class=\"brief-code\">Harga Satuan: 6000\nSubtotal: 60000\nDiskon: 6000\nBiaya Admin: 540\nTotal Bayar: 54540</pre>\n</div>\n<div class=\"callout\"><b>Petunjuk:</b> Masukkan kode barang, jumlah, status member, dan metode pembayaran sesuai urutan. Gunakan percabangan bertingkat untuk menentukan diskon member. Semua data yang diberikan pada pengujian berada dalam rentang yang valid. Gunakan <code>cin</code> untuk membaca input dan <code>cout</code> untuk menampilkan hasil.</div>","rubric":"<h3>Rubrik penilaian · 100 poin</h3><div class=\"rubric-list\"><div><span>Membaca empat input sesuai urutan</span><b>10</b></div><div><span>Menentukan harga dengan switch-case</span><b>15</b></div><div><span>Menghitung subtotal dengan benar</span><b>15</b></div><div><span>Menerapkan dua tingkat diskon member</span><b>25</b></div><div><span>Menghitung admin QRIS dan total bayar</span><b>20</b></div><div><span>Output memiliki label dan nilai yang tepat</span><b>15</b></div></div>","materials":"<h3>Materi yang dilatih</h3><ul><li>Variabel dan tipe data <code>int</code>.</li><li><code>cin</code> dan <code>cout</code>.</li><li><code>switch-case</code>.</li><li><code>if-else if-else</code> dan operator logika.</li><li>Operasi perkalian, pengurangan, dan persentase.</li></ul>","tests":[{"name":"Member membeli buku dengan QRIS","input":"1\n10\n1\n2","hidden":false,"checks":[["Harga Satuan",6000],["Subtotal",60000],["Diskon",6000],["Biaya Admin",540],["Total Bayar",54540]]},{"name":"Bukan member membeli pensil tunai","input":"2\n8\n0\n1","hidden":true,"checks":[["Harga Satuan",2500],["Subtotal",20000],["Diskon",0],["Biaya Admin",0],["Total Bayar",20000]]},{"name":"Member membeli buku tulis tunai","input":"3\n4\n1\n1","hidden":true,"checks":[["Harga Satuan",8000],["Subtotal",32000],["Diskon",1600],["Biaya Admin",0],["Total Bayar",30400]]}]},{"id":"easy-tagihan-listrik-v2","title":"Tagihan Listrik Rumah","subtitle":"Tentukan tarif listrik berdasarkan golongan dan hitung biaya tambahan pemakaian.","category":"SWITCH CASE & PERSENTASE","difficulty":"EASY","brief":"<p class=\"problem-description\">Petugas ingin menghitung tagihan listrik rumah berdasarkan golongan daya dan jumlah pemakaian listrik dalam satu bulan. Setiap golongan memiliki tarif berbeda.</p>\n<div class=\"section-block\">\n<h3>1. Tujuan tantangan</h3><p>Buat program C++ dalam satu file <code>main.cpp</code> untuk menyelesaikan permasalahan berikut.</p>\n<h3>2. Input (data yang dimasukkan)</h3><ol><li>Kode golongan listrik: 1 = 450 VA, 2 = 900 VA, 3 = 1300 VA.</li><li>Jumlah pemakaian listrik dalam kWh (bilangan bulat lebih dari 0).</li></ol>\n<h3>3. Proses (yang harus dikerjakan program)</h3><ol><li>Gunakan <code>switch-case</code> untuk menentukan tarif per kWh: 450 VA = Rp500, 900 VA = Rp1.000, dan 1300 VA = Rp1.500.</li><li>Hitung Biaya Pemakaian = Tarif per kWh × Pemakaian.</li><li>Jika pemakaian lebih dari 100 kWh, Biaya Tambahan adalah 10% dari Biaya Pemakaian. Jika 100 kWh atau kurang, Biaya Tambahan adalah 0.</li><li>Biaya Administrasi selalu Rp2.500.</li><li>Hitung Total Tagihan = Biaya Pemakaian + Biaya Tambahan + Biaya Administrasi.</li></ol>\n<h3>4. Output (hasil yang harus ditampilkan)</h3><p>Tampilkan semua informasi berikut. <b>Nama label harus sama persis</b> agar hasil dapat diperiksa otomatis.</p><pre class=\"brief-code\">Tarif per kWh: [tarif sesuai golongan]\nBiaya Pemakaian: [tarif x pemakaian]\nBiaya Tambahan: [10% atau 0]\nBiaya Administrasi: 2500\nTotal Tagihan: [jumlah seluruh biaya]</pre>\n<h3>5. Contoh input dan output</h3><p><b>Contoh input</b></p><pre class=\"brief-code\">2\n120</pre><p><b>Contoh output</b></p><pre class=\"brief-code\">Tarif per kWh: 1000\nBiaya Pemakaian: 120000\nBiaya Tambahan: 12000\nBiaya Administrasi: 2500\nTotal Tagihan: 134500</pre>\n</div>\n<div class=\"callout\"><b>Petunjuk:</b> Perhatikan kata 'lebih dari 100 kWh'. Pemakaian tepat 100 kWh tidak mendapatkan biaya tambahan. Semua data yang diberikan pada pengujian berada dalam rentang yang valid. Gunakan <code>cin</code> untuk membaca input dan <code>cout</code> untuk menampilkan hasil.</div>","rubric":"<h3>Rubrik penilaian · 100 poin</h3><div class=\"rubric-list\"><div><span>Membaca kode golongan dan pemakaian</span><b>10</b></div><div><span>Menentukan tarif dengan switch-case</span><b>20</b></div><div><span>Menghitung biaya pemakaian</span><b>20</b></div><div><span>Menerapkan syarat tambahan di atas 100 kWh</span><b>20</b></div><div><span>Menghitung total tagihan</span><b>15</b></div><div><span>Output sesuai label dan format</span><b>15</b></div></div>","materials":"<h3>Materi yang dilatih</h3><ul><li>Variabel dan input/output.</li><li><code>switch-case</code>.</li><li><code>if-else</code>.</li><li>Operator perbandingan dan aritmatika.</li><li>Menghitung persentase.</li></ul>","tests":[{"name":"Golongan 900 VA di atas 100 kWh","input":"2\n120","hidden":false,"checks":[["Tarif per kWh",1000],["Biaya Pemakaian",120000],["Biaya Tambahan",12000],["Biaya Administrasi",2500],["Total Tagihan",134500]]},{"name":"Golongan 450 VA di bawah 100 kWh","input":"1\n80","hidden":true,"checks":[["Tarif per kWh",500],["Biaya Pemakaian",40000],["Biaya Tambahan",0],["Biaya Administrasi",2500],["Total Tagihan",42500]]},{"name":"Golongan 1300 VA tepat 100 kWh","input":"3\n100","hidden":true,"checks":[["Tarif per kWh",1500],["Biaya Pemakaian",150000],["Biaya Tambahan",0],["Biaya Administrasi",2500],["Total Tagihan",152500]]}]},{"id":"medium-pengiriman-paket-v2","title":"Pengiriman Paket","subtitle":"Hitung ongkir berdasarkan berat, zona tujuan, layanan ekspres, dan asuransi.","category":"PERCABANGAN & PERHITUNGAN","difficulty":"MEDIUM","brief":"<p class=\"problem-description\">Sebuah jasa kurir memiliki tarif berbeda berdasarkan jarak tujuan. Pelanggan juga dapat memilih layanan ekspres dan asuransi. Buat program untuk menghitung total ongkos kirim satu paket.</p>\n<div class=\"section-block\">\n<h3>1. Tujuan tantangan</h3><p>Buat program C++ dalam satu file <code>main.cpp</code> untuk menyelesaikan permasalahan berikut.</p>\n<h3>2. Input (data yang dimasukkan)</h3><ol><li>Berat paket dalam kilogram (1 sampai 30).</li><li>Kode zona tujuan: 1 = Dalam Kota, 2 = Luar Kota Satu Provinsi, 3 = Luar Provinsi.</li><li>Jenis layanan: 1 = Reguler, 2 = Ekspres.</li><li>Asuransi: 1 = Ya, 0 = Tidak.</li></ol>\n<h3>3. Proses (yang harus dikerjakan program)</h3><ol><li>Gunakan <code>switch-case</code> untuk menentukan tarif per kg: Dalam Kota = Rp3.000, Luar Kota Satu Provinsi = Rp5.000, Luar Provinsi = Rp8.000.</li><li>Biaya Dasar = Berat Paket × Tarif per Kg.</li><li>Jika layanan Ekspres dipilih, Biaya Ekspres = 20% dari Biaya Dasar. Jika Reguler, Biaya Ekspres = 0.</li><li>Jika asuransi dipilih, Biaya Asuransi = 5% dari Biaya Dasar. Jika tidak, Biaya Asuransi = 0.</li><li>Jika berat paket lebih dari 10 kg, tambahkan Biaya Penanganan Rp5.000. Jika 10 kg atau kurang, biaya penanganan 0.</li><li>Total Ongkir = Biaya Dasar + Biaya Ekspres + Biaya Asuransi + Biaya Penanganan.</li></ol>\n<h3>4. Output (hasil yang harus ditampilkan)</h3><p>Tampilkan semua informasi berikut. <b>Nama label harus sama persis</b> agar hasil dapat diperiksa otomatis.</p><pre class=\"brief-code\">Tarif per Kg: [tarif zona]\nBiaya Dasar: [berat x tarif]\nBiaya Ekspres: [20% atau 0]\nBiaya Asuransi: [5% atau 0]\nBiaya Penanganan: [5000 atau 0]\nTotal Ongkir: [jumlah seluruh biaya]</pre>\n<h3>5. Contoh input dan output</h3><p><b>Contoh input</b></p><pre class=\"brief-code\">4\n2\n2\n0</pre><p><b>Contoh output</b></p><pre class=\"brief-code\">Tarif per Kg: 5000\nBiaya Dasar: 20000\nBiaya Ekspres: 4000\nBiaya Asuransi: 0\nBiaya Penanganan: 0\nTotal Ongkir: 24000</pre>\n</div>\n<div class=\"callout\"><b>Petunjuk:</b> Tarif ekspres dan asuransi dihitung dari Biaya Dasar, bukan dari total setelah biaya lainnya. Berat tepat 10 kg tidak dikenai biaya penanganan. Semua data yang diberikan pada pengujian berada dalam rentang yang valid. Gunakan <code>cin</code> untuk membaca input dan <code>cout</code> untuk menampilkan hasil.</div>","rubric":"<h3>Rubrik penilaian · 100 poin</h3><div class=\"rubric-list\"><div><span>Membaca empat input dengan benar</span><b>10</b></div><div><span>Menentukan tarif zona memakai switch-case</span><b>15</b></div><div><span>Menghitung biaya dasar</span><b>15</b></div><div><span>Menghitung biaya ekspres dan asuransi</span><b>25</b></div><div><span>Menentukan biaya penanganan dan total</span><b>20</b></div><div><span>Menampilkan enam label hasil dengan tepat</span><b>15</b></div></div>","materials":"<h3>Materi yang dilatih</h3><ul><li>Input/output dan tipe data bilangan.</li><li><code>switch-case</code> untuk memilih tarif.</li><li><code>if-else</code> untuk beberapa biaya tambahan.</li><li>Persentase dan operasi aritmatika.</li></ul>","tests":[{"name":"Ekspres dalam kota satu provinsi","input":"4\n2\n2\n0","hidden":false,"checks":[["Tarif per Kg",5000],["Biaya Dasar",20000],["Biaya Ekspres",4000],["Biaya Asuransi",0],["Biaya Penanganan",0],["Total Ongkir",24000]]},{"name":"Paket berat dengan asuransi","input":"12\n3\n1\n1","hidden":true,"checks":[["Tarif per Kg",8000],["Biaya Dasar",96000],["Biaya Ekspres",0],["Biaya Asuransi",4800],["Biaya Penanganan",5000],["Total Ongkir",105800]]},{"name":"Semua biaya tambahan aktif","input":"10\n1\n2\n1","hidden":true,"checks":[["Tarif per Kg",3000],["Biaya Dasar",30000],["Biaya Ekspres",6000],["Biaya Asuransi",1500],["Biaya Penanganan",0],["Total Ongkir",37500]]}]},{"id":"medium-analisis-nilai-v2","title":"Analisis Nilai Satu Kelas","subtitle":"Gunakan array dan perulangan untuk membuat statistik nilai hingga lima siswa.","category":"ARRAY & PERULANGAN","difficulty":"MEDIUM","brief":"<p class=\"problem-description\">Guru ingin melihat gambaran hasil ujian satu kelas. Program harus menyimpan nilai beberapa siswa, kemudian menghitung rata-rata, jumlah siswa lulus, jumlah siswa dengan nilai sangat baik, serta nilai tertinggi dan terendah.</p>\n<div class=\"section-block\">\n<h3>1. Tujuan tantangan</h3><p>Buat program C++ dalam satu file <code>main.cpp</code> untuk menyelesaikan permasalahan berikut.</p>\n<h3>2. Input (data yang dimasukkan)</h3><ol><li>Jumlah siswa (1 sampai 5).</li><li>Nilai setiap siswa satu per satu, sesuai jumlah siswa. Setiap nilai berupa bilangan bulat 0 sampai 100.</li></ol>\n<h3>3. Proses (yang harus dikerjakan program)</h3><ol><li>Buat array bertipe <code>int</code> dengan kapasitas 5 untuk menyimpan nilai.</li><li>Gunakan perulangan <code>for</code> pertama untuk membaca dan menyimpan semua nilai ke dalam array.</li><li>Gunakan perulangan <code>for</code> berikutnya untuk menghitung total nilai, jumlah siswa lulus (nilai ≥ 75), jumlah siswa sangat baik (nilai ≥ 90), nilai tertinggi, dan nilai terendah.</li><li>Hitung Rata-rata = Total Nilai ÷ Jumlah Siswa. Gunakan tipe data <code>double</code>.</li><li>Tampilkan rata-rata dengan dua angka di belakang koma menggunakan <code>fixed</code> dan <code>setprecision(2)</code>.</li></ol>\n<h3>4. Output (hasil yang harus ditampilkan)</h3><p>Tampilkan semua informasi berikut. <b>Nama label harus sama persis</b> agar hasil dapat diperiksa otomatis.</p><pre class=\"brief-code\">Jumlah Siswa: [jumlah siswa]\nJumlah Lulus: [nilai >= 75]\nJumlah Sangat Baik: [nilai >= 90]\nRata-rata Nilai: [rata-rata, dua angka desimal]\nNilai Tertinggi: [nilai terbesar]\nNilai Terendah: [nilai terkecil]</pre>\n<h3>5. Contoh input dan output</h3><p><b>Contoh input</b></p><pre class=\"brief-code\">4\n80\n70\n90\n60</pre><p><b>Contoh output</b></p><pre class=\"brief-code\">Jumlah Siswa: 4\nJumlah Lulus: 2\nJumlah Sangat Baik: 1\nRata-rata Nilai: 75.00\nNilai Tertinggi: 90\nNilai Terendah: 60</pre>\n</div>\n<div class=\"callout\"><b>Petunjuk:</b> Jumlah siswa tidak selalu lima. Gunakan hanya indeks array sesuai jumlah siswa yang dimasukkan. Nilai 75 dihitung lulus dan nilai 90 dihitung sangat baik. Semua data yang diberikan pada pengujian berada dalam rentang yang valid. Gunakan <code>cin</code> untuk membaca input dan <code>cout</code> untuk menampilkan hasil.</div>","rubric":"<h3>Rubrik penilaian · 100 poin</h3><div class=\"rubric-list\"><div><span>Membaca jumlah siswa dan nilai</span><b>10</b></div><div><span>Membuat dan menggunakan array</span><b>20</b></div><div><span>Menggunakan dua perulangan for dengan benar</span><b>20</b></div><div><span>Menghitung jumlah lulus dan sangat baik</span><b>15</b></div><div><span>Menghitung rata-rata, tertinggi, dan terendah</span><b>25</b></div><div><span>Format output benar</span><b>10</b></div></div>","materials":"<h3>Materi yang dilatih</h3><ul><li>Array satu dimensi.</li><li>Perulangan <code>for</code>.</li><li>Variabel akumulator dan penghitung.</li><li>Percabangan <code>if</code>.</li><li>Mencari nilai minimum dan maksimum.</li><li>Tipe data <code>double</code> dan <code>iomanip</code>.</li></ul>","tests":[{"name":"Empat siswa","input":"4\n80\n70\n90\n60","hidden":false,"checks":[["Jumlah Siswa",4],["Jumlah Lulus",2],["Jumlah Sangat Baik",1],["Rata-rata Nilai",75],["Nilai Tertinggi",90],["Nilai Terendah",60]]},{"name":"Lima siswa dengan nilai bervariasi","input":"5\n100\n75\n74\n88\n63","hidden":true,"checks":[["Jumlah Siswa",5],["Jumlah Lulus",3],["Jumlah Sangat Baik",1],["Rata-rata Nilai",80],["Nilai Tertinggi",100],["Nilai Terendah",63]]},{"name":"Semua nilai di bawah batas lulus","input":"3\n50\n50\n74","hidden":true,"checks":[["Jumlah Siswa",3],["Jumlah Lulus",0],["Jumlah Sangat Baik",0],["Rata-rata Nilai",58],["Nilai Tertinggi",74],["Nilai Terendah",50]]}]},{"id":"hard-kasir-multi-pelanggan-v2","title":"Sistem Kasir Multi-Pelanggan","subtitle":"Kelola hingga lima transaksi dengan array, fungsi, perulangan, diskon bertingkat, dan biaya QRIS.","category":"FUNGSI, ARRAY & PERULANGAN","difficulty":"HARD","brief":"<p class=\"problem-description\">Sebuah toko ingin mencatat transaksi beberapa pelanggan dalam satu kali program berjalan. Setiap pelanggan dapat membeli jenis barang, jumlah, status member, dan metode pembayaran yang berbeda. Buat program kasir yang menghitung setiap transaksi dan ringkasan seluruh pelanggan.</p>\n<div class=\"section-block\">\n<h3>1. Tujuan tantangan</h3><p>Buat program C++ dalam satu file <code>main.cpp</code> untuk menyelesaikan permasalahan berikut.</p>\n<h3>2. Input (data yang dimasukkan)</h3><ol><li>Jumlah pelanggan yang akan dilayani (1 sampai 5).</li><li>Untuk setiap pelanggan, masukkan empat data dengan urutan berikut:</li><li>Kode barang: 1 = Buku (Rp12.000), 2 = Pulpen (Rp5.000), 3 = Buku Tulis (Rp8.000), 4 = Pensil (Rp3.000).</li><li>Jumlah barang yang dibeli (1 sampai 20).</li><li>Status member: 1 = Member, 0 = Bukan Member.</li><li>Metode pembayaran: 1 = Tunai, 2 = QRIS.</li></ol>\n<h3>3. Proses (yang harus dikerjakan program)</h3><ol><li>Gunakan array sejajar berkapasitas 5 untuk menyimpan data dan hasil setiap pelanggan. Minimal simpan jumlah barang, subtotal, diskon, biaya admin, dan total bayar.</li><li>Gunakan fungsi <code>hitungDiskon(int subtotal, int member)</code> untuk menghitung diskon. Aturannya: Member mendapat diskon 15% jika subtotal ≥ Rp100.000, 10% jika ≥ Rp50.000, dan 0% jika kurang dari Rp50.000. Bukan Member mendapat diskon 10% jika subtotal ≥ Rp150.000, 5% jika ≥ Rp75.000, dan 0% jika kurang dari Rp75.000.</li><li>Gunakan fungsi <code>hitungAdmin(int setelahDiskon, int metodeBayar)</code>. Jika metode pembayaran QRIS (kode 2), biaya admin adalah 1% dari nilai setelah diskon. Jika tunai (kode 1), biaya admin 0.</li><li>Gunakan <code>switch-case</code> untuk menentukan harga barang. Hitung Subtotal setiap pelanggan = Harga Satuan × Jumlah Barang.</li><li>Gunakan perulangan <code>for</code> untuk memproses seluruh pelanggan dan menyimpan hasil perhitungan ke array.</li><li>Setelah semua transaksi selesai, gunakan perulangan untuk menghitung total barang, total subtotal, total diskon, total admin, total pendapatan, dan transaksi dengan total bayar paling besar.</li><li>Jangan hanya menghitung transaksi pertama. Semua transaksi harus ikut masuk dalam ringkasan.</li></ol>\n<h3>4. Output (hasil yang harus ditampilkan)</h3><p>Tampilkan semua informasi berikut. <b>Nama label harus sama persis</b> agar hasil dapat diperiksa otomatis.</p><pre class=\"brief-code\">Jumlah Pelanggan: [jumlah pelanggan]\nTotal Barang: [jumlah seluruh barang]\nTotal Subtotal: [jumlah semua subtotal]\nTotal Diskon: [jumlah semua diskon]\nTotal Admin: [jumlah semua biaya admin]\nTotal Pendapatan: [jumlah seluruh total bayar]\nTransaksi Terbesar: [total bayar terbesar dari satu pelanggan]</pre>\n<h3>5. Contoh input dan output</h3><p><b>Contoh input</b></p><pre class=\"brief-code\">3\n1\n5\n1\n1\n2\n4\n0\n2\n3\n3\n0\n1</pre><p><b>Contoh output</b></p><pre class=\"brief-code\">Jumlah Pelanggan: 3\nTotal Barang: 12\nTotal Subtotal: 104000\nTotal Diskon: 6000\nTotal Admin: 200\nTotal Pendapatan: 98200\nTransaksi Terbesar: 54000</pre>\n</div>\n<div class=\"callout\"><b>Petunjuk:</b> Gunakan dua fungsi yang diminta dan array sejajar, bukan hanya variabel untuk satu pelanggan. Semua hasil uang berupa bilangan bulat rupiah. Input diberikan berurutan: jumlah pelanggan, lalu data setiap pelanggan. Semua data yang diberikan pada pengujian berada dalam rentang yang valid. Gunakan <code>cin</code> untuk membaca input dan <code>cout</code> untuk menampilkan hasil.</div>","rubric":"<h3>Rubrik penilaian · 100 poin</h3><div class=\"rubric-list\"><div><span>Membaca seluruh data pelanggan</span><b>10</b></div><div><span>Menggunakan array sejajar kapasitas lima</span><b>15</b></div><div><span>Membuat dan menggunakan dua fungsi</span><b>20</b></div><div><span>Menentukan harga dengan switch-case</span><b>10</b></div><div><span>Menghitung diskon dan admin dengan benar</span><b>20</b></div><div><span>Menggunakan perulangan untuk semua transaksi dan rekap</span><b>15</b></div><div><span>Menghasilkan ringkasan dengan benar</span><b>10</b></div></div>","materials":"<h3>Materi yang dilatih</h3><ul><li>Fungsi dengan parameter dan nilai kembalian.</li><li>Array satu dimensi dan array sejajar.</li><li>Perulangan <code>for</code>.</li><li><code>switch-case</code> dan <code>if-else</code> bertingkat.</li><li>Variabel akumulator untuk laporan.</li><li>Operasi aritmatika dan persentase.</li></ul>","tests":[{"name":"Tiga pelanggan dengan metode berbeda","input":"3\n1\n5\n1\n1\n2\n4\n0\n2\n3\n3\n0\n1","hidden":false,"checks":[["Jumlah Pelanggan",3],["Total Barang",12],["Total Subtotal",104000],["Total Diskon",6000],["Total Admin",200],["Total Pendapatan",98200],["Transaksi Terbesar",54000]]},{"name":"Empat pelanggan dengan diskon bertingkat","input":"4\n1\n10\n0\n2\n2\n10\n1\n1\n4\n10\n0\n1\n3\n5\n1\n2","hidden":true,"checks":[["Jumlah Pelanggan",4],["Total Barang",35],["Total Subtotal",240000],["Total Diskon",11000],["Total Admin",1540],["Total Pendapatan",230540],["Transaksi Terbesar",115140]]},{"name":"Dua pelanggan dan batas diskon member","input":"2\n4\n5\n1\n2\n2\n10\n1\n1","hidden":true,"checks":[["Jumlah Pelanggan",2],["Total Barang",15],["Total Subtotal",65000],["Total Diskon",5000],["Total Admin",150],["Total Pendapatan",60150],["Transaksi Terbesar",45000]]}]}];

configureStudentStorage(localStorage.getItem(NAME_KEY) || '');
migrateLegacyStudentStorage();
let changingParticipant = false;

let currentTask = 0, activeDraftTaskId = null, activeEditorFile = 'main.cpp', suppressEditorChange = false, editor, editorCompartment, timerInterval = null, compileBusy = false;
let compileWorker = null, runtimeWorker = null, cancelActive = null;
let sessionStarted = Boolean(Number(localStorage.getItem(START_KEY)));
let sessionFinished = localStorage.getItem(FINISHED_KEY) === '1';
// Do not resume an old/manual session before the scheduled opening time.
if (!isSessionAvailable()) {
  sessionStarted = false;
  sessionFinished = false;
  localStorage.removeItem(START_KEY);
  localStorage.setItem(FINISHED_KEY, '0');
}
// Migrate an older paused session once, then discard its break-mode state.
try {
  const legacyBreak = JSON.parse(localStorage.getItem('cppMissionLab_breakState_v3') || 'null');
  if (legacyBreak?.active && Number.isFinite(Number(legacyBreak.pausedRemaining))) {
    const pausedRemaining = Math.max(0, Math.min(SESSION_SECONDS, Number(legacyBreak.pausedRemaining)));
    const elapsedBeforeBreak = SESSION_SECONDS - pausedRemaining;
    localStorage.setItem(START_KEY, String(Date.now() - elapsedBeforeBreak * 1000));
  }
} catch (error) { console.warn('Legacy session migration skipped:', error); }
localStorage.removeItem('cppMissionLab_breakState_v3');
let lastSubmission = null, compiledSource = '', compiledModule = null;
let autoSubmissionInFlight = false;
let progress = loadStudentProgress();

function toast(message,type='good') { const node=document.createElement('div');node.className=`toast ${type}`;node.textContent=message;$('#toastRegion').append(node);setTimeout(()=>node.remove(),3600); }
function escapeHTML(value) { return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function saveProgress() { localStorage.setItem(PROGRESS_KEY,JSON.stringify(progress));renderProgress(); }
function renderTaskList() {
  $('#challengeCount').textContent = String(tasks.length).padStart(2, '0');
  $('#challengeList').innerHTML = tasks.map((task, index) => {
    const solved = (progress.solved || []).includes(task.id);
    return '<button class="challenge-item" data-task="' + index + '">' +
      '<span class="challenge-number">' + String(index + 1).padStart(2, '0') + '</span>' +
      '<span class="challenge-copy"><b class="challenge-name">' + escapeHTML(task.title) + '</b><small>' + escapeHTML(task.difficulty) + ' · ' + escapeHTML(task.category) + '</small></span>' +
      '<span class="challenge-check" id="done' + index + '" aria-label="' + (solved ? 'Selesai' : 'Belum selesai') + '">' + icon(solved ? 'checkCircle' : 'circle', 14, solved ? 'is-done' : 'is-pending') + '</span>' +
      '</button>';
  }).join('');
}
function renderProgress() {
  const validIds = tasks.map(task => task.id);
  progress.solved = (progress.solved || []).filter(id => validIds.includes(id));
  const done = progress.solved.length;
  const percent = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  $('#solvedCount').textContent = done;
  $('#challengeTotal').textContent = tasks.length;
  $('#xpTotal').textContent = done * 500;
  $('#progressPercent').textContent = percent + '%';
  $('#progressBar').style.width = percent + '%';
  tasks.forEach((task, index) => {
    const el = document.getElementById('done' + index);
    if (!el) return;
    const solved = progress.solved.includes(task.id);
    el.innerHTML = icon(solved ? 'checkCircle' : 'circle', 14, solved ? 'is-done' : 'is-pending');
    el.setAttribute('aria-label', solved ? 'Selesai' : 'Belum selesai');
  });
}
function getCode() { return editor.state.doc.toString(); }
function setCode(value) {
  const previous=suppressEditorChange;
  suppressEditorChange=true;
  editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:String(value??'')}});
  suppressEditorChange=previous;
}
function getStoredDraft(taskId) {
  try {
    const standaloneDraft=localStorage.getItem(DRAFT_PREFIX+taskId);
    if(standaloneDraft!==null)return standaloneDraft;
  } catch(error) {
    console.warn('Standalone draft lookup failed:',error);
  }
  const legacyDraft=progress.drafts?.[taskId];
  return typeof legacyDraft==='string'?legacyDraft:null;
}
function projectDraftKey(taskId,fileName) {
  return PROJECT_DRAFT_PREFIX+taskId+'_'+encodeURIComponent(fileName);
}
function getTaskFiles(task=tasks[currentTask]) {
  return Array.isArray(task?.projectFiles)?task.projectFiles:[];
}
function getFileStarter(task,fileName) {
  if(fileName==='main.cpp')return task?.mainStarterCode||starterCode;
  return getTaskFiles(task).find(file=>file.name===fileName)?.starterCode||'';
}
function getStoredFileDraft(task,fileName) {
  try {
    const value=localStorage.getItem(projectDraftKey(task.id,fileName));
    if(value!==null)return value;
  } catch(error) {
    console.warn('Project file draft lookup failed:',error);
  }
  if(fileName==='main.cpp') {
    const legacy=getStoredDraft(task.id);
    if(legacy!==null)return legacy;
  }
  return getFileStarter(task,fileName);
}
function getProjectFilesSnapshot(task=tasks[currentTask]) {
  const files={'main.cpp':task.id===activeDraftTaskId&&activeEditorFile==='main.cpp'&&editor?getCode():getStoredFileDraft(task,'main.cpp')};
  getTaskFiles(task).forEach(file=>{
    files[file.name]=task.id===activeDraftTaskId&&activeEditorFile===file.name&&editor?getCode():getStoredFileDraft(task,file.name);
  });
  return files;
}
function serializeProjectFiles(files) {
  return Object.entries(files||{}).map(([name,source])=>'// ===== FILE: '+name+' ====='+String.fromCharCode(10)+source).join(String.fromCharCode(10,10));
}
function getCompilerExtraFiles(files) {
  return Object.fromEntries(Object.entries(files||{}).filter(([name])=>name!=='main.cpp'));
}
function getProjectCodeSnapshot(task=tasks[currentTask]) {
  return serializeProjectFiles(getProjectFilesSnapshot(task));
}
function renderEditorFileTabs(task=tasks[currentTask]) {
  const container=$('#editorFileTabs');
  if(!container)return;
  const names=['main.cpp',...getTaskFiles(task).map(file=>file.name)];
  container.innerHTML=names.map(name=>'<button type="button" class="file-tab editor-file-tab '+(activeEditorFile===name?'active':'')+'" data-editor-file="'+escapeHTML(name)+'" title="Buka '+escapeHTML(name)+'"><span class="file-dot"></span><span>'+escapeHTML(name)+'</span></button>').join('');
}
function switchEditorFile(fileName) {
  const task=tasks[currentTask];
  const allowed=['main.cpp',...getTaskFiles(task).map(file=>file.name)];
  if(!allowed.includes(fileName)||fileName===activeEditorFile)return;
  if(compileBusy){toast('Tunggu proses kompilasi selesai sebelum berpindah file.','bad');return;}
  saveDraft();
  const nextCode=getStoredFileDraft(task,fileName);
  activeEditorFile=fileName;
  setCode(nextCode);
  renderEditorFileTabs(task);
  updateCursorInfo();
}
function resetTaskProject() {
  const task=tasks[currentTask];
  try {
    localStorage.removeItem(DRAFT_PREFIX+task.id);
    localStorage.removeItem(projectDraftKey(task.id,'main.cpp'));
    getTaskFiles(task).forEach(file=>localStorage.removeItem(projectDraftKey(task.id,file.name)));
    if(progress.drafts)delete progress.drafts[task.id];
    removeCachedSubmissionResult(task.id);
    localStorage.setItem(PROGRESS_KEY,JSON.stringify(progress));
  } catch(error) {
    console.warn('Could not clear project drafts:',error);
  }
  activeEditorFile='main.cpp';
  setCode(getFileStarter(task,'main.cpp'));
  renderEditorFileTabs(task);
  saveDraft();
  lastSubmission=null;
  $('#submitBtn').disabled=true;
  $('#scorePreview').textContent='Kode berubah · Jalankan Check Tests kembali.';
}
function saveDraft() {
  if(!editor||!tasks[currentTask]||!activeDraftTaskId)return false;
  const taskId=activeDraftTaskId,fileName=activeEditorFile,code=getCode();
  let saved=false;
  try {
    localStorage.setItem(projectDraftKey(taskId,fileName),code);
    saved=true;
    if(fileName==='main.cpp') {
      localStorage.setItem(DRAFT_PREFIX+taskId,code);
      progress.drafts=progress.drafts||{};
      progress.drafts[taskId]=code;
      localStorage.setItem(PROGRESS_KEY,JSON.stringify(progress));
    }
  } catch(error) {
    console.error('Could not save project file draft:',error);
  }
  const status=$('#editorStatus');
  if(status)status.textContent=saved?'Draft '+fileName+' tersimpan otomatis':'Draft gagal disimpan';
  if(lastSubmission&&lastSubmission.code!==getProjectCodeSnapshot()) {
    lastSubmission=null;
    $('#submitBtn').disabled=true;
    $('#scorePreview').textContent='Kode berubah · Jalankan Check Tests kembali.';
  }
  updateCursorInfo();
  return saved;
}
function updateCursorInfo() { if(!editor?.state)return;const pos=editor.state.selection.main.head;const line=editor.state.doc.lineAt(pos);$('#lineCount').textContent=line.number;$('#columnCount').textContent=pos-line.from+1; }

function getPublicStandardTest(task) {
  return task.tests.find(test => !test.hidden) || task.tests[0] || { input: '', checks: [] };
}
function fitStandardInput() {
  const input = $('#stdinInput');
  if (!input) return;
  input.style.height = 'auto';
  input.style.overflowY = 'hidden';
  input.style.height = Math.max(132, input.scrollHeight + 2) + 'px';
}
function renderStandardIO(task) {
  const inputKey = STDIN_PREFIX + task.id;
  const savedInput = localStorage.getItem(inputKey);
  if ($('#stdinInput')) $('#stdinInput').value = savedInput !== null ? savedInput : '';
  fitStandardInput();
}
function restoreStandardInput() {
  const task = tasks[currentTask];
  const test = getPublicStandardTest(task);
  $('#stdinInput').value = test.input || '';
  fitStandardInput();
  localStorage.setItem(STDIN_PREFIX + task.id, $('#stdinInput').value);
  toast('Input standar untuk ' + task.title + ' dipulihkan.');
}
function renderTask(index) {
  if(compileBusy){toast('Tunggu proses kompilasi selesai sebelum berpindah tugas.','bad');return;}
  // Save only after a task has actually been loaded. On first page load,
  // editor still contains starterCode and must not overwrite the saved draft.
  if(activeDraftTaskId) saveDraft();
  currentTask=index;
  const task=tasks[index];
  activeDraftTaskId=task.id;
  document.querySelectorAll('.challenge-item').forEach((b,i)=>b.classList.toggle('active',i===index));
  $('#problemNumber').textContent=String(index+1).padStart(2,'0');$('#problemStage').textContent=task.category;$('#problemTitle').textContent=task.title;$('#problemSubtitle').textContent=task.subtitle;$('#problemDifficulty').textContent=task.difficulty;$('#problemDifficulty').className='difficulty '+task.difficulty.toLowerCase();
  $('#descriptionTab').innerHTML=task.brief;$('#rubricTab').innerHTML=task.rubric;$('#materialsTab').innerHTML=task.materials;
  document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab==='description'));['description','rubric','materials'].forEach(t=>$(`#${t}Tab`).classList.toggle('hidden',t!=='description'));
  activeEditorFile='main.cpp';renderEditorFileTabs(task);setCode(getStoredFileDraft(task,'main.cpp'));renderStandardIO(task);$('#testResultCount').textContent='—';$('#runDuration').textContent='';$('#scorePreview').textContent='Jalankan Check Tests sebelum submit.';$('#submitBtn').disabled=true;lastSubmission=null;compiledSource='';compiledModule=null;
  $('#terminalOutput').textContent = '';
  $('#terminalOutput').className = 'console-output';
  $('#terminalStatus').textContent = 'Terminal siap';
  $('#testsView').innerHTML=`<div class="empty-console"><span class="terminal-glyph">${icon('checkCircle',18)}</span><div><strong>Belum ada hasil test</strong><p>Tekan Check Tests untuk menjalankan tiga skenario pengujian.</p></div></div>`;
  lastSubmission = restoreSubmissionResult(task, getProjectFilesSnapshot(task), localStorage.getItem(NAME_KEY) || '');
  if (lastSubmission) {
    renderTests(lastSubmission.rows, lastSubmission.total);
    $('#scorePreview').textContent = lastSubmission.passed + '/' + lastSubmission.total + ' test lolos · Nilai ' + lastSubmission.score + '/100 · Hasil dipulihkan';
  }
  showConsole(lastSubmission ? 'tests' : 'input');updateSessionLock();
}
function showConsole(name) { ['input','output','tests'].forEach(k=>{$(`#${k}View`).classList.toggle('hidden',k!==name);document.querySelector(`[data-console-tab="${k}"]`).classList.toggle('active',k===name);}); }
function getPenaltySeconds() {
  const value = Number(localStorage.getItem(PENALTY_KEY) || 0);
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
function getViolationCount() {
  const value = Number(localStorage.getItem(VIOLATION_COUNT_KEY) || 0);
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
function getViolationLog() {
  try {
    const rows = JSON.parse(localStorage.getItem(VIOLATION_LOG_KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}
function elapsedSessionSeconds() {
  const startedAt = Number(localStorage.getItem(START_KEY));
  return startedAt > 0 ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0;
}
function formatDurationForSheet(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = String(Math.floor(safe / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
  const seconds = String(safe % 60).padStart(2, '0');
  return hours + ':' + minutes + ':' + seconds;
}
function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = String(Math.floor(safe / 60)).padStart(2, '0');
  const seconds = String(safe % 60).padStart(2, '0');
  return minutes + ':' + seconds;
}
function renderPenalty() {
  const total = getPenaltySeconds();
  const chip = $('#penaltyChip');
  if (!chip) return;
  chip.hidden = total <= 0;
  $('#penaltyDisplay').textContent = '−' + formatClock(total);
  chip.title = 'Total pengurangan waktu: ' + formatClock(total);
}
function baseRemaining() {
  if (sessionFinished) return 0;
  const startedAt = Number(localStorage.getItem(START_KEY));
  const elapsed = startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0;
  return Math.max(0, SESSION_SECONDS - elapsed - getPenaltySeconds());
}
function remainingSeconds() { return baseRemaining(); }
function updateOpeningGateUI() {
  const available = isSessionAvailable();
  const timerLabel = document.querySelector('.timer-label');
  const startButton = $('#startSessionSubmit');
  const startLabel = $('#startSessionSubmitLabel');

  if (timerLabel) timerLabel.textContent = available ? 'SISA WAKTU' : 'DIBUKA WIB';

  if (!available) {
    $('#timerDisplay').textContent = '09:00';
    $('#timerDisplay').style.color = '';
    if (startButton) startButton.disabled = true;
    if (startLabel) startLabel.textContent = 'Dibuka pukul 09.00 WIB';
    if (!sessionStarted && !sessionFinished) {
      $('#startSessionTitle').textContent = 'Tantangan belum dibuka';
      $('#startSessionDescription').textContent = 'Mission Labs dapat mulai dikerjakan pada ' + SESSION_OPENS_AT_LABEL + '. Durasi pengerjaan adalah ' + SESSION_MINUTES + ' menit sejak sesi dimulai.';
      $('#sessionLockTitle').textContent = 'Tantangan belum dibuka';
      $('#sessionLockMessage').textContent = 'Editor dan tantangan akan terbuka pada ' + SESSION_OPENS_AT_LABEL + '.';
    }
    return;
  }

  if (startButton) startButton.disabled = false;
  if (!sessionStarted && !sessionFinished) {
    if (startLabel) startLabel.textContent = changingParticipant ? 'Mulai Sesi Baru' : 'Mulai Sesi';
    $('#startSessionTitle').textContent = changingParticipant ? 'Siapa peserta berikutnya?' : 'Siap memulai tantangan?';
    $('#startSessionDescription').textContent = changingParticipant
      ? 'Masukkan nama peserta berikutnya. Draft, progres, dan input setiap peserta disimpan terpisah.'
      : 'Masukkan nama lengkap sebelum memulai latihan. Timer ' + SESSION_MINUTES + ' menit akan langsung berjalan setelah kamu menekan tombol mulai.';
    $('#sessionLockTitle').textContent = 'Sesi belum dimulai';
    $('#sessionLockMessage').textContent = 'Isi nama lengkap pada layar pembuka untuk memulai sesi pengerjaan.';
    $('#timerDisplay').textContent = formatClock(SESSION_SECONDS);
    $('#timerDisplay').style.color = '';
  }
}
function updateTimer() {
  if (!isSessionAvailable()) {
    updateOpeningGateUI();
    renderPenalty();
    return;
  }
  updateOpeningGateUI();
  const seconds = remainingSeconds();
  $('#timerDisplay').textContent = formatClock(seconds);
  $('#timerDisplay').style.color = seconds === 0 ? '#ff8997' : '';
  renderPenalty();
  if (sessionStarted && seconds <= 0) {
    finishSession(true, 'Waktu latihan ' + SESSION_MINUTES + ' menit telah habis. Jawaban terakhir sedang dikirim otomatis.');
  }
}
function recordViolation(reason) {
  if (!sessionStarted || sessionFinished) return false;
  const before = remainingSeconds();
  if (before <= 0) { finishSession(true); return false; }

  const penaltyMinutes = Math.max(0, Number(RULES.penaltyMinutes) || 0);
  const penaltySeconds = Math.round(penaltyMinutes * 60);
  const totalPenalty = getPenaltySeconds() + penaltySeconds;
  const event = {
    reason: String(reason || 'Pelanggaran aturan').slice(0, 250),
    occurredAt: new Date().toISOString(),
    penaltyMinutes: penaltyMinutes
  };
  const log = getViolationLog();
  log.push(event);
  localStorage.setItem(VIOLATION_COUNT_KEY, String(getViolationCount() + 1));
  localStorage.setItem(VIOLATION_LOG_KEY, JSON.stringify(log.slice(-200)));
  localStorage.setItem(PENALTY_KEY, String(totalPenalty));

  renderPenalty();
  updateTimer();
  const after = remainingSeconds();
  const penaltyLabel = formatClock(penaltySeconds);
  const message = 'Pelanggaran terdeteksi: ' + event.reason + '. Waktu dikurangi ' + penaltyLabel + '. Sisa waktu: ' + formatClock(after) + '.';
  showWarning('Pelanggaran Aturan', message);
  toast('Pelanggaran #' + getViolationCount() + ' dicatat · −' + penaltyLabel + ' · Sisa waktu ' + formatClock(after), 'bad');
  return true;
}
function finishSession(notify=true, reason='Waktu pengerjaan habis. Semua tantangan dikunci.') {
  if (sessionFinished) return;
  closeInteractiveInputQueue();
  sessionFinished = true;
  localStorage.setItem(FINISHED_KEY, '1');
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  if (compileWorker) compileWorker.terminate();
  if (runtimeWorker) runtimeWorker.terminate();
  if (cancelActive) cancelActive(new Error(reason));
  updateSessionLock();
  if (notify) toast(reason, 'bad');
  autoSubmitTimedOutTask();
}
function startSession() {
  if (!isSessionAvailable()) {
    updateTimer();
    toast('Tantangan baru dapat dimulai pada ' + SESSION_OPENS_AT_LABEL + '.', 'bad');
    return false;
  }
  if (sessionStarted && !sessionFinished) return false;
  localStorage.setItem(PENALTY_KEY, '0');
  localStorage.setItem(VIOLATION_COUNT_KEY, '0');
  localStorage.setItem(VIOLATION_LOG_KEY, '[]');
  localStorage.setItem(FINISHED_KEY, '0');
  localStorage.setItem(START_KEY, String(Date.now()));
  sessionStarted = true;
  sessionFinished = false;
  lastSubmission = null;
  renderPenalty();
  updateSessionLock();
  toast('Sesi latihan dimulai. Waktu ' + SESSION_SECONDS / 60 + ' menit berjalan.');
  updateTimer();
  if (!timerInterval) timerInterval = setInterval(updateTimer, 1000);
  return true;
}
function openStartSessionModal(forceNewParticipant=false) {
  const modal=$('#startSessionModal');
  if(!modal) return;
  const savedName=localStorage.getItem(NAME_KEY)||'';
  $('#startStudentName').value=forceNewParticipant?'':savedName;
  $('#startSessionTitle').textContent=forceNewParticipant?'Siapa peserta berikutnya?':'Siap memulai tantangan?';
  $('#startSessionDescription').textContent=forceNewParticipant
    ? 'Masukkan nama peserta berikutnya. Draft, progres, dan input setiap peserta disimpan terpisah.'
    : 'Masukkan nama lengkap sebelum memulai latihan. Timer ' + SESSION_MINUTES + ' menit akan langsung berjalan setelah kamu menekan tombol mulai.';
  $('#startSessionSubmitLabel').textContent=forceNewParticipant?'Mulai Sesi Baru':'Mulai Sesi';
  const needsName=!savedName.trim();
  if(!forceNewParticipant && sessionStarted && !needsName) {
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden','true');
    return;
  }
  $('#startSessionError').hidden=true;
  $('#startStudentName').removeAttribute('aria-invalid');
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  updateOpeningGateUI();
  $('#startStudentName').focus();
}
function activateStudent(name) {
  const previousName=localStorage.getItem(NAME_KEY)||'';
  const previousScope=activeStudentScope;
  const nextScope=getStudentStorageScope(name);

  if(activeDraftTaskId) saveDraft();
  if(sessionStarted && !sessionFinished) localStorage.setItem(FINISHED_KEY,'1');
  if(timerInterval) { clearInterval(timerInterval); timerInterval=null; }
  if(!previousName && previousScope!==nextScope) transferStudentStorage(previousScope,nextScope);

  activeDraftTaskId=null;
  localStorage.setItem(NAME_KEY,name);
  configureStudentStorage(name);
  sessionStarted=false;
  sessionFinished=false;
  localStorage.removeItem(START_KEY);
  localStorage.setItem(FINISHED_KEY,'0');
  localStorage.setItem(PENALTY_KEY,'0');
  localStorage.setItem(VIOLATION_COUNT_KEY,'0');
  localStorage.setItem(VIOLATION_LOG_KEY,'[]');
  progress=loadStudentProgress();
  lastSubmission=null;
  $('#studentName').value=name;
  renderTaskList();
  renderProgress();
  renderTask(currentTask);
}
function changeParticipant() {
  if(compileBusy || autoSubmissionInFlight || activityFlushInFlight) {
    toast('Selesaikan proses kompilasi atau pengiriman yang sedang berjalan sebelum mengganti peserta.','bad');
    return;
  }
  if(!confirm('Ganti peserta sekarang? Sesi saat ini akan dihentikan tanpa submit otomatis. Kode dan progres tetap tersimpan atas nama peserta masing-masing.')) return;
  if(activeDraftTaskId) saveDraft();
  if(sessionStarted && !sessionFinished) localStorage.setItem(FINISHED_KEY,'1');
  if(timerInterval) { clearInterval(timerInterval); timerInterval=null; }
  sessionStarted=false;
  sessionFinished=false;
  lastSubmission=null;
  changingParticipant=true;
  updateSessionLock();
  openStartSessionModal(true);
}
function submitStartSession(event) {
  event.preventDefault();
  if (!isSessionAvailable()) {
    updateTimer();
    toast('Mission Labs baru dibuka pada ' + SESSION_OPENS_AT_LABEL + '.', 'bad');
    return;
  }
  const name=$('#startStudentName').value.trim();
  if(!name) {
    $('#startSessionError').hidden=false;
    $('#startStudentName').setAttribute('aria-invalid','true');
    $('#startStudentName').focus();
    return;
  }
  $('#startSessionError').hidden=true;
  $('#startStudentName').removeAttribute('aria-invalid');
  const nextScope=getStudentStorageScope(name);
  if(changingParticipant || nextScope!==activeStudentScope) activateStudent(name);
  else {
    localStorage.setItem(NAME_KEY,name);
    $('#studentName').value=name;
  }
  changingParticipant=false;
  $('#startSessionModal').classList.add('hidden');
  $('#startSessionModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
  if(!sessionStarted) startSession();
  else toast('Nama siswa tersimpan. Sesi yang sedang berjalan dilanjutkan.');
}

function updateSessionLock() {
  const preOpen = !isSessionAvailable();
  const preStart = !sessionStarted && !sessionFinished;
  const finished = sessionFinished;
  const locked = preOpen || preStart || finished;
  editor.dispatch({effects:editorCompartment.reconfigure(EditorView.editable.of(!locked))});
  ['runBtn','checkTestsBtn','submitBtn','resetCodeBtn','stdinInput','studentName'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = locked || (id === 'submitBtn' && !lastSubmission);
  });
  document.querySelectorAll('.challenge-item').forEach(el => el.disabled = locked);
  $('#sessionLockOverlay').classList.toggle('hidden', !locked);
  $('#sessionLockTitle').textContent = finished ? 'Waktu pengerjaan habis' : preOpen ? 'Tantangan belum dibuka' : 'Sesi belum dimulai';
  $('#sessionLockMessage').textContent = finished
    ? 'Waktu pengerjaan telah habis. Editor, input, pengujian, dan pengiriman dikunci.'
    : preOpen
      ? 'Editor dan tantangan akan terbuka pada ' + SESSION_OPENS_AT_LABEL + '.'
      : 'Isi nama lengkap pada layar pembuka untuk memulai sesi pengerjaan.';
  $('#editorStatus').textContent = finished ? 'Sesi berakhir · Editor terkunci' : locked ? (preOpen ? 'Terkunci · Belum waktu buka' : 'Terkunci · Mulai sesi untuk coding') : 'Draft tersimpan';
  $('#editorHost').classList.toggle('session-locked', locked);
  const resetSessionButton = $('#resetSessionBtn');
  if (resetSessionButton) resetSessionButton.hidden = !sessionStarted && !sessionFinished;
  const changeStudentButton = $('#changeStudentBtn');
  if (changeStudentButton) changeStudentButton.hidden = !sessionStarted && !sessionFinished;
  updateTimer();
}
function showOutput(text,kind='') {
  const terminal = $('#terminalOutput');
  if (terminal) {
    terminal.textContent = String(text || '');
    terminal.className = 'console-output ' + kind;
  } else {
    $('#outputView').innerHTML = `<pre class="console-output ${kind}">${escapeHTML(text)}</pre>`;
  }
  showConsole('output');
}
function showLoading(title,message,percent=15) { $('#loadingTitle').textContent=title;$('#loadingMessage').textContent=message;$('#loadingProgress').style.width=`${percent}%` ;$('#loadingOverlay').classList.remove('hidden'); }
function hideLoading() { $('#loadingOverlay').classList.add('hidden'); }
function createInteractiveInputQueue() {
  if (!INTERACTIVE_INPUT_SUPPORTED) return null;
  const buffer = new SharedArrayBuffer(16 + INTERACTIVE_INPUT_CAPACITY);
  interactiveInputHeader = new Int32Array(buffer, 0, 4);
  interactiveInputBytes = new Uint8Array(buffer, 16);
  interactiveInputClosed = false;
  interactiveInputHistory = '';
  return buffer;
}
function closeInteractiveInputQueue() {
  if (!interactiveInputHeader || interactiveInputClosed) return;
  interactiveInputClosed = true;
  Atomics.store(interactiveInputHeader, 2, 1);
  Atomics.notify(interactiveInputHeader, 0);
}
function clearInteractiveExecutionWatchdog() {
  if (interactiveExecutionWatchdog) clearTimeout(interactiveExecutionWatchdog);
  interactiveExecutionWatchdog = null;
}
function armInteractiveExecutionWatchdog() {
  clearInteractiveExecutionWatchdog();
  if (!interactiveProgramActive || interactiveWaitingForInput || interactiveInputClosed) return;
  interactiveExecutionWatchdog = setTimeout(() => {
    if (compileWorker && cancelActive) {
      cancelActive(new Error('TIME LIMIT EXCEEDED: program tidak meminta input atau menghasilkan output selama 5 detik. Periksa kemungkinan infinite loop.'));
    }
  }, 5000);
}
function appendTerminalOutput(text, stream = 'stdout') {
  const pre = $('#terminalOutput');
  if (!pre) return;
  const span = document.createElement('span');
  span.className = 'terminal-' + stream;
  span.textContent = String(text || '');
  pre.append(span);
  pre.scrollTop = pre.scrollHeight;
}
function setInteractiveTerminalState(active, waiting = false) {
  interactiveProgramActive = Boolean(active) && !interactiveInputClosed;
  interactiveWaitingForInput = Boolean(waiting) && interactiveProgramActive;
  const input = $('#terminalInput');
  const send = $('#sendTerminalInputBtn');
  const eof = $('#terminalEofBtn');
  const status = $('#terminalStatus');
  if (input) {
    input.disabled = !interactiveWaitingForInput;
    input.placeholder = interactiveWaitingForInput
      ? 'Program menunggu input… ketik lalu tekan Enter'
      : 'Input terkunci sampai program meminta data berikutnya';
  }
  if (send) send.disabled = !interactiveWaitingForInput;
  if (eof) eof.disabled = !interactiveProgramActive;
  if (status) {
    status.textContent = !INTERACTIVE_INPUT_SUPPORTED
      ? 'Mode terminal interaktif tidak tersedia'
      : !interactiveProgramActive ? 'Terminal siap'
      : interactiveWaitingForInput ? 'Program menunggu input'
      : 'Program berjalan';
  }
}
function enqueueInteractiveInput(line) {
  if (!interactiveInputHeader || !interactiveInputBytes ||
      !interactiveProgramActive || !interactiveWaitingForInput || interactiveInputClosed) return false;
  const bytes = new TextEncoder().encode(line);
  const write = Atomics.load(interactiveInputHeader, 0);
  const read = Atomics.load(interactiveInputHeader, 1);
  const used = write - read;
  if (used < 0 || used > INTERACTIVE_INPUT_CAPACITY ||
      bytes.length > INTERACTIVE_INPUT_CAPACITY - used) return false;
  for (let i = 0; i < bytes.length; i++) {
    interactiveInputBytes[(write + i) & (INTERACTIVE_INPUT_CAPACITY - 1)] = bytes[i];
  }
  Atomics.store(interactiveInputHeader, 0, write + bytes.length);
  Atomics.notify(interactiveInputHeader, 0);
  return true;
}
function sendInteractiveInput() {
  if (!interactiveProgramActive || !interactiveWaitingForInput || interactiveInputClosed) return;
  const input = $('#terminalInput');
  const line = input.value;
  if (!enqueueInteractiveInput(line + '\n')) {
    toast('Antrean input penuh. Tunggu program membaca input.', 'bad');
    return;
  }
  interactiveInputHistory += line + '\n';
  appendTerminalOutput(line + '\n', 'input');
  input.value = '';
  input.focus();
  if (interactiveWaitingForInput) {
    setInteractiveTerminalState(true, false);
    armInteractiveExecutionWatchdog();
  }
}
function closeInteractiveStdin() {
  if (!interactiveProgramActive || interactiveInputClosed) return;
  appendTerminalOutput('[EOF]\n', 'system');
  closeInteractiveInputQueue();
  setInteractiveTerminalState(false);
  $('#terminalStatus').textContent = 'STDIN ditutup';
}
function runCompilerWorker(source, options = {}) {
  const mode = options.mode === 'tests' ? 'tests' : 'run';
  const interactive = mode === 'run' && options.interactive === true && INTERACTIVE_INPUT_SUPPORTED;

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./compiler-worker.js?v=interactive-terminal-v3-20261105', import.meta.url), { type: 'module' });
    compileWorker = worker;
    let settled = false;
    let timeout = null;

    const cleanup = () => {
      if (timeout) clearTimeout(timeout);
      clearInteractiveExecutionWatchdog();
      if (interactive) {
        closeInteractiveInputQueue();
        setInteractiveTerminalState(false);
        interactiveInputHeader = null;
        interactiveInputBytes = null;
      }
      worker.terminate();
      if (compileWorker === worker) compileWorker = null;
      if (cancelActive === cancel) cancelActive = null;
    };
    const cancel = error => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error || 'Proses dibatalkan.')));
    };
    const finish = value => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const armTimeout = (milliseconds, message) => {
      if (timeout) clearTimeout(timeout);
      timeout = setTimeout(() => cancel(new Error(message)), milliseconds);
    };

    cancelActive = cancel;
    armTimeout(180000, 'Compiler timeout. Periksa koneksi internet lalu coba lagi.');

    worker.onmessage = event => {
      const data = event.data || {};

      if (data.type === 'status') {
        if (mode === 'run') {
          // Run Code stays non-modal; compiler status is shown in the terminal.
          hideLoading();
          $('#runDuration').textContent = 'Mengompilasi…';
          $('#terminalStatus').textContent = interactive
            ? 'Menyiapkan compiler C++20…'
            : 'Mode STDIN manual · menyiapkan compiler…';
        } else {
          // Check Tests retains its progress modal through compiler setup.
          showLoading('Menyiapkan compiler C++20...', data.message || 'Memuat Clang WebAssembly.', 25);
          $('#runDuration').textContent = 'Menyiapkan test…';
        }
        return;
      }

      if (data.type === 'compile-success') {
        if (interactive) {
          armTimeout(90000, 'Program dihentikan karena melewati batas 90 detik.');
          hideLoading();
          setInteractiveTerminalState(true, false);
          armInteractiveExecutionWatchdog();
          $('#terminalInput').focus();
        } else {
          armTimeout(5000, 'TIME LIMIT EXCEEDED: program berjalan lebih dari 5 detik. Periksa kemungkinan infinite loop.');
          if (mode === 'run') {
            hideLoading();
            $('#runDuration').textContent = 'Menjalankan mode STDIN manual…';
            $('#terminalStatus').textContent = 'Mode STDIN manual · input sudah disiapkan';
          }
        }
        return;
      }

      if (data.type === 'waiting-input') {
        if (interactive) {
          clearInteractiveExecutionWatchdog();
          setInteractiveTerminalState(true, true);
          hideLoading();
        }
        return;
      }

      if (data.type === 'input-consumed') {
        if (interactive) {
          // Lock the field after this read; it is enabled again only when
          // the next cin/getline call blocks in the worker.
          setInteractiveTerminalState(true, false);
          armInteractiveExecutionWatchdog();
        }
        return;
      }

      if (data.type === 'output') {
        if (interactive) {
          appendTerminalOutput(data.text || '', data.stream || 'stdout');
          if (!interactiveWaitingForInput) armInteractiveExecutionWatchdog();
        }
        return;
      }

      if (data.type === 'test-case-start') {
        armTimeout(5000, 'TIME LIMIT EXCEEDED: test case berjalan lebih dari 5 detik. Periksa kemungkinan infinite loop.');
        showLoading('Pengujian ' + (data.index + 1) + '/' + data.total, data.message || 'Menjalankan test case...', 35 + ((data.index + 1) / data.total) * 60);
        return;
      }

      if (data.type === 'result' && !data.ok) {
        const error = new Error(data.compileOutput || data.error || 'Kompilasi gagal. Compiler tidak menghasilkan modul WebAssembly.');
        error.code = data.compileOutput ? 'CPP_COMPILE_ERROR' : 'COMPILER_FAILURE';
        cancel(error);
        return;
      }

      if (data.type === 'stdin-result') {
        finish({
          stdout: data.stdout || '',
          stderr: data.stderr || '',
          runtimeError: data.runtimeError || '',
          compileOutput: data.compileOutput || ''
        });
        return;
      }

      if (data.type === 'mission-tests-result') {
        finish({
          tests: Array.isArray(data.tests) ? data.tests : [],
          compileOutput: data.compileOutput || ''
        });
      }
    };

    worker.onerror = event => {
      cancel(new Error(event.message || 'Compiler worker gagal dimuat. Periksa console browser untuk detail.'));
    };

    try {
      const sharedInput = interactive ? createInteractiveInputQueue() : null;
      worker.postMessage({
        source,
        extraFiles: options.extraFiles || {},
        runMode: mode === 'run' ? 'stdin' : 'tests',
        standard: 'c++20',
        stdin: options.stdin || '',
        sharedInput,
        testCases: (options.tests || []).map(test => ({
          label: test.name,
          input: test.input || '',
          hidden: !!test.hidden
        }))
      });
    } catch (error) {
      cancel(error);
    }
  });
}
function parseLabel(output,label) { const escaped=label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const match=output.match(new RegExp(`^\\s*${escaped}\\s*:\\s*(.*?)\\s*$`,'mi'));return match?match[1].trim():null; }
function compareValue(actual,expected) { if(actual===null)return false;if(typeof expected==='number'){const value=Number(actual.replace(/,/g,'.'));return Number.isFinite(value)&&Math.abs(value-expected)<=0.011;}return actual.trim().toLowerCase()===String(expected).trim().toLowerCase(); }
function renderTests(rows,total) {
  const passed=rows.filter(row=>row.ok).length;$('#testResultCount').textContent=`${passed}/${total}`;
  $('#testsView').innerHTML=`<div class="result-summary ${passed===total?'pass':'fail'}"><div class="result-score">${passed}/${total}</div><div><strong>${passed===total?'Semua test berhasil':'Masih ada test gagal'}</strong><br><small>SUBMISSION TEST · ${total} TEST CASE</small></div></div>`+rows.map((row,i)=>`<details class="test-detail" ${i===0?'open':''}><summary><span>${escapeHTML(row.hidden?'Hidden test':row.name)}</span><b class="${row.ok?'pass':'fail'} status-inline">${icon(row.ok?'check':'x',12)}<span>${row.ok?'PASS':'FAIL'}</span></b></summary>${row.hidden?'':`<div class="check-list">${row.checks.map(c=>`<div class="check-line"><span>${escapeHTML(c.label)}</span><span class="${c.ok?'pass':'fail'} status-inline">${icon(c.ok?'check':'x',12)}<span>${escapeHTML(c.actual??'Label tidak ditemukan')}</span></span></div>`).join('')}</div><pre class="test-output">${escapeHTML(row.output||'(Tidak ada output)')}</pre>`}</details>`).join('');return passed;
}
async function evaluateTaskSource(projectFiles,task) {
  const files=projectFiles&&typeof projectFiles==='object'&&projectFiles['main.cpp']!==undefined?projectFiles:{'main.cpp':String(projectFiles||'')};
  const source=files['main.cpp']||'';
  const extraFiles=getCompilerExtraFiles(files);
  const result=await runCompilerWorker(source,{mode:'tests',tests:task.tests,extraFiles});
  const rows=task.tests.map((test,index)=>{
    const execution=result.tests[index]||{};
    const checks=test.checks.map(([label,expected])=>{
      const actual=execution.runtimeError?'RUNTIME ERROR: '+execution.runtimeError:parseLabel(execution.stdout||'',label);
      return {label,expected,actual,ok:!execution.runtimeError&&compareValue(actual,expected)};
    });
    const outputParts=[];
    if(execution.stdout)outputParts.push(execution.stdout);
    if(execution.stderr)outputParts.push('[STDERR]\\n'+execution.stderr);
    if(execution.runtimeError)outputParts.push('[RUNTIME ERROR]\\n'+execution.runtimeError);
    return {name:test.name,input:test.input||'',hidden:!!test.hidden,ok:checks.every(check=>check.ok),checks,output:outputParts.join('\\n\\n')||'(Tidak ada output)'};
  });
  const total=task.tests.length,passed=rows.filter(row=>row.ok).length;
  return {task:task.title,code:serializeProjectFiles(files),files,rows,passed,total,score:total?Math.round(passed/total*100):0};
}
async function execute(mode) {
  if (sessionStarted && remainingSeconds() <= 0) updateTimer();
  if (!isSessionAvailable() || !sessionStarted || sessionFinished || compileBusy) { toast('Sesi belum aktif, waktu telah habis, atau proses masih berjalan.','bad'); return; }
  const task = tasks[currentTask];
  const projectFiles = getProjectFilesSnapshot(task);
  const source = projectFiles['main.cpp'] || '';
  const extraFiles = getCompilerExtraFiles(projectFiles);
  if (!source.trim()) { toast('Editor masih kosong.','bad'); return; }
  if (!source.includes('main(') && !source.includes('main (')) { toast('Program harus memiliki fungsi main().','bad'); return; }

  const activityType = mode === 'run' ? 'RUN CODE' : 'CHECK TESTS';
  const activitySnapshot = captureActivitySnapshot(projectFiles, task);
  let activityResult = null;
  compileBusy = true;
  ['runBtn','checkTestsBtn','submitBtn'].forEach(id => $('#' + id).disabled = true);
  const started = performance.now();
  $('#runDuration').textContent = 'Compiling';

  try {
    if (mode === 'run') {
      const interactive = INTERACTIVE_INPUT_SUPPORTED;
      interactiveInputHistory = '';
      $('#terminalOutput').textContent = '';
      $('#terminalOutput').className = 'console-output';
      $('#terminalStatus').textContent = interactive ? 'Mengompilasi program…' : 'Mode STDIN manual';
      if (interactive) {
        showConsole('output');
        appendTerminalOutput('[Compile] Memulai kompilasi C++20…\n', 'system');
      } else {
        showConsole('input');
      }
      const result = await runCompilerWorker(source, {
        mode:'run',
        stdin:interactive ? '' : activitySnapshot.stdin,
        extraFiles,
        interactive
      });
      hideLoading();
      if (interactive) {
        if (result.runtimeError) appendTerminalOutput('\n[Runtime error] ' + result.runtimeError + '\n', 'system');
        else appendTerminalOutput('\n[Program selesai.]\n', 'system');
        $('#terminalStatus').textContent = result.runtimeError ? 'Runtime error' : 'Program selesai';
      } else {
        const sections = [];
        sections.push(result.stdout || '(Program selesai tanpa menghasilkan output.)');
        if (result.stderr) sections.push('[STDERR]\n' + result.stderr);
        if (result.runtimeError) sections.push('[RUNTIME ERROR]\n' + result.runtimeError);
        showOutput(sections.join('\n\n'), result.runtimeError ? 'error' : 'success');
        $('#terminalStatus').textContent = result.runtimeError
          ? 'Runtime error · mode STDIN manual'
          : 'Program selesai · mode STDIN manual';
      }
      toast(result.runtimeError ? 'Program mengalami runtime error.' : 'Program berhasil dijalankan.', result.runtimeError ? 'bad' : 'good');
      activityResult = {
        stdout: result.stdout,
        stderr: result.stderr,
        stdin: interactive ? interactiveInputHistory : activitySnapshot.stdin,
        runtimeError: result.runtimeError,
        compileOutput: result.compileOutput,
        executionStatus: result.runtimeError ? 'RUNTIME ERROR' : 'BERHASIL DIJALANKAN'
      };
    } else {
      lastSubmission = null;
      showLoading('Menjalankan test case...', 'Memeriksa tiga skenario misi.', 25);
      lastSubmission = await evaluateTaskSource(projectFiles, task);
      persistSubmissionResult(task, projectFiles, lastSubmission, activitySnapshot.name);
      const passed = renderTests(lastSubmission.rows, lastSubmission.total);
      $('#scorePreview').textContent = passed + '/' + lastSubmission.total + ' test lolos · Nilai ' + lastSubmission.score + '/100';
      $('#submitBtn').disabled = false;
      showConsole('tests');
      toast('Pengujian selesai: ' + passed + '/' + lastSubmission.total + ' test lolos.', passed === lastSubmission.total ? 'good' : 'bad');
      activityResult = {
        ...lastSubmission,
        executionStatus: 'SELESAI - ' + passed + '/' + lastSubmission.total + ' TEST LOLOS'
      };
    }
    $('#runDuration').textContent = Math.round(performance.now() - started) + ' ms';
  } catch (error) {
    hideLoading();
    showOutput(error.message || String(error), 'error');
    $('#terminalStatus').textContent = 'Eksekusi gagal';
    $('#runDuration').textContent = 'Compile / runtime error';
    toast('Program gagal dijalankan. Periksa terminal.', 'bad');
    if (mode === 'tests') lastSubmission = null;
    activityResult = {
      error: error.message || String(error),
      stdin: mode === 'run' && INTERACTIVE_INPUT_SUPPORTED ? interactiveInputHistory : activitySnapshot.stdin,
      executionStatus: 'GAGAL KOMPILASI / EKSEKUSI'
    };
  } finally {
    // Queue the attempt even when compilation or execution fails.
    if (activityResult) {
      activityResult.durationMs = Math.round(performance.now() - started);
      queueActivityLog(buildActivityPayload(activitySnapshot, activityType, activityResult));
    }
    hideLoading();
    compileBusy = false;
    const locked = !sessionStarted || sessionFinished;
    $('#runBtn').disabled = locked;
    $('#checkTestsBtn').disabled = locked;
    $('#submitBtn').disabled = locked || !lastSubmission ||
      lastSubmission.task !== tasks[currentTask].title ||
      lastSubmission.code !== getProjectCodeSnapshot();
  }
}

function codeFingerprint(value) {
  let hash=2166136261;const source=String(value||'');
  for(let i=0;i<source.length;i++){hash^=source.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return (hash>>>0).toString(36);
}
function getLastSubmissionStorageKey(taskId, studentName = localStorage.getItem(NAME_KEY) || '') {
  return LAST_SUBMISSION_PREFIX + getStudentStorageScope(studentName) + '_' + taskId;
}
function removeCachedSubmissionResult(taskId, studentName = localStorage.getItem(NAME_KEY) || '') {
  if (!taskId) return;
  try { localStorage.removeItem(getLastSubmissionStorageKey(taskId, studentName)); }
  catch (error) { console.warn('Cached test result could not be removed:', error); }
}
function persistSubmissionResult(task, projectFiles, result, studentName = localStorage.getItem(NAME_KEY) || '') {
  if (!task || !result || !Array.isArray(result.rows)) return false;
  const entry = {
    version: 1,
    taskId: task.id,
    task: task.title,
    code: serializeProjectFiles(projectFiles),
    testsFingerprint: codeFingerprint(JSON.stringify(task.tests || [])),
    passed: Number(result.passed) || 0,
    total: Number(result.total) || 0,
    score: Number(result.score) || 0,
    rows: result.rows,
    savedAt: Date.now()
  };
  try {
    localStorage.setItem(getLastSubmissionStorageKey(task.id, studentName), JSON.stringify(entry));
    return true;
  } catch (error) {
    console.warn('Test result could not be cached locally:', error);
    return false;
  }
}
function restoreSubmissionResult(task, projectFiles, studentName = localStorage.getItem(NAME_KEY) || '') {
  if (!task) return null;
  const key = getLastSubmissionStorageKey(task.id, studentName);
  try {
    const stored = JSON.parse(localStorage.getItem(key) || 'null');
    if (!stored) return null;
    const code = serializeProjectFiles(projectFiles);
    const valid = stored.version === 1 &&
      stored.taskId === task.id &&
      stored.task === task.title &&
      stored.code === code &&
      stored.testsFingerprint === codeFingerprint(JSON.stringify(task.tests || [])) &&
      Array.isArray(stored.rows) &&
      stored.rows.length === task.tests.length &&
      Number.isFinite(Number(stored.passed)) &&
      Number.isFinite(Number(stored.total)) &&
      Number(stored.total) === task.tests.length &&
      Number.isFinite(Number(stored.score));
    if (!valid) {
      localStorage.removeItem(key);
      return null;
    }
    return {
      task: task.title,
      code,
      files: projectFiles,
      rows: stored.rows,
      passed: Number(stored.passed),
      total: Number(stored.total),
      score: Number(stored.score)
    };
  } catch (error) {
    console.warn('Cached test result could not be restored:', error);
    return null;
  }
}
function buildCompileFailureResult(task, projectFiles, error) {
  const compileError = String(error?.message || error || 'Kompilasi gagal.').slice(0, 12000);
  const rows = task.tests.map((test, index) => ({
    name: test.name,
    input: test.input || '',
    hidden: !!test.hidden,
    ok: false,
    checks: test.checks.map(([label, expected]) => ({
      label,
      expected,
      actual: 'COMPILE ERROR',
      ok: false
    })),
    output: index === 0 ? compileError : 'Test tidak dijalankan karena kompilasi gagal.'
  }));
  return {
    task: task.title,
    code: serializeProjectFiles(projectFiles),
    files: projectFiles,
    rows,
    passed: 0,
    total: task.tests.length,
    score: 0,
    compileError
  };
}
function captureSubmissionSnapshot(submitType) {
  const startedAtMs=Number(localStorage.getItem(START_KEY))||Date.now();
  const task=tasks[currentTask];const files=getProjectFilesSnapshot(task);const code=serializeProjectFiles(files);
  return {
    name:($('#studentName').value||localStorage.getItem(NAME_KEY)||'').trim(),
    task:task.title,taskId:task.id,code,files,startedAtMs,
    elapsedSeconds:elapsedSessionSeconds(),remainingSeconds:remainingSeconds(),
    violationCount:getViolationCount(),violations:getViolationLog(),
    submissionId:String(startedAtMs)+'_'+task.id+'_'+codeFingerprint(code),submitType
  };
}
function buildSubmissionPayload(snapshot,result) {
  return {
    submissionId:snapshot.submissionId,submitType:snapshot.submitType,
    activityType:snapshot.submitType === 'OTOMATIS - WAKTU HABIS' ? 'AUTO SUBMIT' : 'SUBMIT MISSION',
    name:snapshot.name,task:snapshot.task,code:snapshot.code,
    passed:result.passed,total:result.total,score:result.score,
    details:JSON.stringify(result.rows.map(row=>({name:row.name,ok:row.ok,checks:row.checks,...(row.output?{output:String(row.output).slice(0,12000)}:{})}))),
    submittedAtClient:new Date().toISOString(),startedAtMs:snapshot.startedAtMs,
    remainingSeconds:snapshot.remainingSeconds,elapsedSeconds:snapshot.elapsedSeconds,
    violationCount:snapshot.violationCount,violations:JSON.stringify(snapshot.violations)
  };
}
function captureActivitySnapshot(projectFiles, task) {
  return {
    name: ($('#studentName').value || localStorage.getItem(NAME_KEY) || '').trim(),
    task: task.title,
    code: serializeProjectFiles(projectFiles),
    stdin: $('#stdinInput').value || '',
    startedAtMs: Number(localStorage.getItem(START_KEY)) || Date.now(),
    elapsedSeconds: elapsedSessionSeconds(),
    remainingSeconds: remainingSeconds(),
    violationCount: getViolationCount(),
    violations: getViolationLog()
  };
}
function createActivityId() {
  const token = window.crypto && typeof window.crypto.randomUUID === 'function'
    ? window.crypto.randomUUID().replace(/-/g, '')
    : Date.now() + '_' + Math.random().toString(36).slice(2);
  return 'activity_' + token;
}
function buildActivityPayload(snapshot, activityType, result) {
  const tests = Array.isArray(result.rows) ? result.rows.map(row => ({
    name: row.name,
    hidden: !!row.hidden,
    input: row.input || '',
    ok: !!row.ok,
    checks: row.checks,
    output: row.output
  })) : [];
  const stdout = activityType === 'RUN CODE'
    ? String(result.stdout || '')
    : tests.map(row => '[' + row.name + '] ' + (row.ok ? 'PASS' : 'FAIL') + '\\n' + (row.output || '')).join('\\n\\n');
  const stdin = activityType === 'RUN CODE'
    ? (result.stdin !== undefined ? result.stdin : snapshot.stdin)
    : tests.map(row => '[' + row.name + ']\\n' + (row.input || '')).join('\\n\\n');
  const details = {
    compileOutput: result.compileOutput || '',
    stderr: result.stderr || '',
    runtimeError: result.runtimeError || '',
    error: result.error || '',
    tests
  };
  const hasTestMetrics = activityType === 'CHECK TESTS' &&
    Number.isFinite(Number(result.total)) && Number(result.total) > 0;
  return {
    submissionId: createActivityId(),
    activityType,
    submitType: '',
    name: snapshot.name,
    task: snapshot.task,
    code: snapshot.code,
    passed: hasTestMetrics ? result.passed : '',
    total: hasTestMetrics ? result.total : '',
    score: hasTestMetrics ? result.score : '',
    details: JSON.stringify(details).slice(0, 25000),
    stdin: String(stdin || '').slice(0, 10000),
    stdout: stdout.slice(0, 15000),
    executionStatus: result.executionStatus || '',
    durationMs: result.durationMs || 0,
    submittedAtClient: new Date().toISOString(),
    startedAtMs: snapshot.startedAtMs,
    remainingSeconds: snapshot.remainingSeconds,
    elapsedSeconds: snapshot.elapsedSeconds,
    violationCount: snapshot.violationCount,
    violations: JSON.stringify(snapshot.violations)
  };
}
function readPendingActivityLogs() {
  try {
    const stored = JSON.parse(localStorage.getItem(ACTIVITY_PENDING_KEY) || '[]');
    return Array.isArray(stored) ? stored : [];
  } catch (error) {
    return [];
  }
}
function writePendingActivityLogs(queue) {
  if (queue.length) localStorage.setItem(ACTIVITY_PENDING_KEY, JSON.stringify(queue));
  else localStorage.removeItem(ACTIVITY_PENDING_KEY);
}
function enqueueActivityLog(payload) {
  const queue = readPendingActivityLogs();
  if (!queue.some(item => item.submissionId === payload.submissionId)) queue.push(payload);
  writePendingActivityLogs(queue);
}
function removePendingActivityLog(payload) {
  const queue = readPendingActivityLogs().filter(item => item.submissionId !== payload.submissionId);
  writePendingActivityLogs(queue);
}
let activityFlushInFlight = false;
let activityBackendCheck = null;
async function ensureActivityBackendVersion() {
  if (!activityBackendCheck) {
    activityBackendCheck = jsonpRequest({action:'ping'}).then(response => {
      if (Number(response.schemaVersion) !== 3) {
        throw new Error('Google Apps Script masih versi lama (schema ' + String(response.schemaVersion || 'tidak diketahui') + '). Salin Code.gs terbaru dari GitHub, jalankan setup(), lalu deploy sebagai New version.');
      }
      if (response.spreadsheetConfigured !== true || response.sheetReady !== true) {
        throw new Error(response.message || 'Spreadsheet tujuan belum dikonfigurasi. Jalankan setup() pada Apps Script.');
      }
      return response;
    }).catch(error => {
      activityBackendCheck = null;
      throw error;
    });
  }
  return activityBackendCheck;
}
async function flushPendingActivityLogs() {
  if (activityFlushInFlight) return;
  activityFlushInFlight = true;
  try {
    while (true) {
      const queue = readPendingActivityLogs();
      if (!queue.length) break;
      const payload = queue[0];
      if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.includes('PASTE_APPS_SCRIPT')) {
        throw new Error('URL Google Apps Script belum dikonfigurasi.');
      }
      await ensureActivityBackendVersion();
      await sendSubmission(payload);
      removePendingActivityLog(payload);
      toast('Aktivitas ' + payload.activityType + ' berhasil dicatat di Google Sheet.', 'good');
    }
  } catch (error) {
    toast('Aktivitas belum terkirim. ' + (error.message || 'Periksa koneksi.') + ' Data tetap disimpan di antrean.', 'bad');
    console.warn('Activity log delivery failed:', error);
  } finally {
    activityFlushInFlight = false;
  }
}
function queueActivityLog(payload) {
  try {
    enqueueActivityLog(payload);
    flushPendingActivityLogs();
  } catch (storageError) {
    // Try immediate delivery if the browser cannot persist the offline queue.
    console.warn('Could not persist activity log queue:', storageError);
    sendSubmission(payload).then(() => {
      toast('Aktivitas ' + payload.activityType + ' berhasil dicatat di Google Sheet.', 'good');
    }).catch(error => {
      toast('Pengiriman aktivitas gagal: ' + (error.message || 'periksa koneksi.'), 'bad');
      console.error('Activity log delivery failed:', error);
    });
  }
}
function markSubmissionSent(snapshot){localStorage.setItem(SENT_PREFIX+snapshot.submissionId,'1');}
function readPendingSubmissions() {
  try {
    const value = JSON.parse(localStorage.getItem(AUTO_PENDING_KEY) || '[]');
    return Array.isArray(value) ? value : value ? [value] : [];
  } catch { return []; }
}
function addPendingSubmission(snapshot) {
  const queue = readPendingSubmissions();
  if (!queue.some(item => item.submissionId === snapshot.submissionId)) queue.push(snapshot);
  localStorage.setItem(AUTO_PENDING_KEY, JSON.stringify(queue));
}
function removePendingSubmission(snapshot) {
  const queue = readPendingSubmissions().filter(item => item.submissionId !== snapshot.submissionId);
  if (queue.length) localStorage.setItem(AUTO_PENDING_KEY, JSON.stringify(queue));
  else localStorage.removeItem(AUTO_PENDING_KEY);
}
async function processAutoSubmission(snapshot) {
  if(localStorage.getItem(SENT_PREFIX+snapshot.submissionId)==='1'){removePendingSubmission(snapshot);toast('Jawaban sesi ini sudah pernah tersimpan di spreadsheet.');return;}
  if(!APPS_SCRIPT_URL||APPS_SCRIPT_URL.includes('PASTE_APPS_SCRIPT'))throw new Error('URL Google Apps Script belum dikonfigurasi.');
  const task=tasks.find(item=>item.id===snapshot.taskId);
  if(!task)throw new Error('Misi untuk pengiriman otomatis tidak ditemukan.');
  let result;
  const projectFiles = snapshot.files || {'main.cpp':snapshot.code};
  result = restoreSubmissionResult(task, projectFiles, snapshot.name);
  if (!result) {
    showLoading('Waktu habis · Menguji jawaban...','Menjalankan test case otomatis sebelum pengiriman.',40);
    try {
      result = await evaluateTaskSource(projectFiles, task);
    } catch (error) {
      if (error?.code !== 'CPP_COMPILE_ERROR') throw error;
      result = buildCompileFailureResult(task, projectFiles, error);
    }
    persistSubmissionResult(task, projectFiles, result, snapshot.name);
  }
  await ensureActivityBackendVersion();
  await sendSubmission(buildSubmissionPayload(snapshot,result));
  markSubmissionSent(snapshot);removePendingSubmission(snapshot);
  progress.scores=progress.scores||{};progress.scores[task.id]=result.score;
  if(result.score===100)progress.solved=Array.from(new Set([...(progress.solved||[]),task.id]));
  saveProgress();hideLoading();
  showOutput('Waktu habis. Jawaban terakhir berhasil dikirim otomatis.\nNilai: '+result.score+'/100','success');
  toast('Jawaban otomatis berhasil dikirim ke spreadsheet: '+task.title+'.','good');
}
async function autoSubmitTimedOutTask() {
  if(autoSubmissionInFlight)return;
  const snapshot=captureSubmissionSnapshot('OTOMATIS - WAKTU HABIS');
  if(!snapshot.name||!snapshot.code.trim()){toast('Waktu habis. Nama atau kode kosong, sehingga jawaban tidak dapat dikirim otomatis.','bad');return;}
  if(localStorage.getItem(SENT_PREFIX+snapshot.submissionId)==='1'){toast('Waktu habis. Jawaban terakhir sudah pernah dikirim ke spreadsheet.');return;}
  addPendingSubmission(snapshot);autoSubmissionInFlight=true;
  try{await processAutoSubmission(snapshot);}
  catch(error){hideLoading();toast('Waktu habis, tetapi pengiriman otomatis belum berhasil. Salinan jawaban disimpan untuk dicoba kembali saat halaman dibuka.','bad');console.error('Automatic submission failed:',error);}
  finally{autoSubmissionInFlight=false;}
}
async function retryPendingAutoSubmission() {
  const queue = readPendingSubmissions();
  if (!queue.length || autoSubmissionInFlight) return;
  autoSubmissionInFlight = true;
  try {
    for (const snapshot of queue) {
      try { await processAutoSubmission(snapshot); }
      catch (error) {
        console.warn('Pending automatic submission could not be delivered:', error);
        break;
      }
    }
  } finally {
    autoSubmissionInFlight = false;
  }
}
function resetSession() {
  if (!isSessionAvailable()) { updateTimer(); toast('Sesi baru dapat dimulai pada ' + SESSION_OPENS_AT_LABEL + '.', 'bad'); return; }
  if(compileBusy||autoSubmissionInFlight){toast('Tunggu proses yang sedang berjalan sebelum mereset sesi.','bad');return;}
  if(!confirm('Mulai sesi latihan baru dengan waktu ' + SESSION_MINUTES + ' menit? Penalti dan catatan pelanggaran sesi ini akan direset. Draft kode dan progres misi tetap disimpan.'))return;
  sessionStarted=true;sessionFinished=false;
  localStorage.setItem(FINISHED_KEY,'0');localStorage.setItem(START_KEY,String(Date.now()));
  localStorage.setItem(PENALTY_KEY,'0');localStorage.setItem(VIOLATION_COUNT_KEY,'0');localStorage.setItem(VIOLATION_LOG_KEY,'[]');
  lastSubmission=null;$('#scorePreview').textContent='Jalankan Check Tests sebelum submit.';$('#submitBtn').disabled=true;
  $('#startSessionModal').classList.add('hidden');$('#startSessionModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');renderPenalty();updateSessionLock();
  if(!timerInterval)timerInterval=setInterval(updateTimer,1000);
  toast('Sesi baru dimulai. Timer ' + SESSION_MINUTES + ' menit berjalan; draft kode tersimpan.');
}

function toBase64Url(text) { const bytes=new TextEncoder().encode(text);let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,''); }
function jsonpRequest(parameters) {
  return new Promise((resolve,reject)=>{
    const callback=`__cppMission_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script=document.createElement('script');
    const url=new URL(APPS_SCRIPT_URL);
    Object.entries(parameters).forEach(([k,v])=>url.searchParams.set(k,String(v)));
    url.searchParams.set('callback',callback);
    let callbackReceived=false;
    const timeout=setTimeout(()=>{
      cleanup();
      reject(new Error('Apps Script tidak merespons dalam 30 detik. Periksa akses Web App, URL /exec, dan deployment.'));
    },30000);
    function cleanup(){
      clearTimeout(timeout);
      delete window[callback];
      script.remove();
    }
    window[callback]=result=>{
      callbackReceived=true;
      cleanup();
      if(result?.ok) resolve(result);
      else reject(new Error(result?.message||'Apps Script menolak submission.'));
    };
    script.onload=()=>{
      if(callbackReceived) return;
      setTimeout(()=>{
        if(callbackReceived) return;
        cleanup();
        reject(new Error('Apps Script merespons tanpa JSONP callback. Pastikan deployment dapat diakses oleh siapa saja dan URL berakhiran /exec, bukan /dev.'));
      },0);
    };
    script.onerror=()=>{
      cleanup();
      reject(new Error('Script Apps Script gagal dimuat. Periksa izin Web App (Anyone), URL deployment, dan kemungkinan blokir COEP di Console browser.'));
    };
    script.src=url.toString();
    document.head.append(script);
  });
}
async function sendSubmission(payload) { const encoded=toBase64Url(JSON.stringify(payload));const chunks=encoded.match(/.{1,650}/g)||[''];const session=(crypto.randomUUID?crypto.randomUUID():`${Date.now()}_${Math.random().toString(36).slice(2)}`).replace(/-/g,'');let result;for(let i=0;i<chunks.length;i++)result=await jsonpRequest({action:'chunk',session,index:i,total:chunks.length,data:chunks[i]});if(!result?.complete)throw new Error('Submission belum diterima lengkap.');return result; }
async function submitMission() {
  if (sessionStarted && remainingSeconds() <= 0) updateTimer();
  if(!isSessionAvailable()||!sessionStarted||sessionFinished){toast('Sesi latihan belum dibuka, belum aktif, atau sudah berakhir.','bad');return;}
  const name=$('#studentName').value.trim();if(!name){toast('Isi nama lengkap siswa terlebih dahulu.','bad');$('#studentName').focus();return;}if(!lastSubmission||lastSubmission.code!==getProjectCodeSnapshot()||lastSubmission.task!==tasks[currentTask].title){toast('Jalankan Check Tests kembali sebelum submit.','bad');return;}
  if(!APPS_SCRIPT_URL||APPS_SCRIPT_URL.includes('PASTE_APPS_SCRIPT')){toast('URL Apps Script belum diatur pada config.js.','bad');return;}
  const button=$('#submitBtn');button.disabled=true;button.innerHTML='<span class="button-spinner" aria-hidden="true"></span><span>Mengirim...</span>';
  try{
    const snapshot=captureSubmissionSnapshot('MANUAL');
    snapshot.name=name;snapshot.task=lastSubmission.task;snapshot.code=lastSubmission.code;
    await ensureActivityBackendVersion();
    const result=await sendSubmission(buildSubmissionPayload(snapshot,lastSubmission));
    markSubmissionSent(snapshot);
    progress.scores=progress.scores||{};progress.scores[tasks[currentTask].id]=lastSubmission.score;if(lastSubmission.score===100){progress.solved=Array.from(new Set([...(progress.solved||[]),tasks[currentTask].id]));}saveProgress();button.innerHTML=`${icon('checkCircle',14)}<span>Terkirim</span>`;toast(`Tugas berhasil dikirim. Nilai: ${result.score??lastSubmission.score}/100.`);
  }catch(error){button.disabled=false;button.innerHTML=`${icon('upload',14)}<span>Submit Mission</span>`;toast(error.message||'Pengiriman gagal.','bad');}
}
function clearConsole() {
  const terminal = $('#terminalOutput');
  if (terminal) terminal.textContent = '';
  $('#testsView').innerHTML=`<div class="empty-console"><span class="terminal-glyph">${icon('checkCircle',18)}</span><div><strong>Belum ada hasil test</strong></div></div>`;
  $('#testResultCount').textContent='—';
  $('#runDuration').textContent='';
  if ($('#terminalStatus')) {
    $('#terminalStatus').textContent = interactiveProgramActive
      ? (interactiveWaitingForInput ? 'Program menunggu input' : 'Program berjalan')
      : 'Terminal siap';
  }
  showConsole('output');
}
let clipboardWarningReturnFocus = null;
function showWarning(title,message){
  const modal=$('#clipboardWarningModal');
  // Remember the element that opened the dialog, but do not replace it
  // if another warning is raised while this dialog is already visible.
  if(modal.classList.contains('hidden')){
    const active=document.activeElement;
    clipboardWarningReturnFocus=active && active!==document.body && !modal.contains(active) ? active : null;
  }
  $('#clipboardWarningTitle').textContent=title;
  $('#clipboardWarningMessage').textContent=message;
  modal.inert=false;
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  $('#clipboardWarningAcknowledge').focus();
}
function closeWarning(){
  const modal=$('#clipboardWarningModal');
  if(modal.classList.contains('hidden'))return;

  // Move focus out before setting aria-hidden/inert. This prevents an
  // active descendant from remaining inside an inaccessible dialog.
  let target=clipboardWarningReturnFocus;
  if(!target || !target.isConnected || modal.contains(target) || target.disabled){
    target=document.querySelector('#editorHost .cm-content[contenteditable="true"]')
      || document.querySelector('#editorHost textarea')
      || $('#editorHost');
  }
  if(target && typeof target.focus==='function'){
    if(target===$('#editorHost') && !target.hasAttribute('tabindex'))target.setAttribute('tabindex','-1');
    target.focus({preventScroll:true});
  }

  modal.inert=true;
  modal.setAttribute('aria-hidden','true');
  modal.classList.add('hidden');
  document.body.classList.remove('modal-open');
  clipboardWarningReturnFocus=null;
}
function initEditor(){
  editorCompartment=new Compartment();editor=new EditorView({doc:starterCode,parent:$('#editorHost'),extensions:[basicSetup,cpp(),oneDark,editorCompartment.of(EditorView.editable.of(false)),EditorView.theme({'&':{height:'100%',fontSize:'12px',backgroundColor:'#0b121c'},'.cm-scroller':{fontFamily:'DM Mono, Consolas, monospace',lineHeight:'1.7'},'.cm-content':{padding:'12px 0'},'.cm-line':{padding:'0 12px'},'.cm-gutters':{backgroundColor:'#0b121c',borderRight:'1px solid #1c2a3b',color:'#53667c'}}),EditorView.domEventHandlers({keydown(event,view){if(event.key==='Tab'){event.preventDefault();event.shiftKey?indentLess(view):indentMore(view);return true;}if((event.ctrlKey||event.metaKey)&&event.key==='/'){event.preventDefault();toggleComment(view);return true;}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();saveDraft();toast('Draft tersimpan di browser.');return true;}return false;}}),EditorView.updateListener.of(update=>{if(update.docChanged&&!suppressEditorChange){saveDraft();removeCachedSubmissionResult(activeDraftTaskId);lastSubmission=null;$('#submitBtn').disabled=true;$('#scorePreview').textContent='Kode berubah · Jalankan Check Tests kembali.';}if(update.docChanged||update.selectionSet)updateCursorInfo();})]});
  // Remove the plain-text fallback after CodeMirror mounts. Keeping both
  // siblings inside the flex editor host makes each consume half the width.
  $('#editorHost').classList.add('editor-ready');
  $('#codeFallback')?.remove();
}
const EDITOR_HEIGHT_KEY = 'cppMissionLab_editorHeight_v1';
function initEditorResizer() {
  const host = $('#editorHost');
  const handle = $('#editorResizeHandle');
  if (!host || !handle) return;
  const minHeight = 240;
  const maxHeight = () => Math.max(560, Math.min(1100, Math.floor(window.innerHeight * 0.9)));
  const clampHeight = value => Math.max(minHeight, Math.min(maxHeight(), Math.round(value)));
  const applyHeight = value => {
    const height = clampHeight(value);
    host.style.height = height + 'px';
    handle.setAttribute('aria-valuenow', String(height));
    handle.setAttribute('aria-valuemax', String(maxHeight()));
    editor?.requestMeasure();
    return height;
  };
  const saved = Number(localStorage.getItem(EDITOR_HEIGHT_KEY));
  if (Number.isFinite(saved) && saved >= minHeight) applyHeight(saved);
  else {
    const initial = Math.round(host.getBoundingClientRect().height || 360);
    handle.setAttribute('aria-valuenow', String(initial));
    handle.setAttribute('aria-valuemax', String(maxHeight()));
  }
  let drag = null;
  const stopDrag = event => {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    window.removeEventListener('pointermove', moveDrag);
    window.removeEventListener('pointerup', stopDrag);
    window.removeEventListener('pointercancel', stopDrag);
    handle.classList.remove('is-dragging');
    document.body.classList.remove('editor-resizing');
    localStorage.setItem(EDITOR_HEIGHT_KEY, String(Math.round(host.getBoundingClientRect().height)));
    drag = null;
  };
  const moveDrag = event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.preventDefault();
    applyHeight(drag.startHeight + event.clientY - drag.startY);
  };
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag = {pointerId:event.pointerId,startY:event.clientY,startHeight:host.getBoundingClientRect().height};
    try { handle.setPointerCapture(event.pointerId); } catch (error) { /* Pointer capture may be unavailable in older browsers. */ }
    handle.classList.add('is-dragging');
    document.body.classList.add('editor-resizing');
    window.addEventListener('pointermove', moveDrag, {passive:false});
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
  });
  handle.addEventListener('keydown', event => {
    const current = host.getBoundingClientRect().height;
    const step = event.shiftKey ? 80 : 24;
    let next = current;
    if (event.key === 'ArrowDown') next = current + step;
    else if (event.key === 'ArrowUp') next = current - step;
    else if (event.key === 'Home') next = 360;
    else if (event.key === 'End') next = maxHeight();
    else return;
    event.preventDefault();
    const height = applyHeight(next);
    localStorage.setItem(EDITOR_HEIGHT_KEY, String(height));
  });
  window.addEventListener('resize', () => {
    handle.setAttribute('aria-valuemax', String(maxHeight()));
    if (host.style.height) applyHeight(Number.parseFloat(host.style.height));
  });
}
function bindEvents(){
  // Persist the current editor contents at every lifecycle boundary as an extra safety net.
  window.addEventListener('pagehide', () => saveDraft());
  window.addEventListener('beforeunload', () => saveDraft());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveDraft();
  });

  $('#stdinInput').addEventListener('input', () => {
    const task = tasks[currentTask];
    fitStandardInput();
    if (task) localStorage.setItem(STDIN_PREFIX + task.id, $('#stdinInput').value);
  });
  $('#terminalForm').addEventListener('submit', event => {
    event.preventDefault();
    sendInteractiveInput();
  });
  $('#terminalEofBtn').addEventListener('click', closeInteractiveStdin);
  $('#terminalInput').addEventListener('keydown', event => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.stopPropagation();
  });
  const serviceWorkerSupported = 'serviceWorker' in navigator;
  const serviceWorkerControlled = Boolean(navigator.serviceWorker?.controller);
  const interactiveDiagnostics = [
    'COI=' + String(window.crossOriginIsolated),
    'SAB=' + String(typeof SharedArrayBuffer === 'function'),
    'Secure=' + String(window.isSecureContext),
    'SW=' + String(serviceWorkerSupported),
    'Controller=' + String(serviceWorkerControlled),
    'Frame=' + String(window.self !== window.top)
  ].join(' · ');
  const interactiveFallbackReason = !window.isSecureContext
    ? 'Halaman harus dibuka melalui HTTPS atau localhost.'
    : !serviceWorkerSupported
      ? 'Browser tidak mendukung Service Worker.'
      : window.self !== window.top
        ? 'Halaman sedang dibuka di dalam frame. Buka aplikasi langsung di tab baru.'
        : 'Header isolasi belum diterapkan pada dokumen ini. Buka ulang halaman setelah Service Worker aktif.';
  $('#terminalCapability').textContent = INTERACTIVE_INPUT_SUPPORTED
    ? 'TERMINAL INTERAKTIF AKTIF'
    : 'MODE CADANGAN · STDIN MANUAL';
  $('#terminalCapability').title = interactiveDiagnostics;
  $('#stdinFallbackCard').hidden = INTERACTIVE_INPUT_SUPPORTED;
  $('#terminalForm').hidden = !INTERACTIVE_INPUT_SUPPORTED;
  $('#terminalFallbackNote').hidden = INTERACTIVE_INPUT_SUPPORTED;
  if (!INTERACTIVE_INPUT_SUPPORTED) {
    $('#terminalFallbackNote').textContent = 'Mode interaktif belum aktif: ' + interactiveFallbackReason + ' (' + interactiveDiagnostics + ').';
  }  $('#terminalStatus').textContent = 'Terminal siap';

  $('#startSessionForm').addEventListener('submit',submitStartSession);
  $('#startStudentName').addEventListener('input',()=>{
    $('#startSessionError').hidden=true;
    $('#startStudentName').removeAttribute('aria-invalid');
  });
  $('#editorFileTabs').addEventListener('click',event=>{
    const button=event.target.closest('[data-editor-file]');
    if(button)switchEditorFile(button.dataset.editorFile);
  });
  $('#challengeList').addEventListener('click', event => {
    const button = event.target.closest('.challenge-item');
    if (button && !button.disabled) renderTask(Number(button.dataset.task));
  });
  $('#resetSessionBtn').addEventListener('click', resetSession);
  $('#changeStudentBtn').addEventListener('click', changeParticipant);
  document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b===button));['description','rubric','materials'].forEach(t=>$(`#${t}Tab`).classList.toggle('hidden',t!==button.dataset.tab));}));
  document.querySelectorAll('[data-console-tab]').forEach(button=>button.addEventListener('click',()=>showConsole(button.dataset.consoleTab)));
  $('#runBtn').addEventListener('click',()=>execute('run'));$('#checkTestsBtn').addEventListener('click',()=>execute('submit'));$('#submitBtn').addEventListener('click',submitMission);
  $('#resetCodeBtn').addEventListener('click',()=>{if(!sessionStarted||sessionFinished)return;if(confirm('Reset semua file pada tugas ini ke template awal?')){resetTaskProject();toast('Semua file tugas berhasil di-reset.');}});
  $('#clearOutputBtn').addEventListener('click',clearConsole);
  $('#studentName').value=localStorage.getItem(NAME_KEY)||'';
  $('#clipboardWarningAcknowledge').addEventListener('click',closeWarning);$('#clipboardWarningModal').addEventListener('click',e=>{if(e.target.id==='clipboardWarningModal')closeWarning();});
  document.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();execute('run');}
    if(!sessionStarted||sessionFinished||!RULES.penalizeSystemShortcuts)return;
    const key=String(event.key||'').toLowerCase();
    const screenshot=event.key==='PrintScreen'||((event.metaKey&&event.shiftKey)&&['s','3','4','5'].includes(key));
    const print=(event.ctrlKey||event.metaKey)&&key==='p';
    const devtools=event.key==='F12'||((event.ctrlKey||event.metaKey)&&event.shiftKey&&['i','j','c'].includes(key))||((event.ctrlKey||event.metaKey)&&key==='u');
    if(screenshot||print||devtools){
      event.preventDefault();event.stopPropagation();
      const reason=screenshot?'Mengambil screenshot menggunakan shortcut':print?'Mencoba mencetak halaman':'Membuka Developer Tools atau View Source';
      recordViolation(reason);
    }
  },true);
  const editorHost = $('#editorHost');
  ['copy','cut','paste'].forEach(type => editorHost.addEventListener(type, event => {
    if (!RULES.restrictClipboard || !sessionStarted || sessionFinished) return;
    event.preventDefault();event.stopPropagation();
    const label = type === 'copy' ? 'Menyalin kode' : type === 'cut' ? 'Memotong kode' : 'Menempelkan kode';
    recordViolation(label);
  }, true));
  editorHost.addEventListener('drop', event => {
    if (!RULES.restrictClipboard || !sessionStarted || sessionFinished) return;
    event.preventDefault();event.stopPropagation();
    recordViolation('Memasukkan kode melalui drag-and-drop');
  }, true);
  editorHost.addEventListener('dragover', event => {
    if (RULES.restrictClipboard && sessionStarted && !sessionFinished) event.preventDefault();
  }, true);
  const problemPanel = $('.problem-panel');
  // Focus the non-editable question surface when a student interacts with its text.
  problemPanel.addEventListener('pointerdown', event => {
    if (!event.target.closest('button')) problemPanel.focus({preventScroll:true});
  });
  // Text selection is disabled with CSS; this also blocks keyboard/context selection paths.
  problemPanel.addEventListener('selectstart', event => {
    if (RULES.restrictClipboard) event.preventDefault();
  }, true);
  problemPanel.addEventListener('contextmenu', event => {
    if (!RULES.penalizeContextMenu || !sessionStarted || sessionFinished) return;
    event.preventDefault();
    event.stopPropagation();
    recordViolation('Membuka menu konteks pada area soal');
  }, true);
  document.addEventListener('keydown', event => {
    if (!RULES.restrictClipboard || !sessionStarted || sessionFinished || !problemPanel.contains(document.activeElement)) return;
    const key = String(event.key || '').toLowerCase();
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      event.stopPropagation();
      recordViolation('Membuka menu konteks melalui keyboard pada area soal');
      return;
    }
    if ((event.ctrlKey || event.metaKey) && ['c','x','v','a'].includes(key) && !(event.shiftKey && key === 'c')) {
      event.preventDefault();
      event.stopPropagation();
      const action = key === 'c' ? 'Menyalin teks soal' : key === 'x' ? 'Memotong teks soal' : key === 'v' ? 'Menempelkan konten ke area soal' : 'Memilih seluruh teks soal';
      recordViolation(action);
    }
  }, true);
  // Catch clipboard actions even when the browser reports document/body as the event target.
  function selectionTouchesProblemPanel() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
    try {
      for (let i = 0; i < selection.rangeCount; i++) {
        if (selection.getRangeAt(i).intersectsNode(problemPanel)) return true;
      }
    } catch (error) { /* Ignore stale selection ranges. */ }
    return false;
  }
  ['copy','cut'].forEach(type => document.addEventListener(type, event => {
    if (!RULES.restrictClipboard || !sessionStarted || sessionFinished || !selectionTouchesProblemPanel()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    recordViolation(type === 'copy' ? 'Menyalin teks soal' : 'Memotong teks soal');
  }, true));
  let leftTab=false;document.addEventListener('visibilitychange',()=>{
    if(document.hidden){leftTab=Boolean(RULES.penalizeTabSwitch&&sessionStarted&&!sessionFinished);return;}
    if(leftTab){leftTab=false;recordViolation('Berpindah atau meninggalkan tab Mission Lab');}
  });
}

initEditor();initEditorResizer();bindEvents();renderTaskList();renderProgress();renderTask(0);updateSessionLock();renderPenalty();
if(sessionStarted&&!sessionFinished){updateTimer();}
else if(sessionFinished)updateTimer();
else {openStartSessionModal();updateTimer();}
if(!sessionFinished)timerInterval=setInterval(updateTimer,1000);
retryPendingAutoSubmission();
flushPendingActivityLogs();
