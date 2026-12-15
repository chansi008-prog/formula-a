// 2026 시즌 11개 팀의 배색을 참고한 가상 팀. 실제 팀 이름·로고·스폰서는 쓰지 않는다.
// base = 차체 주색, sec = 보조색(날개·엔진 덮개 아래), acc = 가는 줄, pattern = 칠하는 방식
export const TEAMS = [
  { id: 'rosso', name: 'Rosso Corsa Racing', ko: '로쏘 코르사', base: '#d40b0b', sec: '#ffffff', acc: '#111111', pattern: 'classic', mark: 'shield',
    drivers: ['L. Bellandi', 'C. Moretti'] },
  { id: 'papaya', name: 'Papaya Racing', ko: '파파야 레이싱', base: '#ff7a00', sec: '#1c1c1e', acc: '#4cc4ff', pattern: 'twotone', mark: 'chevron',
    drivers: ['O. Pritchard', 'L. Norland'] },
  { id: 'midnight', name: 'Midnight Charge', ko: '미드나잇 차지', base: '#17204a', sec: '#d71920', acc: '#ffc20e', pattern: 'classic', mark: 'bolt',
    drivers: ['M. Verhagen', 'I. Hadid'] },
  { id: 'argento', name: 'Argento Motorsport', ko: '아르젠토', base: '#c3c8ce', sec: '#121212', acc: '#00cfb4', pattern: 'fade', mark: 'star',
    drivers: ['G. Russo', 'K. Antonelli'] },
  { id: 'emerald', name: 'Emerald Wing', ko: '에메랄드 윙', base: '#00594a', sec: '#0d0d0d', acc: '#cde400', pattern: 'twotone', mark: 'wing',
    drivers: ['F. Alcazar', 'L. Strand'] },
  { id: 'azur', name: 'Azur Bleu', ko: '아쥐르 블루', base: '#0c56c9', sec: '#ff5aa8', acc: '#ffffff', pattern: 'split', mark: 'peak',
    drivers: ['P. Gasquet', 'F. Colado'] },
  { id: 'heritage', name: 'Heritage Blue', ko: '헤리티지 블루', base: '#0b2f8a', sec: '#ffffff', acc: '#16a6e8', pattern: 'classic', mark: 'w',
    drivers: ['A. Albrecht', 'C. Saenz'] },
  { id: 'nuvola', name: 'Nuvola Racing', ko: '누볼라 레이싱', base: '#f3f5f9', sec: '#1d4ed8', acc: '#e11d2a', pattern: 'lines', mark: 'cloud',
    drivers: ['L. Lawrie', 'A. Lindqvist'] },
  { id: 'frontier', name: 'Frontier Steel', ko: '프런티어 스틸', base: '#f1f1f1', sec: '#c8102e', acc: '#1a1a1a', pattern: 'twotone', mark: 'arrow',
    drivers: ['E. Okonkwo', 'O. Barrow'] },
  { id: 'titan', name: 'Titanio Racing', ko: '티타니오', base: '#9aa0a6', sec: '#151515', acc: '#ff2a1a', pattern: 'fade', mark: 'diamond',
    drivers: ['N. Hollberg', 'G. Bortel'] },
  { id: 'duality', name: 'Duality Racing', ko: '듀얼리티', base: '#0c0c0c', sec: '#f4f4f4', acc: '#d4af37', pattern: 'half', mark: 'yinyang',
    drivers: ['S. Pereira', 'V. Bottani'] },
];

// 팀 엠블럼: 팀 색으로 그린 단순한 도형 (실제 로고를 흉내 내지 않음)
export function drawEmblem(ctx, t, size) {
  const s = size, c = s / 2;
  ctx.save();
  ctx.clearRect(0, 0, s, s);
  ctx.beginPath(); ctx.arc(c, c, s * 0.47, 0, Math.PI * 2); ctx.fillStyle = t.base; ctx.fill();
  ctx.lineWidth = s * 0.05; ctx.strokeStyle = t.sec; ctx.stroke();
  ctx.fillStyle = t.sec; ctx.strokeStyle = t.acc; ctx.lineWidth = s * 0.05; ctx.lineJoin = 'round';
  const P = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(c + x * s, c + y * s) : ctx.moveTo(c + x * s, c + y * s))); ctx.closePath(); };
  switch (t.mark) {
    case 'shield': P([[-.2, -.24], [.2, -.24], [.2, .02], [0, .25], [-.2, .02]]); ctx.fill(); ctx.stroke(); break;
    case 'chevron': for (const dy of [-.1, .08]) { P([[-.24, dy - .08], [0, dy + .08], [.24, dy - .08], [.24, dy], [0, dy + .16], [-.24, dy]]); ctx.fill(); } break;
    case 'bolt': P([[.06, -.28], [-.16, .04], [-.02, .04], [-.08, .28], [.16, -.06], [.02, -.06]]); ctx.fill(); ctx.stroke(); break;
    case 'star': ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 3; ctx.moveTo(c, c); ctx.lineTo(c + Math.cos(a) * s * .28, c + Math.sin(a) * s * .28); } ctx.lineWidth = s * .07; ctx.strokeStyle = t.sec; ctx.stroke(); ctx.beginPath(); ctx.arc(c, c, s * .07, 0, 7); ctx.fillStyle = t.acc; ctx.fill(); break;
    case 'wing': P([[-.28, .06], [-.04, -.18], [.28, -.2], [.06, .0], [.2, .02], [-.02, .18]]); ctx.fill(); ctx.stroke(); break;
    case 'peak': P([[-.28, .18], [-.06, -.2], [.06, -.02], [.14, -.12], [.28, .18]]); ctx.fill(); ctx.stroke(); break;
    case 'w': P([[-.28, -.16], [-.18, -.16], [-.1, .06], [0, -.14], [.1, .06], [.18, -.16], [.28, -.16], [.14, .2], [0, -.02], [-.14, .2]]); ctx.fill(); break;
    case 'cloud': ctx.beginPath(); ctx.arc(c - s * .1, c + s * .03, s * .12, 0, 7); ctx.arc(c + s * .06, c - s * .05, s * .15, 0, 7); ctx.arc(c + s * .18, c + s * .06, s * .1, 0, 7); ctx.fill(); ctx.fillRect(c - s * .22, c + s * .06, s * .5, s * .1); ctx.fillStyle = t.acc; ctx.fillRect(c - s * .24, c + s * .2, s * .48, s * .04); break;
    case 'arrow': P([[-.26, .04], [.04, .04], [.04, .16], [.28, -.02], [.04, -.2], [.04, -.08], [-.26, -.08]]); ctx.fill(); ctx.stroke(); break;
    case 'diamond': P([[0, -.26], [.2, 0], [0, .26], [-.2, 0]]); ctx.fill(); P([[0, -.13], [.1, 0], [0, .13], [-.1, 0]]); ctx.fillStyle = t.acc; ctx.fill(); break;
    case 'yinyang': ctx.beginPath(); ctx.arc(c, c, s * .26, -Math.PI / 2, Math.PI / 2); ctx.arc(c, c + s * .13, s * .13, Math.PI / 2, -Math.PI / 2, true); ctx.arc(c, c - s * .13, s * .13, Math.PI / 2, -Math.PI / 2); ctx.fill(); ctx.beginPath(); ctx.arc(c, c, s * .26, 0, 7); ctx.strokeStyle = t.acc; ctx.lineWidth = s * .03; ctx.stroke(); break;
  }
  ctx.restore();
}

export function emblemURL(t, size = 96) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  drawEmblem(cv.getContext('2d'), t, size);
  return cv.toDataURL();
}
