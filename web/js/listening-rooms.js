(() => {
  const player = window.kmusicPlayer;
  const dialog = document.getElementById('roomDialog');
  const button = document.getElementById('roomOpen');
  const mobileButton = document.getElementById('roomMobileOpen');
  const status = document.getElementById('roomStatus');
  const invite = document.getElementById('roomInvite');
  const create = document.getElementById('roomCreate');
  const copy = document.getElementById('roomCopy');
  const leave = document.getElementById('roomLeave');
  const discordLabel = document.getElementById('roomDiscordLabel');
  const discordShare = document.getElementById('roomDiscordShare');
  let sharedInvite = null;

  function publishInvite() {
    const value = discordShare.checked && room?.role === 'host' && !room.guest ? room.invite : null;
    if (value === sharedInvite) return;
    sharedInvite = value;
    window.dispatchEvent(new CustomEvent('kmusic-room-share', { detail: value }));
  }
  discordShare.addEventListener('change', publishInvite);
  const join = document.getElementById('roomJoin');
  const joinInput = document.getElementById('roomJoinInput');
  let room;
  let timer;
  let busy = false;
  let syncing = false;
  let queued = false;
  let remote;
  const endpoint = '/api/listening-rooms';
  const token = /^[A-Za-z0-9_-]{22}$/;

  async function request(path = '', method = 'GET', data) {
    const response = await fetch(endpoint + path, {
      method, cache: 'no-store', signal: AbortSignal.timeout(8000),
      ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {})
    });
    if (!response.ok) {
      const error = new Error((await response.json().catch(() => ({}))).error ||
        'O servidor ainda não disponibiliza salas.');
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function render() {
    create.hidden = Boolean(room);
    join.hidden = Boolean(room);
    joinInput.hidden = Boolean(room);
    copy.hidden = room?.role !== 'host';
    invite.hidden = copy.hidden;
    discordLabel.hidden = !window.kmusicDesktop || room?.role !== 'host' || room.guest;
    publishInvite();
    leave.hidden = !room;
    [button, mobileButton].forEach(btn => btn.setAttribute('aria-pressed', String(Boolean(room))));
    invite.value = room?.invite ? new URL('/#ouvir-junto=' + room.invite, location.origin).href : '';
    leave.textContent = room?.role === 'host' ? 'Encerrar sala' : 'Sair da sala';
    status.textContent = room?.role === 'guest' ? 'Na sala. O anfitrião controla a reprodução.'
      : room?.guest ? 'Convidado conectado.' : room ? 'Aguardando seu convidado.' : '';
  }

  function applyRemote() {
    const state = remote?.playback;
    if (!state) return;
    player.applyRoomPlayback(state, () => {
      const elapsed = state.playing ? Math.max(0, remote.serverTime - remote.updated +
        (performance.now() - remote.received) / 1000) : 0;
      return state.position + elapsed;
    });
  }

  function setRoom(value) {
    clearTimeout(timer);
    room = value;
    discordShare.checked = false;
    remote = null;
    player.setRoomGuest(room?.role === 'guest');
    render();
    if (room) refresh();
  }

  async function refresh() {
    if (!room || syncing) {
      queued = Boolean(room);
      return;
    }
    clearTimeout(timer);
    syncing = true;
    const previous = room;
    try {
      const host = previous.role === 'host';
      const track = player.currentTrack;
      const result = await request('/' + previous.id, host ? 'PATCH' : 'GET', host ? {
        track: track ? { videoId: track.videoId, title: track.title || 'Faixa', artist: track.artist || '' } : null,
        playing: Boolean(track && !player.audio.paused && !player.audio.ended),
        position: player.audio.currentTime || 0
      } : undefined);
      if (room !== previous) return;
      room = result;
      if (!host) {
        remote = { ...result, received: performance.now() };
        applyRemote();
      }
      render();
    } catch (error) {
      if (room !== previous) return;
      if ([401, 403, 404].includes(error.status)) setRoom(null);
      status.textContent = error.message;
    } finally {
      syncing = false;
      if (room) {
        timer = setTimeout(refresh, queued ? 0 : room.role === 'host' ? 3000 : 1800);
        queued = false;
      }
    }
  }

  function inviteToken(value) {
    if (token.test(value)) return value;
    try {
      const url = new URL(value);
      const key = new URLSearchParams(url.hash.slice(1)).get('ouvir-junto');
      return url.origin === location.origin && token.test(key || '') ? key : '';
    } catch { return ''; }
  }

  async function perform(action) {
    if (busy) return;
    busy = true;
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; }
  }

  function open() {
    if (!dialog.open) dialog.showModal();
    const key = new URLSearchParams(location.hash.slice(1)).get('ouvir-junto');
    if (token.test(key || '') && !room) {
      joinInput.value = key;
      status.textContent = 'Entre na sua conta e clique em Entrar na sala.';
    }
  }

  button.addEventListener('click', open);
  mobileButton.addEventListener('click', open);
  document.getElementById('roomClose').addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => perform(async () => setRoom(await request('', 'POST'))));
  join.addEventListener('click', () => perform(async () => {
    const key = inviteToken(joinInput.value.trim());
    if (!key) throw new Error('Cole um convite válido do KMusic.');
    setRoom(await request('/join', 'POST', { invite: key }));
    joinInput.value = '';
    if (location.hash.startsWith('#ouvir-junto=')) history.replaceState(null, '', location.pathname + location.search);
  }));
  leave.addEventListener('click', () => perform(async () => {
    try { await request('/' + room.id, 'DELETE'); }
    catch (error) { if (![401, 404].includes(error.status)) throw error; }
    setRoom(null);
  }));
  copy.addEventListener('click', () => perform(async () => {
    await navigator.clipboard.writeText(invite.value);
    status.textContent = 'Convite copiado.';
  }));
  player.subscribe(event => {
    if (room?.role === 'host' && ['trackchange', 'playstate', 'seek', 'stopped'].includes(event)) {
      clearTimeout(timer);
      timer = setTimeout(refresh, 80);
    }
  });
  if (location.hash.startsWith('#ouvir-junto=')) {
    joinInput.value = new URLSearchParams(location.hash.slice(1)).get('ouvir-junto') || '';
    for (const btn of [button, mobileButton]) {
      btn.setAttribute('title', 'Entrar na sala');
      btn.setAttribute('aria-label', 'Entrar na sala');
    }
  }
  render();
})();
