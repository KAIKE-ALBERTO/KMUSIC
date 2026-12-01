(() => {
  const gate=document.getElementById('authGate');
  const form=document.getElementById('authForm');
  const error=document.getElementById('authError');
  const submit=document.getElementById('authSubmit');
  const title=document.getElementById('authTitle');
  const switchBtn=document.getElementById('authSwitch');
  const library=window.kmusicLibrary;
  const avatarBtn=document.getElementById('accountAvatarBtn');
  const avatarInput=document.getElementById('accountAvatarInput');
  const avatarImg=document.getElementById('accountAvatarImg');
  const avatarPlaceholder=document.getElementById('accountAvatarPlaceholder');
  const googleDiv=document.getElementById('googleSignInDiv');
  const googleDivider=document.getElementById('authDivider');
  const googleError=document.getElementById('googleAuthError');
  let googleBusy=false;
  function displayAvatar(image){
    avatarImg.hidden=!image;
    avatarPlaceholder.hidden=!!image;
    avatarImg.src=image||'/assets/kmusic-mark.svg';
  }
  avatarBtn.onclick=()=>{if(active) avatarInput.click();};
  avatarInput.onchange=async()=>{
    const file=avatarInput.files?.[0];
    if(!file)return;
    if(file.size>4*1024*1024){alert('Escolha uma imagem de até 4 MB.');avatarInput.value='';return;}
    const form=new FormData();form.append('photo',file);
    avatarBtn.disabled=true;
    try{
      const response=await fetch('/api/me/avatar',{method:'POST',body:form,credentials:'same-origin'});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Não foi possível salvar a foto.');
      displayAvatar(data.image);
    }catch(err){alert(err.message);}finally{avatarInput.value='';avatarBtn.disabled=false;}
  };
  const legacy=library.accountSnapshot();
  let register=false, saving=Promise.resolve(), active=false, epoch=0;
  const fields = { [library.STORAGE_KEYS.LIKED]:'likedTracks',
    [library.STORAGE_KEYS.PLAYLISTS]:'playlists', [library.STORAGE_KEYS.HISTORY]:'history',
    [library.STORAGE_KEYS.SEARCHES]:'recentSearches', [library.STORAGE_KEYS.FOLLOWED]:'followedArtists' };
  const timers=new Map();
  async function request(path,body) {
    const options={credentials:'same-origin',cache:'no-store'};
    if(body!==undefined){options.method='POST';options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body);}
    const res=await fetch(path,options);
    const data=await res.json().catch(()=>({}));
    if(!res.ok) throw new Error(data.error||('HTTP '+res.status));
    return data;
  }
  async function save(patch,version) {
    if(!active || version!==epoch)return;
    saving=saving.catch(()=>{}).then(async ()=>{
      if(!active || version!==epoch)return;
      const res=await fetch('/api/me/library',{method:'PATCH',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)});
      if(!res.ok){const data=await res.json().catch(()=>({}));throw Error(data.error||'Erro ao salvar biblioteca');}
    });
    return saving;
  }
  library.subscribe((event,payload)=>{
    if(!active||event!=='change')return;
    const field=fields[payload.key];
    if(!field)return;
    if(timers.has(field))clearTimeout(timers.get(field));
    const version=epoch;
    timers.set(field,setTimeout(()=>{
      save({[field]:payload.data},version).catch(e=>{error.textContent='Falha ao sincronizar: '+e.message;});
      if(field==='likedTracks')save({likedTrackIds:library.likedTracks.map(t=>String(t.videoId||t.id||''))},version)
       .catch(()=>{});
    },400));
  });
  function redraw(){
    window.navigateView?.('home');
    const selected=document.querySelector('.lib-tab.active');
    if(selected){selected.click();}
  }
  async function enter(user) {
    const response=await request('/api/me/library');
    active=false;epoch++;
    let data=response.library||{};
    const hasRemote=Object.values(data).some(v=>Array.isArray(v)&&v.length);
    const hasLegacy=Object.values(legacy).some(v=>Array.isArray(v)&&v.length);
    const migrationKey='kmusic_legacy_prompted';
    if(!hasRemote&&hasLegacy&&!localStorage.getItem(migrationKey)) {
      localStorage.setItem(migrationKey,'true');
      if(confirm('Encontramos playlists antigas neste navegador. Copiar para esta conta?')) {
        await fetch('/api/me/library',{method:'PATCH',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(legacy),credentials:'same-origin'}).then(async r=>{if(!r.ok)throw Error('Falha ao migrar biblioteca');});
        data=legacy;
        Object.values(library.STORAGE_KEYS).forEach(k=>localStorage.removeItem(k));
      }
    }
    library.applyAccountLibrary(data);
    active=true;error.textContent='';
    gate.hidden=true;
    document.getElementById('accountLabel').textContent='@'+user.username;
    fetch('/api/me/avatar',{credentials:'same-origin'}).then(r=>r.json()).then(data=>{if(active)displayAvatar(data.image);}).catch(()=>{});
    redraw();
    window.kmusicPlayer?.restorePlayback(user.id);
  }
  async function onGoogleCredential(resp) {
    if (!resp?.credential || googleBusy) return;
    googleBusy=true;googleError.textContent='';submit.disabled=true;
    try {
      const data=await request('/api/auth/google',{idToken:resp.credential});
      await enter(data.user);
      form.reset();
    } catch(err) {
      googleError.textContent=err.message;
      try{window.google?.accounts?.id?.disableAutoSelect?.();}catch(_){}
    } finally { googleBusy=false;submit.disabled=false; }
  }
  async function initGoogle() {
    if(!googleDiv)return;
    try {
      const cfg=await request('/api/auth/google/config');
      if(!cfg.enabled||!cfg.clientId)return; // Google desativado: só login local
      if(cfg.originAllowed===false){
        googleError.textContent='Login com Google indisponível neste domínio. Use usuário e senha ou peça para autorizar este endereço no Google Cloud.';
        googleDiv.hidden=true;googleDivider.hidden=true;
        return;
      }
      let tries=0;
      const render=()=>{
        if(!window.google?.accounts?.id){if(tries++<40)setTimeout(render,150);return;}
        try {
          window.google.accounts.id.initialize({
            client_id:cfg.clientId, callback:onGoogleCredential,
            ux_mode:'redirect', auto_select:false, use_fedcm_for_button:true
          });
          googleError.textContent='';
        } catch (initErr) {
          // Origem nao autorizada no Google Cloud e a causa mais comum.
          googleError.textContent='Login com Google indisponível neste domínio. Use usuário e senha ou contate o administrador para autorizar este endereço no Google Cloud.';
          googleDiv.hidden=true;
          googleDivider.hidden=true;
          return;
        }
        window.google.accounts.id.renderButton(googleDiv,{
          theme:'outline', size:'large', text:'continue_with',
          shape:'rectangular', width:320, locale:'pt-BR'
        });
        googleDiv.hidden=false;
        googleDivider.hidden=false;
      };
      render();
    } catch(_) { /* Google é opcional: mantém o login local */ }
  }
  async function restore(){
    try {const data=await request('/api/auth/me');await enter(data.user);}
    catch { gate.hidden=false;active=false; }
  }
  switchBtn.onclick=()=>{
    register=!register;
    title.textContent=register?'Crie sua conta':'Sua música. Seu espaço.';
    submit.textContent=register?'Criar minha conta':'Entrar';
    switchBtn.textContent=register?'Já tem conta? Entrar':'Ainda não tem conta? Criar uma conta';
    error.textContent='';
  };
  form.onsubmit=async e=>{
    e.preventDefault();error.textContent='';submit.disabled=true;
    try {
      const user=document.getElementById('authUsername').value.trim();
      const password=document.getElementById('authPassword').value;
      const data=await request(register?'/api/auth/register':'/api/auth/login',{username:user,password});
      await enter(data.user);
      form.reset();
    }catch(err){error.textContent=err.message;}
    finally{submit.disabled=false;}
  };
  document.getElementById('accountLogoutBtn').onclick=async()=>{
    for(const timer of timers.values())clearTimeout(timer);
    timers.clear();
    try{await saving.catch(()=>{});await request('/api/auth/logout',{});}catch{}
    active=false;epoch++;
    try{window.google?.accounts?.id?.disableAutoSelect?.();}catch(_){}
    googleError.textContent='';
    window.kmusicPlayer?.restorePlayback(null);
    library.applyAccountLibrary({});
    document.getElementById('accountLabel').textContent='';
    displayAvatar(null);
    gate.hidden=false;
    redraw();
  };
  if(window.google?.accounts?.id) initGoogle();
  else window.addEventListener('google-library-load',initGoogle,{once:true});
  restore();
})();