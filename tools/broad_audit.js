const { Reasoner } = require('../server/reasoning');
const r = new Reasoner(require('path').resolve(__dirname, '..', 'datasets', 'knowledge.json'));
const qs = require('fs').readFileSync(process.argv[2], 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
let gap = [];
for (const q of qs) {
  const o = r.resolve(q);
  if (!o || /do not have|not in my local|not sure|i don.t know/i.test(o.text || '')) gap.push(q);
}
console.log('checked', qs.length, 'gaps', gap.length);
for (const g of gap) console.log('GAP:', g);
