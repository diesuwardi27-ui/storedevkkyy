import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, sendPasswordResetEmail, signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, setDoc, getDoc, collection, addDoc, getDocs, updateDoc, deleteDoc, query, where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = id => document.getElementById(id);
const modal=$("authModal"), form=$("authForm");
let mode="login", currentUser=null;
const configReady = firebaseConfig.apiKey !== "ISI_API_KEY_FIREBASE" &&
                    firebaseConfig.projectId !== "ISI_PROJECT_ID";
let auth,db;
if(configReady){
  const app=initializeApp(firebaseConfig); auth=getAuth(app); db=getFirestore(app);
}else{
  console.warn("Isi firebase-config.js dengan konfigurasi Firebase milikmu.");
  $("authMessage").textContent="Konfigurasi Firebase belum diisi. Masukkan Firebase Web App config agar login dan pendaftaran bisa digunakan.";
}
function showAuth(){modal.classList.add("show"); if(!currentUser)document.body.classList.remove("authenticated")}
function hideAuth(){if(!currentUser)return;modal.classList.remove("show")}
// Login adalah halaman pertama. Seluruh toko dikunci sampai Firebase mengonfirmasi sesi pengguna.
showAuth();
$("openAuth").addEventListener("click",showAuth);
$("closeAuth")?.addEventListener("click",hideAuth);
modal.addEventListener("click",e=>{if(e.target===modal)hideAuth()});
function setMode(next){
  mode=next;
  $("authTitle").textContent=mode==="register"?"Buat akun":"Masuk akun";
  $("authSubmit").textContent=mode==="register"?"Daftar":"Masuk";
  $("authNameWrap").hidden=mode!=="register";
  $("authPassword").hidden=false;
  $("forgotPassword").hidden=mode!=="login";
  $("toggleAuth").textContent=mode==="register"?"Sudah punya akun? Masuk":"Belum punya akun? Daftar";
}
$("toggleAuth").addEventListener("click",()=>setMode(mode==="login"?"register":"login"));
$("promoRegister")?.addEventListener("click",()=>{setMode("register");$("authName").focus();});
$("forgotPassword").addEventListener("click",async()=>{
  if(!configReady)return alert("Isi Firebase config terlebih dahulu.");
  const email=$("authEmail").value.trim();if(!email)return alert("Isi email terlebih dahulu.");
  try{await sendPasswordResetEmail(auth,email);alert("Link reset kata sandi dikirim ke email kamu.");}
  catch(e){alert("Gagal mengirim reset: "+e.message);}
});
form.addEventListener("submit",async e=>{
  e.preventDefault();
  if(!configReady)return alert("Firebase belum dikonfigurasi. Isi firebase-config.js terlebih dahulu.");
  const email=$("authEmail").value.trim(),password=$("authPassword").value;
  try{
    if(mode==="register"){
      const name=$("authName").value.trim();
      const cred=await createUserWithEmailAndPassword(auth,email,password);
      if(name)await updateProfile(cred.user,{displayName:name});
      await setDoc(doc(db,"users",cred.user.uid),{displayName:name,email,role:"customer",createdAt:serverTimestamp()});
      alert("Akun berhasil dibuat.");
    }else{await signInWithEmailAndPassword(auth,email,password);alert("Berhasil masuk.");}
  }catch(err){alert("Autentikasi gagal: "+err.message);}
});
$("logoutButton").addEventListener("click",async()=>{if(auth)await signOut(auth)});
onAuthStateChangedSafe();
function onAuthStateChangedSafe(){
  if(!configReady)return;
  onAuthStateChanged(auth,async user=>{
    currentUser=user;
    if(user){
      document.body.classList.add("authenticated");
      hideAuth();
      $("authTitle").textContent="Akun kamu";
      $("authMessage").textContent="Kamu sudah masuk.";
      form.hidden=true;$("accountArea").hidden=false;
      $("accountEmail").textContent=user.email||"";
      let role="customer";
      try{const snap=await getDoc(doc(db,"users",user.uid));if(snap.exists())role=snap.data().role||"customer";}catch(e){}
      $("adminNotice").textContent=role==="admin"?"Akses admin aktif.":""; 
      await loadCustomerOrders();
      await loadAdmin();
      $("openAuth").textContent="Akun";
    }else{
      document.body.classList.remove("authenticated");
      showAuth();
      $("adminPanel").hidden=true;
      $("customerOrders").innerHTML="Masuk untuk melihat pesanan.";
      form.hidden=false;$("accountArea").hidden=true;setMode("login");
      $("authMessage").textContent="Masuk untuk melihat akun dan pesananmu.";
    }
  });
}

