// Seven-segment numerals use local vector shapes, so no font or network is required.
const segments = {
  a: '12,3 48,3 54,9 48,15 12,15 6,9',
  b: '50,17 56,11 56,47 50,53 44,47 44,23',
  c: '50,57 56,63 56,99 50,105 44,99 44,63',
  d: '12,101 48,101 54,107 48,113 12,113 6,107',
  e: '4,63 10,57 16,63 16,99 10,105 4,99',
  f: '4,11 10,17 16,23 16,47 10,53 4,47',
  g: '12,52 48,52 54,58 48,64 12,64 6,58',
};
const digitSegments = {0:'abcdef',1:'bc',2:'abdeg',3:'abcdg',4:'bcfg',5:'acdfg',6:'acdefg',7:'abc',8:'abcdefg',9:'abcdfg','-':'g','—':'g'};
function drawDigits(id, value) {
  const el = document.getElementById(id);
  if (el.dataset.value === value) return;
  el.dataset.value = value;
  el.setAttribute('aria-label', value);
  const digits = /^-?\d+$/.test(value) ? value : '-';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${digits.length * 66} 116`);
  svg.setAttribute('aria-hidden', 'true');
  for (const [i, char] of [...digits].entries()) {
    const group = document.createElementNS(ns, 'g');
    group.setAttribute('transform', `translate(${i * 66 + 3} 0)`);
    for (const [segment, points] of Object.entries(segments)) {
      if (!(digitSegments[char] || 'g').includes(segment)) continue;
      const polygon = document.createElementNS(ns, 'polygon');
      polygon.setAttribute('points', points);
      polygon.setAttribute('class', 'lit');
      group.appendChild(polygon);
    }
    svg.appendChild(group);
  }
  el.replaceChildren(svg);
}
let lastPulseKey = null;
function paintPulse(position) {
  const led = document.getElementById('beat-led');
  const countIn = position.state === 'Count-in';
  const valid = /^-?\d+$/.test(position.bar) && /^\d+$/.test(position.beat);
  if (!(position.playing || countIn) || !valid) {
    lastPulseKey = null;
    led.className = 'beat-led';
    led.setAttribute('aria-label', 'Visual metronome stopped');
    return;
  }
  const key = `${countIn}|${position.bar}|${position.beat}`;
  if (key === lastPulseKey) return;
  lastPulseKey = key;
  const downbeat = position.beat === '1';
  led.className = 'beat-led';
  // Restart only on a new beat, not on every position push.
  void led.offsetWidth;
  const color = countIn ? 'count-in' : downbeat ? 'downbeat' : 'other-beat';
  led.className = `beat-led pulse ${color}`;
  led.setAttribute('aria-label', countIn ? 'Count-in: amber' : downbeat ? 'Downbeat: white' : `Beat ${position.beat}: red`);
}
