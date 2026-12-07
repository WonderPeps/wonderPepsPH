(() => {
 const form = document.getElementById('checkoutForm');
 const remember = document.getElementById('rememberGuestInfo');
 const status = document.getElementById('guestSaveStatus');
 const key = 'wonderpeps.guest.checkout.v1';
 const fields = ['name','username','phone','email','province','city','barangay','zipcode','street'];
 const address = ['province','city','barangay'];
 function storage(kind, action, value) { try { const s = window[kind]; if(action==='get') return JSON.parse(s.getItem(key)); if(action==='set') s.setItem(key, JSON.stringify(value)); else s.removeItem(key); return true; } catch { return null; } }
 function read(){return storage('sessionStorage','get') || storage('localStorage','get');}
 remember.checked = !!storage('localStorage','get');
 function restoreBasic(){const data=read(); if(!data)return; for(const n of fields.filter(n=>!address.includes(n))) form.elements[n].value=typeof data[n]==='string'?data[n]:'';}
 function save(){if(api.restoring)return; const data=Object.fromEntries(fields.map(n=>[n,form.elements[n].value])); const ok=storage('sessionStorage','set',data); const persistent=remember.checked?storage('localStorage','set',data):storage('localStorage','remove'); status.textContent=remember.checked?(persistent?'Information remembered on this device.':'Browser storage unavailable.'):(ok?'Draft saved in this tab.':'Browser storage unavailable.');}
 const api={read,restoreBasic,restoring:false,complete(){if(remember.checked)save(); storage('sessionStorage','remove'); if(!remember.checked)storage('localStorage','remove');}};
 window.guestCheckoutSave=api;
 restoreBasic();
 form.addEventListener('input',e=>{if(fields.includes(e.target.name))save();});
 form.addEventListener('change',e=>{if(fields.includes(e.target.name))queueMicrotask(save);});
 remember.addEventListener('change',save);
 document.getElementById('clearGuestInfo').addEventListener('click',()=>{storage('sessionStorage','remove');storage('localStorage','remove');remember.checked=false;for(const n of fields){form.elements[n].value='';form.elements[n].setCustomValidity('');} window.restoreGuestAddress?.();status.textContent='Saved information cleared.';});
})();
