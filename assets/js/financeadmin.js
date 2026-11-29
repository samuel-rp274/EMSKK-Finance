if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(console.error);
  });
}

let allSalaryData = [];
let weekSelectTS = null;
let financeStaffList = [];
const CACHE_KEY_SALARY = "salary_cache_v1";
const FINANCE_STAFF_COLORS = ["amber", "purple", "emerald", "sky", "rose", "blue", "red", "slate"];

const DEFAULT_WEEKS = 4;
const WEEKS_STEP = 4;
const MAX_WEEKS = 52;
let weeksLoaded = DEFAULT_WEEKS;
let loadingOlder = false;
let dataReady = false;
let weekRangeNote = { text: "", error: false };

function getStatusColorClass(status){
  if(status === "UNPAID") return "status-unpaid";
  const staff = financeStaffList.find(s => s.name === status);
  return `status-color-${staff ? staff.color : "slate"}`;
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

async function loadFinanceStaff(){
  try {
    const res = await callApi("getFinanceStaff", {});
    financeStaffList = (res && res.success && Array.isArray(res.data)) ? res.data : [];
  } catch(e){
    financeStaffList = [];
  }
}

async function checkLogin(){
  const pw = document.getElementById("adminPassword").value.trim();
  document.getElementById("loginStatus").innerHTML = "⏳ Memeriksa tingkat otentikasi...";

  try{
    const data = await callApi("verifyAdminGate", { password: pw });

    if(data.success){
      sessionStorage.setItem(ADMIN_GATE_KEY, "true");
      document.getElementById("loginCard").classList.add("hidden");
      document.getElementById("adminPanel").classList.remove("hidden");
      document.getElementById("fabStaff").classList.add("show");
      document.getElementById("navbar").style.display = "flex";
      await loadFinanceStaff();
      requestAnimationFrame(loadData);
    } else {
      document.getElementById("loginStatus").innerHTML = "❌ Password salah, kesalahan berulang secara beruntun akan mengunci akun sementara";
    }
  }catch(e){
    document.getElementById("loginStatus").innerHTML = "❌ Server error, silahkan hubungi FINANCE";
  }
}

async function loadData(){
  const cached = localStorage.getItem(CACHE_KEY_SALARY);
  if(cached){
    let parsed = null;
    try { parsed = JSON.parse(cached); } catch(e){ localStorage.removeItem(CACHE_KEY_SALARY); }
    if(parsed && isCacheValid(parsed.time)){
      allSalaryData = parsed.data || [];
      requestAnimationFrame(() => {
        populateWeeks();
        renderTable();
      });
      setTimeout(refreshFromServer, 2000);
      return;
    }
  }
  try {
    const data = await callApi("getTotalSalary", { weeks: DEFAULT_WEEKS });
    allSalaryData = data || [];
    localStorage.setItem(CACHE_KEY_SALARY, JSON.stringify({ data: allSalaryData, time: Date.now() }));
  } catch(e){
    allSalaryData = [];
  }
  requestAnimationFrame(() => { 
    populateWeeks(); 
    renderTable(); 
  });
}

async function refreshFromServer(){
  if(loadingOlder) return;
  const requestedWeeks = weeksLoaded;
  try{
    const data = await callApi("getTotalSalary", { weeks: requestedWeeks });
    if(loadingOlder || requestedWeeks !== weeksLoaded) return;
    allSalaryData = data || [];
    if(requestedWeeks === DEFAULT_WEEKS){
      localStorage.setItem(CACHE_KEY_SALARY, JSON.stringify({ data: allSalaryData, time: Date.now() }));
    }
    requestAnimationFrame(() => { 
      populateWeeks(); 
      renderTable(); 
    });
  } catch(e){
    console.log("sync gagal, pakai cache");
  }
}

function countDistinctWeeks(rows){
  if(!Array.isArray(rows)) return 0;
  return new Set(rows.filter(i => i && i.week).map(i => i.week)).size;
}

function updateWeekRangeUI(){
  const info = document.getElementById("weekRangeInfo");
  const btn = document.getElementById("loadOlderBtn");
  const label = document.getElementById("loadOlderLabel");
  if(!info || !btn || !label) return;

  let text = `Menampilkan ${weeksLoaded} minggu terakhir`;
  if(weekRangeNote.text) text += ` · ${weekRangeNote.text}`;
  info.textContent = text;
  info.classList.toggle("error", !!weekRangeNote.error);

  const atMax = weeksLoaded >= MAX_WEEKS;
  btn.disabled = !dataReady || loadingOlder || atMax;
  if(loadingOlder){
    label.textContent = "Memuat...";
  } else if(atMax){
    label.textContent = `Batas ${MAX_WEEKS} minggu tercapai`;
  } else {
    label.textContent = `Muat ${Math.min(WEEKS_STEP, MAX_WEEKS - weeksLoaded)} minggu lebih lama`;
  }
}

async function loadOlderWeeks(){
  if(!dataReady || loadingOlder || weeksLoaded >= MAX_WEEKS) return;

  const targetWeeks = Math.min(weeksLoaded + WEEKS_STEP, MAX_WEEKS);
  const weeksBefore = countDistinctWeeks(allSalaryData);

  loadingOlder = true;
  weekRangeNote = { text: "", error: false };
  updateWeekRangeUI();

  let ok = false;
  try {
    const data = await callApi("getTotalSalary", { weeks: targetWeeks });
    if(!Array.isArray(data)) throw new Error((data && data.message) || "Respons server tidak valid");

    allSalaryData = data;
    weeksLoaded = targetWeeks;
    const added = countDistinctWeeks(data) - weeksBefore;
    weekRangeNote = {
      text: added > 0 ? `+${added} minggu baru` : "tidak ada data baru di rentang ini",
      error: false
    };
    ok = true;
  } catch(e){
    console.error("Gagal memuat minggu lebih lama:", e);
    weekRangeNote = { text: "gagal memuat, coba lagi", error: true };
  }

  loadingOlder = false;
  if(ok) populateWeeks();
  else updateWeekRangeUI();
}

function populateWeeks(){
  if (!Array.isArray(allSalaryData)) allSalaryData = [];
  dataReady = true;
  updateWeekRangeUI();

  if(!weekSelectTS){
    weekSelectTS = new TomSelect("#weekSelect", {
      create: false,
      controlInput: null,
      onChange: () => { renderTable(); }
    });
  }

  const previousSelectedValue = weekSelectTS.getValue();

  const weeks = {};
  allSalaryData.forEach(i => { if (!i.week) return; weeks[i.week] = true; });
  const weekKeys = Object.keys(weeks).sort((a, b) => {
    const startA = new Date(a.split("|")[0]);
    const startB = new Date(b.split("|")[0]);
    return startB - startA;
  });
  const today = new Date();
  today.setHours(0,0,0,0);
  let defaultIndex = 0;

  weekSelectTS.clearOptions();
  weekKeys.forEach((key, index) => {
    const [startStr, endStr] = key.split("|");
    weekSelectTS.addOption({ value: key, text: `${startStr} s/d ${endStr}` });
    if (today >= new Date(startStr) && today <= new Date(endStr)) { defaultIndex = index; }
  });
  weekSelectTS.refreshOptions(false);

  if (weekKeys.length > 0) {
    if (previousSelectedValue && weekKeys.includes(previousSelectedValue)) {
      weekSelectTS.setValue(previousSelectedValue, true);
    } else {
      weekSelectTS.setValue(weekKeys[defaultIndex], true);
    }
    renderTable();
  }
}

async function renderTable(){
  const week = weekSelectTS ? weekSelectTS.getValue() : "";
  if(!week) return;

  const filtered = allSalaryData.filter(x => x.week === week);
  const totalDuty = filtered.reduce((a,b)=>a + (Number(b.duty) || 0), 0);
  const totalInvoice = filtered.reduce((a,b)=>a + (Number(b.invoice) || 0), 0);

  document.getElementById("totalDuty").innerText = "$KK " + totalDuty.toLocaleString("id-ID");
  document.getElementById("totalInvoice").innerText = "$KK " + totalInvoice.toLocaleString("id-ID");

  const totalWeek = totalDuty + totalInvoice;
  const paidAmount = filtered.filter(x => x.paid && x.paid !== "UNPAID").reduce((a,b)=>a + (Number(b.duty) || 0) + (Number(b.invoice) || 0), 0);
  const sisaWeek = totalWeek - paidAmount;

  document.getElementById("totalWeek").innerText = "$KK " + totalWeek.toLocaleString("id-ID");
  document.getElementById("sisaWeek").innerText = "$KK " + sisaWeek.toLocaleString("id-ID");

  const top3 = [...filtered].sort((a,b)=>(Number(b.duty) + Number(b.invoice)) - (Number(a.duty) + Number(a.invoice))).slice(0,3);
  window._top3Cache = top3;
  window._top3Week = week;
  
  document.getElementById("topGaji").innerHTML = top3.map((x,i)=>`
    <div class="top-rank-item">
      <span>${["🥇","🥈","🥉"][i] || ""} ${escapeHtml(x.nama)}</span> 
      <span style="font-weight:700; color:#facc15">$KK ${(Number(x.duty) + Number(x.invoice)).toLocaleString("id-ID")}</span>
    </div>
  `).join("");

  const tbody = document.getElementById("tbody");
  const staffNames = financeStaffList.map(s => s.name);
  const STATUS_OPTIONS = ["UNPAID", ...staffNames];
  const STATUS_ORDER = { "UNPAID": 0 };
  staffNames.forEach((n, i) => { STATUS_ORDER[n] = i + 1; });
  const STATUS_LABELS = { "UNPAID": "Unpaid" };
  staffNames.forEach(n => { STATUS_LABELS[n] = n.charAt(0) + n.slice(1).toLowerCase(); });

  const sorted = [...filtered].sort((a, b) => {
    const rankA = STATUS_ORDER[a.paid] ?? 0;
    const rankB = STATUS_ORDER[b.paid] ?? 0;
    if (rankA !== rankB) return rankA - rankB;
    return a.nama.localeCompare(b.nama);
  });

  tbody.innerHTML = sorted.map(x=>{
    const duty = Number(x.duty) || 0;
    const invoice = Number(x.invoice) || 0;
    const total = duty + invoice;

    const currentStatus = x.paid || "UNPAID";
    const optionsForRow = STATUS_OPTIONS.includes(currentStatus) ? STATUS_OPTIONS : [...STATUS_OPTIONS, currentStatus];
    const rowClass = currentStatus === "UNPAID" ? "row-unpaid" : "";
    const optionsHtml = optionsForRow.map(opt =>
      `<option value="${opt}" ${opt === currentStatus ? "selected" : ""}>${STATUS_LABELS[opt] || (opt.charAt(0) + opt.slice(1).toLowerCase())}</option>`
    ).join("");
    return `
      <tr class="${rowClass}">
        <td style="font-weight:600; color:#ffffff;">${escapeHtml(x.nama)}</td>
        <td>$KK ${duty.toLocaleString("id-ID")}</td>
        <td>$KK ${invoice.toLocaleString("id-ID")}</td>
        <td><b style="color:#ef4444">$KK ${total.toLocaleString("id-ID")}</b></td>
        <td>
          <select class="status-select ${getStatusColorClass(currentStatus)}" data-prev-value="${currentStatus}" onchange="markPaid('${x.user_id}','${x.week}', this.value, this)">${optionsHtml}</select>
        </td>
      </tr>
    `;
  }).join("");
}

window.addEventListener("load", () => {
  lucide.createIcons();
  const isLoggedIn = sessionStorage.getItem(ADMIN_GATE_KEY);
  if(isLoggedIn === "true"){
    document.getElementById("loginCard").classList.add("hidden");
    document.getElementById("adminPanel").classList.remove("hidden");
    document.getElementById("fabStaff").classList.add("show");
    document.getElementById("navbar").style.display = "flex";
    loadFinanceStaff().then(() => requestAnimationFrame(loadData));
  }
});

async function markPaid(userId, week, status, element){
  if(element) element.disabled = true;
  const previousValue = element ? element.dataset.prevValue || "UNPAID" : null;

  try {
    await callApi("updatePaidStatus", { user_id: userId, week: week, status: status });

    const cached = localStorage.getItem(CACHE_KEY_SALARY);
    if(cached){
      let parsed = null;
      try { parsed = JSON.parse(cached); } catch(e){ localStorage.removeItem(CACHE_KEY_SALARY); }
      if(parsed?.data){
        parsed.data = parsed.data.map(i => 
          (String(i.user_id) === String(userId) && i.week === week) 
            ? { ...i, paid: status } 
            : i
        );
      }
      parsed.time = Date.now();
      localStorage.setItem(CACHE_KEY_SALARY, JSON.stringify(parsed));
    }
    allSalaryData = allSalaryData.map(i =>
      (String(i.user_id) === String(userId) && i.week === week)
        ? { ...i, paid: status }
        : i
    );
    if(element){
      element.className = `status-select ${getStatusColorClass(status)}`;
      element.dataset.prevValue = status;
      element.disabled = false;
    }
    requestAnimationFrame(renderTable);
  } catch(err) {
    console.error("Gagal memperbarui status:", err);
    alert("Koneksi bermasalah. Gagal mengubah status pembayaran.");
    if(element){ element.disabled = false; element.value = previousValue; }
  }
}

function formatTopSalaryHeader(weekKey){
  const months = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
  if(!weekKey || !weekKey.includes("|")) return "TOP SALARY";

  const [startStr, endStr] = weekKey.split("|");
  const start = new Date(startStr);
  const end = new Date(endStr);
  if(isNaN(start) || isNaN(end)) return "TOP SALARY";

  let header;
  if(start.getFullYear() !== end.getFullYear()){
    header = `Top Salary ${start.getDate()} ${months[start.getMonth()]} ${start.getFullYear()} - ${end.getDate()} ${months[end.getMonth()]} ${end.getFullYear()}`;
  } else if(start.getMonth() !== end.getMonth()){
    header = `Top Salary ${start.getDate()} ${months[start.getMonth()]} - ${end.getDate()} ${months[end.getMonth()]} ${end.getFullYear()}`;
  } else {
    header = `Top Salary ${start.getDate()} - ${end.getDate()} ${months[end.getMonth()]} ${end.getFullYear()}`;
  }
  return header.toUpperCase();
}

function copyTop3(){
  const top3 = window._top3Cache || [];
  const header = formatTopSalaryHeader(window._top3Week);
  const lines = top3.map((x, i) => `${i+1}. ${x.nama}`);
  const text = [header, ...lines].join("\n");

  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById("copyTop3Btn");
    const original = btn.innerHTML;
    btn.innerHTML = "Tersalin!";
    setTimeout(() => {
      btn.innerHTML = original;
      if(window.lucide) lucide.createIcons();
    }, 1500);
  });
}