function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function rupiah(n){return "Rp"+Number(n||0).toLocaleString("id-ID");}

async function loadCustomerOrders(){
  if(!db||!currentUser)return;
  const box=$("customerOrders");
  try{
    const snap=await getDocs(query(collection(db,"orders"),where("userId","==",currentUser.uid)));
    const orders=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(b.createdAt?.seconds||b.createdAt||"").localeCompare(String(a.createdAt?.seconds||a.createdAt||"")));
    if(!orders.length){box.innerHTML='<p class="muted-note">Belum ada pesanan. Pesanan yang sudah dibayar akan muncul di sini.</p>';return;}
    box.innerHTML=orders.map(o=>{
      const delivered=o.fulfillmentStatus==="completed";
      return `<article class="customer-order"><div class="order-head"><b>${escapeHtml(o.orderId||o.id)}</b><span class="order-state ${delivered?'done':''}">${delivered?'Hasil tersedia':escapeHtml(o.status||'Menunggu')}</span></div><p>${escapeHtml((o.items||[]).map(x=>x.name+" ×"+x.qty).join(", ")||"Pesanan digital/jasa")} · ${rupiah(o.total)}</p>${delivered?`<div class="delivery-result"><h4>Hasil pesanan</h4>${o.loginUrl?`<p><b>Link login:</b> <a href="${escapeHtml(o.loginUrl)}" target="_blank" rel="noopener">${escapeHtml(o.loginUrl)}</a></p>`:""}${o.username?`<p><b>Username:</b> ${escapeHtml(o.username)}</p>`:""}${o.password?`<p><b>Password:</b> <span class="secret-value">${escapeHtml(o.password)}</span></p>`:""}${o.resultText?`<p><b>Detail / hasil jasa:</b><br>${escapeHtml(o.resultText).replace(/\n/g,"<br>")}</p>`:""}${o.attachmentUrl?`<p><a class="result-download" href="${escapeHtml(o.attachmentUrl)}" target="_blank" rel="noopener">Buka / Download hasil</a></p>`:""}${o.adminNote?`<p><b>Catatan:</b> ${escapeHtml(o.adminNote)}</p>`:""}</div>`:`<small>Status pengerjaan: ${escapeHtml(o.workStatus||'Menunggu diproses admin')}</small>`}</article>`;
    }).join("");
  }catch(e){box.textContent="Gagal memuat pesanan: "+e.message;}
}

