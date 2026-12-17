// Mesh WebRTC voice chat. Each pair of players in voice has one RTCPeerConnection.
// Fine for ~10 people; for 20 in team games it works on good connections (each person sends 19 small audio streams).
window.Voice = (() => {
  const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
  let socket, myId, local = null, muted = false, gameMuted = false, active = false;
  const peers = new Map(); // id -> { pc, audio, queue: [], analyser }
  let ctx = null; const levels = new Map(); let onLevels = () => {};

  function init(sock, onLevel) {
    socket = sock; onLevels = onLevel || onLevels;
    socket.on('rtc:signal', async ({ from, data }) => {
      if (!active) return;
      let p = peers.get(from) || makePeer(from, false);
      try {
        if (data.sdp) {
          await p.pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === 'offer') { await p.pc.setLocalDescription(await p.pc.createAnswer()); send(from, { sdp: p.pc.localDescription }); }
          for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        } else if (data.ice) {
          if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.ice).catch(() => {});
          else p.queue.push(data.ice);
        }
      } catch (e) { console.warn('rtc', e); }
    });
    setInterval(meter, 150);
  }
  const send = (to, data) => socket.emit('rtc:signal', { to, data });

  function makePeer(id, initiator) {
    const pc = new RTCPeerConnection(ICE);
    const audio = new Audio(); audio.autoplay = true; document.getElementById('audio-sink').appendChild(audio);
    const p = { pc, audio, queue: [], analyser: null };
    peers.set(id, p);
    pc.onicecandidate = (e) => e.candidate && send(id, { ice: e.candidate });
    pc.ontrack = (e) => { audio.srcObject = e.streams[0]; p.analyser = analyse(e.streams[0]); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { close(id); } };
    if (initiator) {
      pc.onnegotiationneeded = async () => {
        try { await pc.setLocalDescription(await pc.createOffer()); send(id, { sdp: pc.localDescription }); } catch (e) { console.warn(e); }
      };
    }
    if (local) local.getTracks().forEach((t) => pc.addTrack(t, local));
    return p;
  }
  function close(id) { const p = peers.get(id); if (!p) return; try { p.pc.close(); } catch {} p.audio.remove(); peers.delete(id); levels.delete(id); }

  function analyse(stream) {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream); const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
      return an;
    } catch { return null; }
  }
  function level(an) { if (!an) return 0; const d = new Uint8Array(an.fftSize); an.getByteTimeDomainData(d); let s = 0; for (const v of d) s += (v - 128) ** 2; return Math.sqrt(s / d.length); }
  let localAn = null;
  function meter() {
    if (!active) return;
    const out = {};
    if (localAn && !muted && !gameMuted) out[myId] = level(localAn) > 6;
    for (const [id, p] of peers) out[id] = level(p.analyser) > 6;
    onLevels(out);
  }

  async function join(id) {
    myId = id;
    if (!local) {
      local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      localAn = analyse(local);
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    active = true; applyMute();
    socket.emit('voice:join');
  }
  function leave() {
    active = false;
    for (const id of [...peers.keys()]) close(id);
    if (local) { local.getTracks().forEach((t) => t.stop()); local = null; localAn = null; }
    socket.emit('voice:leave');
  }
  // Called on every room state: connect to everyone in voice, drop who left.
  function sync(players, me) {
    myId = me;
    if (!active) return;
    const inVoice = new Set(players.filter((p) => p.inVoice && p.connected && p.id !== me).map((p) => p.id));
    for (const id of [...peers.keys()]) if (!inVoice.has(id)) close(id);
    for (const id of inVoice) if (!peers.has(id) && me < id) makePeer(id, true); // lower id makes the offer
  }
  function applyMute() { if (local) local.getAudioTracks().forEach((t) => (t.enabled = !muted && !gameMuted)); }
  function toggleMute() { muted = !muted; applyMute(); return muted; }
  function setGameMute(v) { if (gameMuted !== v) { gameMuted = v; applyMute(); } }
  async function micStream() { // for recording clips (Chinese Whisper)
    if (local) return local.clone ? new MediaStream(local.getAudioTracks().map((t) => { const c = t.clone(); c.enabled = true; return c; })) : local;
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
  return { init, join, leave, sync, toggleMute, setGameMute, micStream, get active() { return active; }, get muted() { return muted; }, get gameMuted() { return gameMuted; } };
})();