function openStaffModal(){
  document.getElementById("staffModal").classList.add("active");
  document.getElementById("staffFormStatus").innerText = "";
  document.getElementById("newStaffName").value = "";
  openColorPopoverId = null;
  renderStaffList();
}

function closeStaffModal(){
  document.getElementById("staffModal").classList.remove("active");
}

let openColorPopoverId = null;

function renderStaffList(){
  const container = document.getElementById("staffList");
  if(!financeStaffList.length){
    container.innerHTML = `<div class="staff-empty">Belum ada staff finance aktif</div>`;
    return;
  }
  container.innerHTML = financeStaffList.map(s => `
    <div class="staff-item">
      <div class="staff-item-top">
        <span>${escapeHtml(s.name.charAt(0) + s.name.slice(1).toLowerCase())}</span>
        <div class="staff-item-actions">
          <div class="color-trigger-wrap">
            <button type="button" class="color-trigger color-swatch-${s.color}" title="Ganti warna" aria-label="Ganti warna" onclick="toggleColorPopover(${s.id}, this)"></button>
            <div class="color-popover" id="colorPopover-${s.id}">
              ${FINANCE_STAFF_COLORS.map(c => `
                <button type="button" class="color-swatch color-swatch-${c}${c === s.color ? " active" : ""}" title="${c}" aria-label="${c}" onclick="changeFinanceStaffColor(${s.id}, '${c}', this)"></button>
              `).join("")}
            </div>
          </div>
          <button onclick="submitDeactivateFinanceStaff(${s.id}, this)">Nonaktifkan</button>
        </div>
      </div>
    </div>
  `).join("");
}