async function loadAdmin(){
  if(!db || !currentUser) return;
  const userSnap=await getDoc(doc(db,"users",currentUser.uid));
  if(!userSnap.exists() || userSnap.data().role!=="admin"){$("adminPanel").hidden=true; return;}
  $("adminPanel").hidden=false;
  const [ordersSnap,productsSnap,vouchersSnap]=await Promise.all([getDocs(collection(db,"orders")),getDocs(collection(db,"products")),getDocs(collection(db,"vouchers"))]);
  const orders=ordersSnap.docs.map(d=>({id:d.id,...d.data()}));
  const products=productsSnap.docs.map(d=>({id:d.id,...d.data()}));
  const vouchers=vouchersSnap.docs.map(d=>({id:d.id,...d.data()}));
  $("adminOrderCount").textContent=orders.length;
  $("adminPendingCount").textContent=orders.filter(o=>o.status==="pending").length;
  $("adminProductCount").textContent=products.length;
  $("adminCompletedCount").textContent=orders.filter(o=>o.fulfillmentStatus==="completed" || o.status==="completed").length;
  $("adminRevenue").textContent=rupiah(orders.filter(o=>["paid","processing","completed"].includes(o.status)).reduce((sum,o)=>sum+Number(o.total||0),0));
  $("adminVouchers").innerHTML=vouchers.length?vouchers.map(v=>`<div class="admin-row"><div><b>${escapeHtml(v.code||v.id)}</b><small>${v.type==="percent"?`${v.value}%`:`${rupiah(v.value)}`} · ${v.active?"Aktif":"Nonaktif"}${v.expiresAt?` · s.d. ${escapeHtml(v.expiresAt)}`:""}</small></div><button type="button" data-delete-voucher="${v.id}">Hapus</button></div>`).join(""):"Belum ada voucher.";
  $("adminOrders").innerHTML=orders.length?orders.map(o=>`<article class="admin-order-card"><div class="admin-row"><div><b>${escapeHtml(o.orderId||o.id)}</b><small>${escapeHtml(o.email||"")} · ${rupiah(o.total)} · Pembayaran: ${escapeHtml(o.status||"pending")}</small><small>Item: ${escapeHtml((o.items||[]).map(x=>x.name).join(", "))}</small></div><select data-order-status="${o.id}"><option value="pending" ${o.status==="pending"?"selected":""}>Menunggu bayar</option><option value="paid" ${o.status==="paid"?"selected":""}>Sudah dibayar</option><option value="processing" ${o.status==="processing"?"selected":""}>Diproses</option><option value="cancelled" ${o.status==="cancelled"?"selected":""}>Dibatalkan</option></select></div><form class="fulfillment-form" data-fulfill="${o.id}"><h4>Kirim akun / hasil jasa</h4><label>Link login / link hasil<input name="loginUrl" type="url" value="${escapeHtml(o.loginUrl||"")}" placeholder="https://..."></label><div class="fulfillment-grid"><label>Username<input name="username" value="${escapeHtml(o.username||"")}" placeholder="Username / email"></label><label>Password sementara<input name="password" value="${escapeHtml(o.password||"")}" placeholder="Password akun"></label></div><label>Detail hasil / instruksi<textarea name="resultText" rows="3" placeholder="Detail akun, konfigurasi, atau hasil pengerjaan...">${escapeHtml(o.resultText||"")}</textarea></label><label>Link download script (MediaFire)<input name="attachmentUrl" type="url" value="${escapeHtml(o.attachmentUrl||"")}" placeholder="https://www.mediafire.com/file/..."></label><label>Catatan untuk customer<input name="adminNote" value="${escapeHtml(o.adminNote||"")}" placeholder="Contoh: segera ganti password setelah login"></label><label>Status pengerjaan<select name="workStatus"><option value="Menunggu diproses" ${o.workStatus==="Menunggu diproses"?"selected":""}>Menunggu diproses</option><option value="Diproses" ${o.workStatus==="Diproses"?"selected":""}>Diproses</option><option value="Revisi" ${o.workStatus==="Revisi"?"selected":""}>Revisi</option><option value="Selesai" ${o.workStatus==="Selesai"?"selected":""}>Selesai</option></select></label><button class="btn btn-primary" type="submit">Simpan & Kirim ke Customer</button></form></article>`).join(""):"Belum ada pesanan.";
  $("adminProducts").innerHTML=products.length?products.map(p=>`<div class="admin-row"><div><b>${escapeHtml(p.name||"Produk")}</b><small>${escapeHtml(p.category||"")} · ${rupiah(p.price)}</small></div><button data-delete-product="${p.id}">Hapus</button></div>`).join(""):"Belum ada produk di Firestore.";
}

