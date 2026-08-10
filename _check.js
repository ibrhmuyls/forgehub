const fs=require('fs');
const h=fs.readFileSync('profile.html','utf8');
const m=h.match(/<script>([\s\S]*?)<\/script>/g);
let inline=m.filter(s=>s.includes('function render'));
const code=inline[inline.length-1].replace(/<\/?script>/g,'');
try{new Function(code);console.log('SYNTAX OK');}catch(e){console.log('ERR:',e.message);}