function toggleColorPopover(id, triggerEl){
  const popover = document.getElementById(`colorPopover-${id}`);
  if(!popover) return;
  const isOpen = popover.classList.contains("open");

  document.querySelectorAll(".color-popover.open").forEach(p => p.classList.remove("open"));

  if(!isOpen){
    popover.classList.add("open");
    openColorPopoverId = id;
  } else {
    openColorPopoverId = null;
  }
}

document.addEventListener("click", (e) => {
  if(openColorPopoverId === null) return;
  const openPopover = document.getElementById(`colorPopover-${openColorPopoverId}`);
  if(!openPopover) return;
  const wrap = openPopover.closest(".color-trigger-wrap");
  if(wrap && !wrap.contains(e.target)){
    openPopover.classList.remove("open");
    openColorPopoverId = null;
  }
});

async function changeFinanceStaffColor(id, color, btnEl){
  const popover = btnEl.closest(".color-popover");
  const swatches = popover ? popover.querySelectorAll(".color-swatch") : [];
  swatches.forEach(b => b.disabled = true);

  try {
    const res = await callApi("updateFinanceStaffColor", { id, color });
    if(res && res.success){
      const staff = financeStaffList.find(s => s.id === id);
      if(staff) staff.color = color;
      swatches.forEach(b => b.classList.remove("active"));
      btnEl.classList.add("active");

      const wrap = popover ? popover.closest(".color-trigger-wrap") : null;
      const trigger = wrap ? wrap.querySelector(".color-trigger") : null;
      if(trigger){
        FINANCE_STAFF_COLORS.forEach(c => trigger.classList.remove(`color-swatch-${c}`));
        trigger.classList.add(`color-swatch-${color}`);
      }
      if(popover) popover.classList.remove("open");
      openColorPopoverId = null;

      renderTable();
    } else {
      alert((res && res.message) || "Gagal mengubah warna staff.");
    }
  } catch(e){
    alert("Koneksi bermasalah, coba lagi.");
  } finally {
    swatches.forEach(b => b.disabled = false);
  }
}

