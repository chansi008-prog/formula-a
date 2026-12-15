// Web Audio로 합성하는 소리: V6 터보 엔진(RPM 연동), 변속, 터보 휘파람, 바람, 타이어 끼익, 연석 드르륵, 다른 차 지나가는 소리
export function createAudio() {
  let ac = null, A = null, vol = 1;
  function unlock() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const master = ac.createGain(); master.gain.value = vol; master.connect(ac.destination);
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
    const out = comp;
    // 잡음 버퍼
    const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const noise = () => { const n = ac.createBufferSource(); n.buffer = nb; n.loop = true; n.start(); return n; };
    // 엔진: 점화 주파수(rpm/60*3) 톱니파 + 배음 + 거친 파형 → 공명 필터
    const shaper = ac.createWaveShaper(); { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = (i / 512) - 1; c[i] = Math.tanh(x * 2.4); } shaper.curve = c; }
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), o3 = ac.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'sawtooth'; o3.type = 'square';
    const g1 = ac.createGain(), g2 = ac.createGain(), g3 = ac.createGain(); g1.gain.value = 0.5; g2.gain.value = 0.32; g3.gain.value = 0.16;
    o1.connect(g1); o2.connect(g2); o3.connect(g3);
    const pre = ac.createGain(); pre.gain.value = 0.9; g1.connect(pre); g2.connect(pre); g3.connect(pre);
    pre.connect(shaper);
    const bp = ac.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 1200; bp.Q.value = 1.4; bp.gain.value = 8;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.8;
    const eg = ac.createGain(); eg.gain.value = 0;
    shaper.connect(bp); bp.connect(lp); lp.connect(eg); eg.connect(out);
    // 엔진 거친 결: 잡음을 엔진 주파수 근처로
    const en = noise(), enf = ac.createBiquadFilter(); enf.type = 'bandpass'; enf.Q.value = 3; const eng2 = ac.createGain(); eng2.gain.value = 0;
    en.connect(enf); enf.connect(eng2); eng2.connect(out);
    o1.start(); o2.start(); o3.start();
    // 터보 휘파람
    const tw = ac.createOscillator(); tw.type = 'sine'; const twg = ac.createGain(); twg.gain.value = 0; tw.connect(twg); twg.connect(out); tw.start();
    // 바람
    const wn = noise(), wf = ac.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 600; const wg = ac.createGain(); wg.gain.value = 0;
    wn.connect(wf); wf.connect(wg); wg.connect(out);
    // 타이어 끼익
    const sn = noise(), sg = ac.createGain(); sg.gain.value = 0; const sqF = [];
    for (const [f, q, g] of [[620, 22, 10], [1240, 26, 5], [1860, 30, 2]]) { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; const gg = ac.createGain(); gg.gain.value = g; sn.connect(b); b.connect(gg); gg.connect(sg); sqF.push([b, f]); }
    sg.connect(out);
    // 연석 드르륵
    const rb = ac.createOscillator(); rb.type = 'square'; rb.frequency.value = 38; const rbg = ac.createGain(); rbg.gain.value = 0;
    const rbf = ac.createBiquadFilter(); rbf.type = 'lowpass'; rbf.frequency.value = 260; rb.connect(rbf); rbf.connect(rbg); rbg.connect(out); rb.start();
    // 다른 차 (가장 가까운 차 하나)
    const ao = ac.createOscillator(), ao2 = ac.createOscillator(); ao.type = 'sawtooth'; ao2.type = 'sawtooth';
    const af = ac.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 1500; const ag = ac.createGain(); ag.gain.value = 0;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    ao.connect(af); ao2.connect(af); af.connect(ag); if (pan) { ag.connect(pan); pan.connect(out); } else ag.connect(out);
    ao.start(); ao2.start();
    A = { master, o1, o2, o3, eg, bp, lp, enf, eng2, tw, twg, wf, wg, sg, sqF, rbg, ao, ao2, ag, af, pan, out, shiftT: 0 };
  }
  const T = () => ac.currentTime;
  return {
    unlock,
    get ready() { return !!A; },
    setVolume(v) { vol = v; if (A) A.master.gain.setTargetAtTime(v, T(), 0.05); },
    // rpm: 실제 rpm(4000~12000), thr 0~1, on: 달리는 중
    engine(rpm, thr, on, boost) {
      if (!A) return;
      const t = T(), f = (rpm / 60) * 3 * 0.5; // 귀에 듣기 좋은 높이로 반 옥타브 내림
      const cut = t < A.shiftT ? 0.25 : 1;
      A.o1.frequency.setTargetAtTime(f, t, 0.02); A.o2.frequency.setTargetAtTime(f * 2.005, t, 0.02); A.o3.frequency.setTargetAtTime(f * 0.5, t, 0.02);
      A.bp.frequency.setTargetAtTime(700 + rpm * 0.12, t, 0.05);
      A.lp.frequency.setTargetAtTime(900 + thr * 2200 + rpm * 0.1, t, 0.05);
      A.eg.gain.setTargetAtTime(on ? (0.06 + thr * 0.12) * cut : 0, t, 0.03);
      A.enf.frequency.setTargetAtTime(f * 2, t, 0.03); A.eng2.gain.setTargetAtTime(on ? 0.05 + thr * 0.08 : 0, t, 0.05);
      A.tw.frequency.setTargetAtTime(2400 + rpm * 0.35, t, 0.1); A.twg.gain.setTargetAtTime(on ? (thr * 0.010 + (boost ? 0.012 : 0)) : 0, t, 0.15);
    },
    shift() { if (!A) return; A.shiftT = T() + 0.06; this.click(140, 0.05, 0.12); },
    wind(v) { if (!A) return; const t = T(); A.wg.gain.setTargetAtTime(Math.min(0.22, v * v * 0.00003), t, 0.2); A.wf.frequency.setTargetAtTime(300 + v * 12, t, 0.2); },
    squeal(level, v) {
      if (!A) return; const t = T(); const on = level > 0.05 && v > 6;
      A.sg.gain.setTargetAtTime(on ? Math.min(0.08, 0.02 + level * 0.07) : 0, t, on ? 0.03 : 0.08);
      for (const [b, f] of A.sqF) b.frequency.setTargetAtTime(f * (0.92 + Math.min(1, level) * 0.15), t, 0.1);
    },
    rumble(on, v) { if (!A) return; const t = T(); A.rbg.gain.setTargetAtTime(on && v > 3 ? 0.12 : 0, t, 0.02); A.rbg.gain && (0); },
    other(rpm, dist, pan, rel) { // 다른 차: 거리(m), 좌우(-1~1), 다가오는 속도(도플러)
      if (!A) return; const t = T();
      const f = (rpm / 60) * 1.5 * (1 + Math.max(-0.25, Math.min(0.25, rel / 340)));
      A.ao.frequency.setTargetAtTime(f, t, 0.05); A.ao2.frequency.setTargetAtTime(f * 1.5, t, 0.05);
      A.ag.gain.setTargetAtTime(Math.min(0.06, 1.2 / Math.max(6, dist * dist * 0.08)), t, 0.08);
      if (A.pan) A.pan.pan.setTargetAtTime(pan, t, 0.08);
    },
    click(freq = 900, dur = 0.05, vol = 0.1, type = 'square') {
      if (!A) return; const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, T()); g.gain.exponentialRampToValueAtTime(0.0008, T() + dur);
      o.connect(g); g.connect(A.out); o.start(); o.stop(T() + dur + 0.02);
    },
    thud(vol = 0.3) { // 벽에 부딪힘
      if (!A) return; const len = 0.25, b = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      const s = ac.createBufferSource(); s.buffer = b; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; const g = ac.createGain(); g.gain.value = vol;
      s.connect(f); f.connect(g); g.connect(A.out); s.start();
    },
    silence() { if (!A) return; const t = T(); for (const g of [A.eg, A.eng2, A.twg, A.wg, A.sg, A.rbg, A.ag]) g.gain.setTargetAtTime(0, t, 0.05); },
  };
}