window.devkyyyValidateVoucher=async(code)=>{
  if(!db)return {ok:false,message:"Database belum siap."};
  try{const snap=await getDoc(doc(db,"vouchers",code));if(!snap.exists())return {ok:false,message:"Kode voucher tidak ditemukan."};const v=snap.data();if(v.active!==true)return {ok:false,message:"Voucher sudah tidak aktif."};if(v.expiresAt && v.expiresAt < new Date().toISOString().slice(0,10))return {ok:false,message:"Voucher sudah kedaluwarsa."};const value=Number(v.value||0);if(value<=0)return {ok:false,message:"Voucher tidak valid."};return {ok:true,voucher:{type:v.type==="fixed"?"fixed":"percent",value:Math.min(value,v.type==="percent"?100:Number.MAX_SAFE_INTEGER)}};}catch(e){return {ok:false,message:"Gagal memeriksa voucher: "+e.message};}
};
$("voucherForm")?.addEventListener("submit",async e=>{e.preventDefault();if(!db||!currentUser)return;const roleSnap=await getDoc(doc(db,"users",currentUser.uid));if(roleSnap.data()?.role!=="admin")return alert("Akses admin ditolak.");const code=$("voucherCode").value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g,"");const type=$("voucherType").value;const value=Number($("voucherValue").value);const expiresAt=$("voucherExpiry").value;if(!code||value<=0)return alert("Kode dan nilai voucher wajib diisi.");if(type==="percent"&&value>100)return alert("Diskon persentase maksimal 100%.");await setDoc(doc(db,"vouchers",code),{code,type,value,expiresAt,active:true,createdAt:serverTimestamp()});e.target.reset();await loadAdmin();alert("Voucher berhasil dibuat.");});
$("adminVouchers")?.addEventListener("click",async e=>{const id=e.target.dataset.deleteVoucher;if(!id)return;if(!confirm("Hapus voucher ini?"))return;const roleSnap=await getDoc(doc(db,"users",currentUser.uid));if(roleSnap.data()?.role!=="admin")return alert("Akses admin ditolak.");await deleteDoc(doc(db,"vouchers",id));await loadAdmin();});
$("refreshAdmin")?.addEventListener("click",()=>loadAdmin().catch(e=>alert(e.message)));
$("adminProductForm")?.addEventListener("submit",async e=>{
  e.preventDefault();if(!db||!currentUser)return;
  const roleSnap=await getDoc(doc(db,"users",currentUser.uid));
  if(roleSnap.data()?.role!=="admin")return alert("Akses admin ditolak.");
  const product={name:$("newProductName").value.trim(),category:$("newProductCategory").value,price:Number($("newProductPrice").value),description:$("newProductDesc").value.trim(),active:true,createdAt:serverTimestamp()};
  await addDoc(collection(db,"products"),product);e.target.reset();await loadAdmin();alert("Produk berhasil ditambahkan.");
});
$("adminOrders")?.addEventListener("submit",async e=>{
  const formEl=e.target.closest("form[data-fulfill]");if(!formEl)return;e.preventDefault();
  const roleSnap=await getDoc(doc(db,"users",currentUser.uid));if(roleSnap.data()?.role!=="admin")return alert("Akses admin ditolak.");
  const fd=new FormData(formEl);const workStatus=String(fd.get("workStatus")||"Menunggu diproses");
  const data={loginUrl:String(fd.get("loginUrl")||"").trim(),username:String(fd.get("username")||"").trim(),password:String(fd.get("password")||"").trim(),resultText:String(fd.get("resultText")||"").trim(),attachmentUrl:String(fd.get("attachmentUrl")||"").trim(),adminNote:String(fd.get("adminNote")||"").trim(),workStatus,updatedAt:serverTimestamp()};
  if(data.attachmentUrl&&!/^https:\/\//i.test(data.attachmentUrl))return alert("Link file harus menggunakan HTTPS.");
  if(data.loginUrl&&!/^https:\/\//i.test(data.loginUrl))return alert("Link login harus menggunakan HTTPS.");
  if(workStatus==="Selesai"){
    const orderSnap=await getDoc(doc(db,"orders",formEl.dataset.fulfill));
    if(!orderSnap.exists()||!['paid','processing','completed'].includes(orderSnap.data().status))return alert("Pesanan belum berstatus sudah dibayar. Verifikasi pembayaran dahulu.");
    data.status="completed";data.fulfillmentStatus="completed";data.deliveredAt=serverTimestamp();
  }else{data.fulfillmentStatus="in_progress";if(workStatus==="Diproses")data.status="processing";}
  await updateDoc(doc(db,"orders",formEl.dataset.fulfill),data);
  await loadAdmin();await loadCustomerOrders();alert(workStatus==="Selesai"?"Hasil berhasil dikirim. Customer bisa melihatnya di Pesanan Saya.":"Progress pesanan berhasil disimpan.");
});

$("adminOrders")?.addEventListener("change",async e=>{
  const id=e.target.dataset.orderStatus;if(!id)return;
  const roleSnap=await getDoc(doc(db,"users",currentUser.uid));
  if(roleSnap.data()?.role!=="admin")return alert("Akses admin ditolak.");
  await updateDoc(doc(db,"orders",id),{status:e.target.value,updatedAt:serverTimestamp()});
  await loadAdmin();
  await loadCustomerOrders();
});
$("adminProducts")?.addEventListener("click",async e=>{
  const id=e.target.dataset.deleteProduct;if(!id)return;
  if(!confirm("Hapus produk ini?"))return;
  const roleSnap=await getDoc(doc(db,"users",currentUser.uid));
  if(roleSnap.data()?.role!=="admin")return alert("Akses admin ditolak.");
  await deleteDoc(doc(db,"products",id));await loadAdmin();
});
window.devkyyySaveOrder = async (order) => {
  if(!configReady || !db || !currentUser) throw new Error("Login Firebase diperlukan sebelum checkout.");
  const duplicate = await getDocs(query(collection(db,"orders"),where("orderId","==",order.orderId)));
  if(!duplicate.empty) throw new Error("Nomor pesanan sudah pernah tersimpan. Muat ulang dan coba lagi.");
  const ref = await addDoc(collection(db,"orders"),{
    ...order, userId:currentUser.uid, email:currentUser.email || "", status:"pending",
    paymentProvider:"kipay", createdAt:serverTimestamp(), updatedAt:serverTimestamp()
  });
  await loadCustomerOrders();
  return ref.id;
};