async function submitAddFinanceStaff(){
  const input = document.getElementById("newStaffName");
  const statusEl = document.getElementById("staffFormStatus");
  const name = input.value.trim();

  if(!name){
    statusEl.style.color = "var(--accent-red-light)";
    statusEl.innerText = "Nama tidak boleh kosong.";
    return;
  }
  if(name.toUpperCase() === "UNPAID"){
    statusEl.style.color = "var(--accent-red-light)";
    statusEl.innerText = "Nama tidak boleh 'Unpaid'.";
    return;
  }
  const alreadyActive = financeStaffList.some(s => s.name === name.toUpperCase());
  if(alreadyActive){
    statusEl.style.color = "var(--accent-red-light)";
    statusEl.innerText = "Nama tersebut sudah ada dan masih aktif.";
    return;
  }

  statusEl.style.color = "var(--muted)";
  statusEl.innerText = "Menyimpan...";

  try {
    const res = await callApi("addFinanceStaff", { name });
    if(res && res.success){
      input.value = "";
      statusEl.style.color = "var(--accent-emerald-light)";
      statusEl.innerText = "Berhasil ditambahkan.";
      await loadFinanceStaff();
      renderStaffList();
      renderTable();
    } else {
      statusEl.style.color = "var(--accent-red-light)";
      statusEl.innerText = (res && res.message) || "Gagal menambahkan nama.";
    }
  } catch(e){
    statusEl.style.color = "var(--accent-red-light)";
    statusEl.innerText = "Koneksi bermasalah, coba lagi.";
  }
}

async function submitDeactivateFinanceStaff(id, buttonEl){
  if(!confirm("Nonaktifkan staff ini? Riwayat status bayar lama yang sudah pakai nama ini tidak akan berubah.")) return;

  if(buttonEl) buttonEl.disabled = true;
  try {
    const res = await callApi("deactivateFinanceStaff", { id });
    if(res && res.success){
      await loadFinanceStaff();
      renderStaffList();
      renderTable();
    } else {
      alert((res && res.message) || "Gagal menonaktifkan staff.");
      if(buttonEl) buttonEl.disabled = false;
    }
  } catch(e){
    alert("Koneksi bermasalah, coba lagi.");
    if(buttonEl) buttonEl.disabled = false;
  }
}
